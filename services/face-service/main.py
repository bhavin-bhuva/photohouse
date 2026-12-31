import asyncio
import functools
import gc
import hmac
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

import aioboto3
import cv2
import numpy as np
import onnxruntime as ort
import psutil
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from insightface.app import FaceAnalysis
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel
from sklearn.cluster import DBSCAN

from utils.image import (
    bytes_to_rgb_array,
    crop_and_encode_face,
    load_image_for_inference,
    release_image,
    resize_for_detection,
    rgb_to_bgr,
)
from utils.preprocess import clip_preprocess, nima_preprocess
from utils.s3 import S3_CONFIG, download_image_bytes, upload_image_bytes
from utils.similarity import (
    max_cosine_over_queries,
    chinese_whispers,
    cosine_to_many,
    l2_normalize,
    most_central,
    neighbour_lists,
)

# Cached process handle for memory monitoring (avoids per-request pid lookup)
_process = psutil.Process()

# CPU-bound model work (InsightFace, CLIP, NIMA, clustering) runs in its own
# thread pool so the event loop keeps serving /health and other requests.
# The pool size is the cap: at most INFERENCE_CONCURRENCY jobs run at once, and
# a cancelled request (client timeout, disconnect) cannot free a slot while its
# thread is still running. Jobs still waiting in the pool are dropped on cancel.
# S3 calls use a separate small pool, so slow downloads never take the threads
# inference needs, and at most IO_CONCURRENCY transfers run at once.
# ONNX Runtime sessions are safe to call from several threads.
INFERENCE_CONCURRENCY = max(1, int(os.environ.get("INFERENCE_CONCURRENCY", "2")))
IO_CONCURRENCY = max(1, int(os.environ.get("IO_CONCURRENCY", "4")))
# ONNX Runtime threads per session run: the cores shared among concurrent jobs,
# so jobs x threads never exceeds the cores (2 cores, 2 jobs -> 1 thread each).
ORT_INTRA_OP_THREADS = max(1, (os.cpu_count() or 1) // INFERENCE_CONCURRENCY)

_cpu_pool = ThreadPoolExecutor(max_workers=INFERENCE_CONCURRENCY, thread_name_prefix="infer")
_io_pool = ThreadPoolExecutor(max_workers=IO_CONCURRENCY, thread_name_prefix="s3")


async def run_cpu(fn, /, *args):
    """Run blocking CPU work in the inference pool (bounded by its size)."""
    return await asyncio.get_running_loop().run_in_executor(_cpu_pool, fn, *args)


async def run_io(fn, /, *args, **kwargs):
    """Run blocking S3 I/O (boto3) in the I/O pool."""
    return await asyncio.get_running_loop().run_in_executor(
        _io_pool, functools.partial(fn, *args, **kwargs)
    )


_ORT_WEIGHTS_RATING = np.arange(1, 11, dtype=np.float32)


def _ort_options() -> ort.SessionOptions:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = ORT_INTRA_OP_THREADS
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return opts


def _make_ort_session(model_path: str) -> ort.InferenceSession:
    return ort.InferenceSession(model_path, _ort_options(), providers=["CPUExecutionProvider"])


def _limit_insightface_threads(face_app: FaceAnalysis) -> None:
    """
    InsightFace creates its sessions with ONNX Runtime defaults (one thread per
    core) and gives no way to pass session options, so rebuild each session from
    the same model file with our thread limits.
    """
    for model in face_app.models.values():
        model.session = _make_ort_session(model.model_file)


# ---------------------------------------------------------------------------
# Inference queue — serialises single-photo requests to cap concurrency
# ---------------------------------------------------------------------------

@dataclass
class InferenceJob:
    job_id: str
    photo_id: str
    thumbnail_s3_key: str
    s3_bucket: str
    result: dict | None = None
    error: str | None = None
    done: asyncio.Event = field(default_factory=asyncio.Event)


class InferenceQueue:
    """
    Bounded async queue with N worker tasks.  Limits how many photos are
    decoded and run through InsightFace/CLIP at once, preventing memory spikes
    when many uploads arrive simultaneously.

    50 concurrent uploads → all queued → 2 workers process sequentially →
    no OOM, predictable peak RSS, first job completes in ~5 s.
    """

    def __init__(self, num_workers: int = 2, maxsize: int = 500) -> None:
        self._queue: asyncio.Queue[InferenceJob] = asyncio.Queue(maxsize=maxsize)
        self._num_workers = num_workers
        # Inference dependencies injected at start_workers time
        self._face_app: FaceAnalysis | None = None
        self._clip_session: ort.InferenceSession | None = None
        self._nima_session: ort.InferenceSession | None = None
        self._aioboto3_session = None

    async def start_workers(
        self,
        face_app: FaceAnalysis,
        clip_session: ort.InferenceSession,
        nima_session: ort.InferenceSession | None,
        aioboto3_session,
    ) -> None:
        self._face_app = face_app
        self._clip_session = clip_session
        self._nima_session = nima_session
        self._aioboto3_session = aioboto3_session
        for i in range(self._num_workers):
            asyncio.create_task(self._worker(f"worker-{i}"))

    async def _worker(self, name: str) -> None:
        print(f"Inference {name} started")
        while True:
            job: InferenceJob = await self._queue.get()
            try:
                job.result = await _run_single_inference(
                    photo_id=job.photo_id,
                    thumbnail_s3_key=job.thumbnail_s3_key,
                    s3_bucket=job.s3_bucket,
                    face_app=self._face_app,
                    clip_session=self._clip_session,
                    nima_session=self._nima_session,
                    aioboto3_session=self._aioboto3_session,
                )
            except Exception as exc:
                job.error = str(exc)
            finally:
                job.done.set()
                self._queue.task_done()

    async def submit(self, job: InferenceJob) -> dict:
        try:
            self._queue.put_nowait(job)
        except asyncio.QueueFull:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Inference queue full ({self._queue.maxsize} jobs) — retry later",
            )
        await job.done.wait()
        if job.error:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=job.error,
            )
        return job.result  # type: ignore[return-value]

    @property
    def depth(self) -> int:
        return self._queue.qsize()


async def _run_single_inference(
    *,
    photo_id: str,
    thumbnail_s3_key: str,
    s3_bucket: str,
    face_app: FaceAnalysis,
    clip_session: ort.InferenceSession,
    nima_session: ort.InferenceSession | None,
    aioboto3_session,
) -> dict:
    """Download, decode, and score a single photo. Called only from queue workers."""
    started = time.monotonic()

    async with aioboto3_session.client(
        "s3",
        region_name=os.environ.get("S3_REGION", "auto"),
        endpoint_url=os.environ.get("S3_ENDPOINT") or None,  # e.g. Cloudflare R2
        aws_access_key_id=os.environ.get("S3_ACCESS_KEY_ID"),
        aws_secret_access_key=os.environ.get("S3_SECRET_ACCESS_KEY"),
        config=S3_CONFIG,
    ) as s3_client:
        img_bgr, err = await _download_image_async(thumbnail_s3_key, s3_bucket, s3_client)

    if img_bgr is None:
        raise FileNotFoundError(f"S3 key not found: {thumbnail_s3_key}: {err}")

    scores = await run_cpu(_score_photo_and_release, img_bgr, face_app, nima_session)

    return {
        "photo_id": photo_id,
        **scores,
        "processing_ms": int((time.monotonic() - started) * 1000),
    }


# ---------------------------------------------------------------------------
# Lifespan: load the model once at startup
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    face_app = FaceAnalysis(
        name="buffalo_l",
        root=os.path.join(os.path.dirname(__file__), "models"),
    )
    # ctx_id=0 uses GPU if available; InsightFace falls back to CPU automatically
    face_app.prepare(ctx_id=0, det_size=(640, 640))
    _limit_insightface_threads(face_app)
    app.state.face_app = face_app

    clip_path = "/app/models/clip_visual_int8.onnx"
    app.state.clip_session = _make_ort_session(clip_path)

    nima_path = "/app/models/nima_int8.onnx"
    app.state.nima_session = _make_ort_session(nima_path) if os.path.exists(nima_path) else None

    app.state.aioboto3_session = aioboto3.Session()

    inference_queue = InferenceQueue(num_workers=INFERENCE_CONCURRENCY)
    await inference_queue.start_workers(
        face_app=face_app,
        clip_session=app.state.clip_session,
        nima_session=app.state.nima_session,
        aioboto3_session=app.state.aioboto3_session,
    )
    app.state.inference_queue = inference_queue

    yield
    # nothing to clean up


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(title="Face Recognition Service", lifespan=lifespan)


# ---------------------------------------------------------------------------
# API key middleware
# ---------------------------------------------------------------------------

API_KEY_HEADER = "X-API-Key"

@app.middleware("http")
async def require_api_key(request: Request, call_next):
    # Allow the health check without authentication so load-balancers can probe it
    if request.url.path == "/health":
        return await call_next(request)

    expected = os.environ.get("FACE_SERVICE_API_KEY", "")
    provided = request.headers.get(API_KEY_HEADER, "")

    if not expected:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "FACE_SERVICE_API_KEY is not configured"},
        )

    if not hmac.compare_digest(expected, provided):
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Invalid or missing API key"},
        )

    return await call_next(request)


_MEM_SPIKE_THRESHOLD_MB = 200
_MEM_EMERGENCY_GC_MB = 3000


@app.middleware("http")
async def memory_guard(request: Request, call_next):
    mem_before = _process.memory_info().rss / 1024 / 1024

    response = await call_next(request)

    mem_after = _process.memory_info().rss / 1024 / 1024
    delta = mem_after - mem_before

    if delta > _MEM_SPIKE_THRESHOLD_MB:
        print(f"WARNING: Memory spike {mem_before:.0f}MB → {mem_after:.0f}MB (+{delta:.0f}MB) on {request.url.path}")

    if mem_after > _MEM_EMERGENCY_GC_MB:
        gc.collect()
        print(f"Emergency GC triggered at {mem_after:.0f}MB")

    return response


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.get("/health")
async def health(request: Request):
    mem = _process.memory_info()
    queue: InferenceQueue = request.app.state.inference_queue
    return {
        "status": "ok",
        "model": "buffalo_l",
        "memory_mb": round(mem.rss / 1024 / 1024, 1),
        "memory_percent": psutil.virtual_memory().percent,
        "queue_depth": queue.depth,
    }


# ---------------------------------------------------------------------------
# /index — detect faces in a photo and return embeddings + crops
# ---------------------------------------------------------------------------

DET_SCORE_THRESHOLD = 0.7


class IndexRequest(BaseModel):
    photo_id: str
    event_id: str
    s3_key: str
    s3_bucket: str


class BBox(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float


class FaceResult(BaseModel):
    face_index: int
    confidence: float
    bbox: BBox
    embedding: list[float]       # 512 ArcFace floats
    crop_s3_key: str


class IndexResponse(BaseModel):
    photo_id: str
    faces: list[FaceResult]
    face_count: int
    processing_ms: int


def _detect_and_crop(raw: bytes, face_app: FaceAnalysis) -> list[tuple[int, object, bytes]]:
    """Decode, detect faces, and JPEG-encode a crop of each confident face."""
    img_rgb = resize_for_detection(bytes_to_rgb_array(raw))
    img_bgr = rgb_to_bgr(img_rgb)
    out = []
    for idx, face in enumerate(face_app.get(img_bgr)):
        if float(face.det_score) < DET_SCORE_THRESHOLD:
            continue
        out.append((idx, face, crop_and_encode_face(img_rgb, face.bbox.tolist())))
    return out


@app.post("/index", response_model=IndexResponse)
async def index_photo(body: IndexRequest, request: Request):
    face_app: FaceAnalysis = request.app.state.face_app
    started = time.monotonic()

    # 1. Download image bytes from S3 — never touch disk
    try:
        raw = await run_io(download_image_bytes, body.s3_key, bucket=body.s3_bucket)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"S3 key not found: {body.s3_key}")

    # 2. Decode, downscale, detect + embed, crop (CPU, in a worker thread)
    detected = await run_cpu(_detect_and_crop, raw, face_app)
    del raw

    # 3. Upload each crop and build the response
    results: list[FaceResult] = []
    for idx, face, crop_bytes in detected:
        crop_key = f"faces/{body.event_id}/{body.photo_id}_{idx}.jpg"
        await run_io(upload_image_bytes, crop_bytes, crop_key, bucket=body.s3_bucket)

        bbox_arr: np.ndarray = face.bbox  # [x1, y1, x2, y2]
        results.append(
            FaceResult(
                face_index=idx,
                confidence=round(float(face.det_score), 6),
                bbox=BBox(
                    x1=float(bbox_arr[0]),
                    y1=float(bbox_arr[1]),
                    x2=float(bbox_arr[2]),
                    y2=float(bbox_arr[3]),
                ),
                embedding=face.embedding.tolist(),  # (512,) float32
                crop_s3_key=crop_key,
            )
        )

    elapsed_ms = int((time.monotonic() - started) * 1000)

    return IndexResponse(
        photo_id=body.photo_id,
        faces=results,
        face_count=len(results),
        processing_ms=elapsed_ms,
    )


# ---------------------------------------------------------------------------
# /search — match a selfie against a set of pre-computed embeddings
# ---------------------------------------------------------------------------

def _pick_best_face(faces: list) -> object | None:
    """
    Return the single best face from a detection result.
    Priority: highest det_score; ties broken by largest bbox area.
    Returns None when the list is empty.
    """
    if not faces:
        return None
    return max(
        faces,
        key=lambda f: (
            float(f.det_score),
            (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]),
        ),
    )


class EmbeddingRecord(BaseModel):
    face_record_id: str
    embedding: list[float]          # 512 ArcFace floats


class SearchRequest(BaseModel):
    selfie_s3_key: str | None = None
    selfie_s3_keys: list[str] = []
    selfie_s3_bucket: str
    event_id: str
    embeddings: list[EmbeddingRecord]
    threshold: float = 0.6


class MatchResult(BaseModel):
    face_record_id: str
    similarity: float
    is_match: bool


class SearchResponse(BaseModel):
    matches: list[MatchResult]
    query_faces_used: int = 0
    query_face_detected: bool
    total_compared: int
    processing_ms: int


def _detect_query_face(raw: bytes, face_app: FaceAnalysis):
    img_rgb = resize_for_detection(bytes_to_rgb_array(raw))
    return _pick_best_face(face_app.get(rgb_to_bgr(img_rgb)))


def _match_embeddings(
    query: np.ndarray, records: list["EmbeddingRecord"], threshold: float
) -> list[MatchResult]:
    """Cosine similarity of the query against every record in one matrix product."""
    if not records:
        return []
    candidates = np.array([r.embedding for r in records], dtype=np.float32)
    sims = max_cosine_over_queries(query, candidates)
    hits = np.flatnonzero(sims >= threshold)
    hits = hits[np.argsort(-sims[hits], kind="stable")]
    return [
        MatchResult(
            face_record_id=records[i].face_record_id,
            similarity=round(float(sims[i]), 6),
            is_match=True,
        )
        for i in hits
    ]


@app.post("/search", response_model=SearchResponse)
async def search_faces(body: SearchRequest, request: Request):
    face_app: FaceAnalysis = request.app.state.face_app
    started = time.monotonic()

    keys = body.selfie_s3_keys or ([body.selfie_s3_key] if body.selfie_s3_key else [])
    if not 1 <= len(keys) <= 5 or not all(keys):
        raise HTTPException(status_code=400, detail="Provide 1 to 5 selfie keys.")

    faces = []
    for key in keys:
        try:
            raw = await run_io(download_image_bytes, key, bucket=body.selfie_s3_bucket)
        except FileNotFoundError:
            raise HTTPException(status_code=404, detail=f"S3 key not found: {key}")
        try:
            best = await run_cpu(_detect_query_face, raw, face_app)
        except (UnidentifiedImageError, OSError):
            best = None
        del raw
        if best is not None:
            faces.append(best)

    if not faces:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return SearchResponse(
            matches=[],
            query_face_detected=False,
            total_compared=0,
            processing_ms=elapsed_ms,
        )

    # 3. Cosine similarity against every record (vectorised), filter, sort descending
    anchor = max(faces, key=lambda face: face.det_score)
    embeddings = np.asarray([face.embedding for face in faces], dtype=np.float32)
    query_emb = embeddings[cosine_to_many(anchor.embedding, embeddings) >= 0.3]
    matches = await run_cpu(_match_embeddings, query_emb, body.embeddings, body.threshold)

    elapsed_ms = int((time.monotonic() - started) * 1000)

    return SearchResponse(
        matches=matches,
        query_face_detected=True,
        query_faces_used=len(query_emb),
        total_compared=len(body.embeddings),
        processing_ms=elapsed_ms,
    )


# ---------------------------------------------------------------------------
# /cluster — Chinese Whispers face clustering
# ---------------------------------------------------------------------------

class ClusterFaceInput(BaseModel):
    face_record_id: str
    embedding: list[float]          # 512 ArcFace floats


class ClusterRequest(BaseModel):
    event_id: str
    faces: list[ClusterFaceInput]
    similarity_threshold: float = 0.6


class ClusterInfo(BaseModel):
    cluster_id: str
    face_record_ids: list[str]
    size: int
    representative_face_id: str


class ClusterResponse(BaseModel):
    clusters: list[ClusterInfo]
    total_faces: int
    total_clusters: int
    processing_ms: int


def _cluster_faces(faces: list[ClusterFaceInput], threshold: float) -> list[ClusterInfo]:
    """
    Chinese Whispers clustering over a sparse similarity graph
    (edges = pairs above the threshold), largest cluster first.
    """
    ids = [f.face_record_id for f in faces]
    emb = l2_normalize(np.array([f.embedding for f in faces], dtype=np.float32))

    labels = chinese_whispers(neighbour_lists(emb, threshold))

    label_to_indices: dict[int, list[int]] = {}
    for idx, lbl in enumerate(labels.tolist()):
        label_to_indices.setdefault(lbl, []).append(idx)

    clusters: list[ClusterInfo] = []
    for members in sorted(label_to_indices.values(), key=len, reverse=True):
        rep_idx = members[most_central(emb[members])]
        clusters.append(
            ClusterInfo(
                cluster_id=str(uuid.uuid4()),
                face_record_ids=[ids[i] for i in members],
                size=len(members),
                representative_face_id=ids[rep_idx],
            )
        )
    return clusters


@app.post("/cluster", response_model=ClusterResponse)
async def cluster_faces(body: ClusterRequest):
    started = time.monotonic()

    if not body.faces:
        return ClusterResponse(
            clusters=[],
            total_faces=0,
            total_clusters=0,
            processing_ms=0,
        )

    clusters = await run_cpu(_cluster_faces, body.faces, body.similarity_threshold)

    elapsed_ms = int((time.monotonic() - started) * 1000)

    return ClusterResponse(
        clusters=clusters,
        total_faces=len(body.faces),
        total_clusters=len(clusters),
        processing_ms=elapsed_ms,
    )


# ---------------------------------------------------------------------------
# /cull/analyze — sharpness scoring + blink detection for photo culling
# ---------------------------------------------------------------------------

def _compute_sharpness(img_bgr: np.ndarray) -> float:
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    variance = cv2.Laplacian(gray, cv2.CV_64F).var()
    # < 20 = very blurry, > 500 = very sharp
    return round(min(float(variance) / 500.0, 1.0), 4)


def _compute_ear(eye_kp: np.ndarray, img_bgr: np.ndarray) -> float:
    """
    Estimate eye openness via Variance of Laplacian on a 40×20 eye crop.
    Open eyes have higher texture variance (iris, lashes); closed eyes are smoother.
    Returns 0.0 (closed) – 1.0 (open).
    """
    h, w = img_bgr.shape[:2]
    x, y = int(eye_kp[0]), int(eye_kp[1])
    x1, x2 = max(0, x - 20), min(w, x + 20)
    y1, y2 = max(0, y - 10), min(h, y + 10)
    crop = img_bgr[y1:y2, x1:x2]
    if crop.size == 0:
        return 0.5
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    variance = cv2.Laplacian(gray, cv2.CV_64F).var()
    # Empirically: open eye variance ~50–300, closed ~0–20
    return round(min(float(variance) / 150.0, 1.0), 4)


def _classify_eye(openness: float) -> str:
    if openness < 0.2:
        return "closed"
    if openness < 0.35:
        return "mid"
    return "open"


def _estimate_blink(face, img_bgr: np.ndarray) -> dict:
    """
    kps layout (InsightFace buffalo_l 5-point):
      0 = right eye, 1 = left eye, 2 = nose, 3 = right mouth, 4 = left mouth
    Spec treats kps[0] as left_eye output label, kps[1] as right_eye label —
    the min() for blink_prob makes the labelling inconsequential for culling.
    """
    landmarks = face.kps  # (5, 2) float32
    left_openness = _compute_ear(landmarks[0], img_bgr)
    right_openness = _compute_ear(landmarks[1], img_bgr)
    blink_prob = round(1.0 - min(left_openness, right_openness), 4)
    return {
        "left_eye": _classify_eye(left_openness),
        "right_eye": _classify_eye(right_openness),
        "blink_probability": blink_prob,
    }


class CullAnalyzeRequest(BaseModel):
    photo_id: str
    event_id: str
    thumbnail_s3_key: str
    s3_bucket: str


def _compute_aesthetic_score(img_bgr: np.ndarray, nima_session: ort.InferenceSession | None = None) -> float:
    if nima_session is not None:
        img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(img_rgb)
        image_np = nima_preprocess(pil_img)[np.newaxis]
        scores: np.ndarray = nima_session.run(["scores"], {"image": image_np})[0][0]
        return round(float(np.dot(scores, _ORT_WEIGHTS_RATING)), 2)

    # Heuristic fallback when NIMA weights are not available
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    brightness = np.mean(gray) / 255.0
    contrast = np.std(gray) / 128.0
    hsv = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2HSV)
    saturation = np.mean(hsv[:, :, 1]) / 255.0
    raw = brightness * 0.2 + min(float(contrast), 1.0) * 0.4 + saturation * 0.4
    return round(1.0 + raw * 9.0, 2)


def _score_photo(
    img_bgr: np.ndarray,
    face_app: FaceAnalysis,
    nima_session: ort.InferenceSession | None,
) -> dict:
    """Sharpness, face sharpness, blink, face count and aesthetic score of one BGR image."""
    sharpness = _compute_sharpness(img_bgr)
    faces = face_app.get(img_bgr)
    valid_faces = [f for f in faces if float(f.det_score) >= DET_SCORE_THRESHOLD]

    face_sharpness = sharpness
    if valid_faces:
        best = max(valid_faces, key=lambda f: float(f.det_score))
        h, w = img_bgr.shape[:2]
        bx1, by1, bx2, by2 = best.bbox
        pad = 10
        fx1 = max(0, int(bx1) - pad)
        fy1 = max(0, int(by1) - pad)
        fx2 = min(w, int(bx2) + pad)
        fy2 = min(h, int(by2) + pad)
        face_crop = img_bgr[fy1:fy2, fx1:fx2]
        if face_crop.size > 0:
            face_sharpness = _compute_sharpness(face_crop)
        blink = _estimate_blink(best, img_bgr)
    else:
        blink = {"blink_probability": 0.0, "left_eye": "no_face", "right_eye": "no_face"}

    return {
        "sharpness_score": sharpness,
        "face_sharpness_score": face_sharpness,
        "blink_probability": blink["blink_probability"],
        "left_eye_status": blink["left_eye"],
        "right_eye_status": blink["right_eye"],
        "faces_detected": len(valid_faces),
        "aesthetic_score": _compute_aesthetic_score(img_bgr, nima_session),
    }


def _score_photo_and_release(
    img_bgr: np.ndarray,
    face_app: FaceAnalysis,
    nima_session: ort.InferenceSession | None,
) -> dict:
    """_score_photo, then free the image in the same thread (never while in use)."""
    try:
        return _score_photo(img_bgr, face_app, nima_session)
    finally:
        release_image(img_bgr)


class CullAnalyzeResponse(BaseModel):
    photo_id: str
    sharpness_score: float
    face_sharpness_score: float
    blink_probability: float
    left_eye_status: str
    right_eye_status: str
    faces_detected: int
    aesthetic_score: float
    processing_ms: int


@app.post("/cull/analyze", response_model=CullAnalyzeResponse)
async def cull_analyze(body: CullAnalyzeRequest, request: Request):
    queue: InferenceQueue = request.app.state.inference_queue
    job = InferenceJob(
        job_id=str(uuid.uuid4()),
        photo_id=body.photo_id,
        thumbnail_s3_key=body.thumbnail_s3_key,
        s3_bucket=body.s3_bucket,
    )
    return await queue.submit(job)


# ---------------------------------------------------------------------------
# /cull/embed — CLIP embedding for burst deduplication
# ---------------------------------------------------------------------------

class CullEmbedRequest(BaseModel):
    photo_id: str
    thumbnail_s3_key: str
    s3_bucket: str


class CullEmbedResponse(BaseModel):
    photo_id: str
    clip_embedding: list[float]   # 512 L2-normalised floats
    processing_ms: int


def _clip_embed_bytes(raw: bytes, clip_session: ort.InferenceSession) -> np.ndarray:
    """Decode an image and return its L2-normalised (512,) CLIP embedding."""
    pil_image = Image.fromarray(bytes_to_rgb_array(raw))
    image_np = clip_preprocess(pil_image)[np.newaxis]
    raw_embedding: np.ndarray = clip_session.run(["embedding"], {"image": image_np})[0]
    return l2_normalize(raw_embedding)[0]


@app.post("/cull/embed", response_model=CullEmbedResponse)
async def cull_embed(body: CullEmbedRequest, request: Request):
    clip_session: ort.InferenceSession = request.app.state.clip_session
    started = time.monotonic()

    try:
        raw = await run_io(download_image_bytes, body.thumbnail_s3_key, bucket=body.s3_bucket)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"S3 key not found: {body.thumbnail_s3_key}")

    features = await run_cpu(_clip_embed_bytes, raw, clip_session)
    del raw

    embedding: list[float] = features.tolist()
    elapsed_ms = int((time.monotonic() - started) * 1000)

    return CullEmbedResponse(
        photo_id=body.photo_id,
        clip_embedding=embedding,
        processing_ms=elapsed_ms,
    )


# ---------------------------------------------------------------------------
# /cull/cluster-bursts — group similar photos into burst clusters via DBSCAN
# ---------------------------------------------------------------------------

class BurstPhotoInput(BaseModel):
    photo_id: str
    embedding: list[float]


class ClusterBurstsRequest(BaseModel):
    event_id: str
    photos: list[BurstPhotoInput]
    similarity_threshold: float = 0.85


class BurstCluster(BaseModel):
    cluster_id: str
    photo_ids: list[str]
    best_photo_id: str
    size: int


class ClusterBurstsResponse(BaseModel):
    event_id: str
    burst_clusters: list[BurstCluster]
    total_clustered: int
    total_unique: int
    processing_ms: int


def _cluster_bursts(photos: list[BurstPhotoInput], similarity_threshold: float) -> list[BurstCluster]:
    embeddings = l2_normalize(np.array([p.embedding for p in photos], dtype=np.float32))

    # eps = cosine distance threshold; 0.85 similarity → 0.15 distance
    eps = 1.0 - similarity_threshold
    labels = DBSCAN(eps=eps, min_samples=2, metric="cosine").fit(embeddings).labels_

    # Group photos by cluster label; label -1 = noise (unique photos)
    label_to_indices: dict[int, list[int]] = {}
    for i, label in enumerate(labels):
        if label == -1:
            continue
        label_to_indices.setdefault(int(label), []).append(i)

    burst_clusters: list[BurstCluster] = []
    for label, indices in label_to_indices.items():
        # Best photo = highest average cosine similarity to the others in the cluster
        best_local_idx = most_central(embeddings[indices])
        photo_ids = [photos[i].photo_id for i in indices]
        burst_clusters.append(BurstCluster(
            cluster_id=str(label),
            photo_ids=photo_ids,
            best_photo_id=photo_ids[best_local_idx],
            size=len(photo_ids),
        ))
    return burst_clusters


@app.post("/cull/cluster-bursts", response_model=ClusterBurstsResponse)
async def cluster_bursts(body: ClusterBurstsRequest):
    started = time.monotonic()

    photos = body.photos

    if len(photos) < 2:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return ClusterBurstsResponse(
            event_id=body.event_id,
            burst_clusters=[],
            total_clustered=0,
            total_unique=len(photos),
            processing_ms=elapsed_ms,
        )

    burst_clusters = await run_cpu(_cluster_bursts, photos, body.similarity_threshold)

    total_clustered = sum(c.size for c in burst_clusters)
    total_unique = len(photos) - total_clustered
    elapsed_ms = int((time.monotonic() - started) * 1000)

    return ClusterBurstsResponse(
        event_id=body.event_id,
        burst_clusters=burst_clusters,
        total_clustered=total_clustered,
        total_unique=total_unique,
        processing_ms=elapsed_ms,
    )


# ---------------------------------------------------------------------------
# /cull/analyze-batch — combined analyze + embed for multiple photos
# ---------------------------------------------------------------------------

async def _download_image_async(
    s3_key: str, bucket: str, s3_client
) -> tuple[np.ndarray | None, str | None]:
    """Download and decode to a BGR array at MAX_INFERENCE_SIZE (640px) immediately."""
    try:
        resp = await s3_client.get_object(Bucket=bucket, Key=s3_key)
        data = await resp["Body"].read()
        return load_image_for_inference(data), None
    except Exception as exc:
        return None, str(exc)


class BatchPhotoInput(BaseModel):
    photo_id: str
    thumbnail_s3_key: str


class AnalyzeBatchRequest(BaseModel):
    photos: list[BatchPhotoInput]
    s3_bucket: str
    batch_size: int = 16


class BatchPhotoResult(BaseModel):
    photo_id: str
    sharpness_score: float
    face_sharpness_score: float
    blink_probability: float
    left_eye_status: str
    right_eye_status: str
    faces_detected: int
    aesthetic_score: float
    clip_embedding: list[float]   # 512 L2-normalised floats; empty on error
    processing_ms: int
    error: str | None = None


class AnalyzeBatchResponse(BaseModel):
    results: list[BatchPhotoResult]
    total_photos: int
    failed_photos: int
    processing_ms: int


def _score_mini_batch(
    photo_ids: list[str],
    images_bgr: list[np.ndarray],
    face_app: FaceAnalysis,
    clip_session: ort.InferenceSession,
    nima_session: ort.InferenceSession | None,
) -> list[BatchPhotoResult]:
    """
    CLIP for the whole mini-batch in one ORT call, then per-image face scoring.
    Frees the images itself (in this thread, once nothing uses them), so memory
    is reclaimed before the next mini-batch is downloaded.
    """
    try:
        return _score_images(photo_ids, images_bgr, face_app, clip_session, nima_session)
    finally:
        images_bgr.clear()
        gc.collect()


def _score_images(
    photo_ids: list[str],
    images_bgr: list[np.ndarray],
    face_app: FaceAnalysis,
    clip_session: ort.InferenceSession,
    nima_session: ort.InferenceSession | None,
) -> list[BatchPhotoResult]:
    # images are BGR; flip to RGB for the CLIP preprocessor
    clip_inputs = np.stack([
        clip_preprocess(Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
        for img in images_bgr
    ])  # (N, 3, 224, 224)
    clip_embeddings = l2_normalize(
        clip_session.run(["embedding"], {"image": clip_inputs})[0]
    )  # (N, 512)
    del clip_inputs

    out: list[BatchPhotoResult] = []
    for j, (photo_id, img_bgr) in enumerate(zip(photo_ids, images_bgr)):
        photo_started = time.monotonic()
        scores = _score_photo(img_bgr, face_app, nima_session)
        out.append(BatchPhotoResult(
            photo_id=photo_id,
            **scores,
            clip_embedding=clip_embeddings[j].tolist(),
            processing_ms=int((time.monotonic() - photo_started) * 1000),
            error=None,
        ))
    return out


@app.post("/cull/analyze-batch", response_model=AnalyzeBatchResponse)
async def cull_analyze_batch(body: AnalyzeBatchRequest, request: Request):
    face_app: FaceAnalysis = request.app.state.face_app
    clip_session: ort.InferenceSession = request.app.state.clip_session
    nima_session: ort.InferenceSession | None = request.app.state.nima_session
    aioboto3_session = request.app.state.aioboto3_session
    started = time.monotonic()

    results: list[BatchPhotoResult] = []
    failed = 0

    async with aioboto3_session.client(
        "s3",
        region_name=os.environ.get("S3_REGION", "auto"),
        endpoint_url=os.environ.get("S3_ENDPOINT") or None,  # e.g. Cloudflare R2
        aws_access_key_id=os.environ.get("S3_ACCESS_KEY_ID"),
        aws_secret_access_key=os.environ.get("S3_SECRET_ACCESS_KEY"),
        config=S3_CONFIG,
    ) as s3_client:
        for i in range(0, len(body.photos), body.batch_size):
            mini_batch = body.photos[i : i + body.batch_size]

            # Download all images in mini-batch concurrently
            download_results: list[tuple[np.ndarray | None, str | None]] = (
                await asyncio.gather(*[
                    _download_image_async(p.thumbnail_s3_key, body.s3_bucket, s3_client)
                    for p in mini_batch
                ])
            )

            valid_indices: list[int] = []
            valid_images: list[np.ndarray] = []
            for idx, (img, err) in enumerate(download_results):
                if img is not None:
                    valid_indices.append(idx)
                    valid_images.append(img)
                else:
                    results.append(BatchPhotoResult(
                        photo_id=mini_batch[idx].photo_id,
                        sharpness_score=0.0,
                        face_sharpness_score=0.0,
                        blink_probability=0.0,
                        left_eye_status="error",
                        right_eye_status="error",
                        faces_detected=0,
                        aesthetic_score=0.0,
                        clip_embedding=[],
                        processing_ms=0,
                        error=err,
                    ))
                    failed += 1

            if valid_images:
                results.extend(await run_cpu(
                    _score_mini_batch,
                    [mini_batch[k].photo_id for k in valid_indices],
                    valid_images,
                    face_app,
                    clip_session,
                    nima_session,
                ))

            # The worker thread freed the images (see _score_mini_batch); drop
            # the remaining references before the next batch's downloads start.
            del download_results, valid_images

    return AnalyzeBatchResponse(
        results=results,
        total_photos=len(body.photos),
        failed_photos=failed,
        processing_ms=int((time.monotonic() - started) * 1000),
    )

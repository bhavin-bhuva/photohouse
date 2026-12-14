# ---------------------------------------------------------------------------
# Builder: compiles wheels and prepares the models. torch / open-clip live
# only here (to export CLIP and NIMA to ONNX); the runtime image has neither.
# ---------------------------------------------------------------------------
FROM python:3.11-slim AS builder

# Compiler for packages without a wheel (insightface builds a C extension)
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential \
        libglib2.0-0 \
        libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Runtime wheels, built once and copied to the runtime stage
COPY requirements.txt requirements-build.txt ./
RUN pip wheel --no-cache-dir --wheel-dir /wheels -r requirements.txt
RUN pip install --no-cache-dir --find-links /wheels -r requirements-build.txt

# buffalo_l face models (~300 MB). ctx_id=-1 forces CPU: no GPU during build.
RUN python -c "from insightface.app import FaceAnalysis; app = FaceAnalysis(name='buffalo_l', root='/app/models'); app.prepare(ctx_id=-1, det_size=(640, 640)); print('Model downloaded successfully')"

# NIMA aesthetic model: to enable it, place pretrained MobileNet weights at
# models/nima_mobilenet.pth in the build context (git-ignored) before building.
COPY models/ /app/models/

# Export CLIP (and NIMA if weights are present) to INT8-quantized ONNX.
# CLIP: ~350MB → ~90MB, ~3x faster CPU inference.
# NIMA: ~17MB → ~5MB, ~2x faster CPU inference (skipped if weights absent).
COPY utils/model_optimizer.py utils/model_optimizer.py
RUN python utils/model_optimizer.py && rm -f /app/models/nima_mobilenet.pth

# ---------------------------------------------------------------------------
# Runtime: FastAPI + InsightFace + ONNX Runtime, no torch, no compiler.
# ---------------------------------------------------------------------------
FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        libglib2.0-0 \
        libgomp1 \
        curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN --mount=type=bind,from=builder,source=/wheels,target=/wheels \
    pip install --no-cache-dir --no-index --find-links /wheels -r requirements.txt

COPY --from=builder /app/models /app/models
COPY main.py ./
COPY utils/ ./utils/

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

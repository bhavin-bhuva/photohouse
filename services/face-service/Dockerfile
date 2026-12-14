# ---------------------------------------------------------------------------
# Builder: compiles wheels and prepares the models. torch / open-clip live
# only here (to export CLIP and NIMA to ONNX); the runtime image has neither.
# ---------------------------------------------------------------------------
FROM python:3.11-slim AS builder

# Compiler for packages without a wheel (insightface builds a C extension)
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Runtime packages go into a venv that is copied whole to the runtime stage.
# Build-only packages (torch, open-clip) go into the system Python, which the
# runtime stage never copies.
COPY requirements.txt requirements-build.txt ./
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
RUN pip install --no-cache-dir -r requirements-build.txt

# buffalo_l face models (~300 MB). ctx_id=-1 forces CPU: no GPU during build.
RUN python -c "from insightface.app import FaceAnalysis; app = FaceAnalysis(name='buffalo_l', root='/app/models'); app.prepare(ctx_id=-1, det_size=(640, 640)); print('Model downloaded successfully')"

# NIMA aesthetic model: to enable it, place pretrained MobileNet weights at
# models/nima_mobilenet.pth in the build context (git-ignored) before building.
COPY models/ /app/models/

# Export CLIP (and NIMA if weights are present) to INT8-quantized ONNX.
# CLIP: ~350MB → ~90MB, ~3x faster CPU inference.
# NIMA: ~17MB → ~5MB, ~2x faster CPU inference (skipped if weights absent).
COPY utils/model_optimizer.py utils/model_optimizer.py
# Drop the downloaded buffalo_l.zip (InsightFace only needs the unpacked folder)
RUN python utils/model_optimizer.py \
    && rm -f /app/models/nima_mobilenet.pth /app/models/models/*.zip

# ---------------------------------------------------------------------------
# Runtime: FastAPI + InsightFace + ONNX Runtime, no torch, no compiler.
# ---------------------------------------------------------------------------
FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY --from=builder /app/models /app/models
COPY main.py ./
COPY utils/ ./utils/

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]

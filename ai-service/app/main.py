"""FastAPI internal AI microservice.

Only the NestJS backend may call these endpoints (X-Internal-Api-Key). In
Docker Compose the service is attached to an internal-only network and does
not publish a host port.
"""

import hmac
import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool

from app.config import settings
from app.face_engine import FaceEngine
from app.image_utils import UnreadableImageError, decode_image
from app.schemas import BoundingBox, DetectResponse, FaceOut

logging.basicConfig(level=settings.log_level.upper())
logger = logging.getLogger("ai_service")

_engine = FaceEngine()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Do not fail boot when models are missing: /health stays green so the
    # container can run, and detection endpoints return 503 until models exist.
    _engine.try_load()
    yield


app = FastAPI(
    title="AI Photo Finder - AI Service",
    description="Internal microservice for face detection and embedding generation.",
    version="0.2.0",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)


def get_engine() -> FaceEngine:
    return _engine


def verify_internal_api_key(
    x_internal_api_key: str | None = Header(default=None, alias="X-Internal-Api-Key"),
) -> None:
    if not x_internal_api_key or not hmac.compare_digest(
        x_internal_api_key, settings.internal_api_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal API key",
        )


@app.get("/health", tags=["Health"])
def health() -> dict[str, str]:
    """Liveness check for container orchestration."""
    return {"status": "ok", "service": "ai-photo-finder-ai-service"}


@app.get(
    "/internal/v1/status",
    tags=["Internal"],
    dependencies=[Depends(verify_internal_api_key)],
)
def internal_status(engine: FaceEngine = Depends(get_engine)) -> dict:
    """Authenticated status endpoint including model readiness."""
    return {
        "status": "ok",
        "service": "ai-photo-finder-ai-service",
        "framework": "FastAPI",
        "phase": "4-ai-detection",
        "models_loaded": engine.is_loaded,
        "models": engine.model_names,
        "model_error": engine.load_error,
    }


@app.post(
    "/internal/v1/detect",
    tags=["Internal"],
    response_model=DetectResponse,
    dependencies=[Depends(verify_internal_api_key)],
    responses={
        401: {"description": "Missing or invalid internal API key"},
        413: {"description": "Upload exceeds the configured size limit"},
        422: {"description": "The file is not a readable image"},
        503: {"description": "Face models are not installed"},
    },
)
async def detect_faces(
    file: UploadFile = File(...),
    engine: FaceEngine = Depends(get_engine),
) -> DetectResponse:
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds the upload size limit")

    try:
        image = await run_in_threadpool(decode_image, data)
    except UnreadableImageError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if not engine.is_loaded and not engine.try_load():
        raise HTTPException(
            status_code=503,
            detail="Face models are not installed. Run scripts/download_models.py.",
        )

    try:
        results = await run_in_threadpool(engine.detect_faces, image)
    except Exception as exc:  # pragma: no cover - defensive: OpenCV errors
        logger.exception("Face detection failed")
        raise HTTPException(status_code=500, detail="Face detection failed") from exc

    height, width = image.shape[:2]
    try:
        faces = [
            FaceOut(
                bbox=BoundingBox(x=r.x, y=r.y, width=r.width, height=r.height),
                confidence=r.confidence,
                landmarks=r.landmarks,
                embedding=r.embedding,
            )
            for r in results
        ]
    except ValueError as exc:  # pydantic ValidationError subclasses ValueError
        logger.error("Engine produced an invalid face record: %s", exc)
        raise HTTPException(status_code=500, detail="Face detection produced invalid output") from exc

    return DetectResponse(
        width=width,
        height=height,
        faces=faces,
        models_used=engine.model_names,
    )

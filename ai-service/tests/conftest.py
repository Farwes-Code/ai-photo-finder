import io
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.face_engine import DetectedFaceResult, FaceEngine
from app.main import app, get_engine


class FakeEngine:
    """Deterministic stand-in so API tests never need the real ONNX models."""

    def __init__(self, faces=None, loaded=True):
        self._faces = faces or []
        self._loaded = loaded
        self.load_error = None if loaded else "models missing (test)"

    @property
    def is_loaded(self) -> bool:
        return self._loaded

    @property
    def model_names(self) -> dict[str, str]:
        return {"detector": "fake-yunet.onnx", "recognizer": "fake-sface.onnx"}

    def try_load(self) -> bool:
        return self._loaded

    def detect_faces(self, image_bgr):
        return list(self._faces)


def make_face(x=10, y=20, w=60, h=70, score=0.95) -> DetectedFaceResult:
    vec = np.zeros(128, dtype=np.float32)
    vec[0] = 1.0
    return DetectedFaceResult(
        x=x,
        y=y,
        width=w,
        height=h,
        confidence=score,
        landmarks=[[1.0, 2.0]] * 5,
        embedding=vec.tolist(),
    )


def png_bytes(height=120, width=160, color=(200, 180, 160)) -> bytes:
    import cv2

    image = np.full((height, width, 3), color, dtype=np.uint8)
    ok, buf = cv2.imencode(".png", image)
    assert ok
    return buf.tobytes()


@pytest.fixture
def api_key() -> str:
    return settings.internal_api_key


@pytest.fixture
def client_factory():
    """Build a TestClient whose engine is replaced by the given engine."""

    def _factory(engine):
        app.dependency_overrides[get_engine] = lambda: engine
        return TestClient(app)

    yield _factory
    app.dependency_overrides.clear()


@pytest.fixture
def unloaded_engine(tmp_path: Path) -> FaceEngine:
    return FaceEngine(model_dir=tmp_path, yunet_sha256="", sface_sha256="")


def real_models_available() -> bool:
    model_dir = Path(settings.model_dir)
    return (model_dir / settings.yunet_model_file).is_file() and (
        model_dir / settings.sface_model_file
    ).is_file()


requires_models = pytest.mark.skipif(
    not real_models_available(),
    reason="Face models not downloaded. Run `python scripts/download_models.py` to enable.",
)

import pytest

from app.config import settings
from tests.conftest import FakeEngine, make_face, png_bytes, requires_models

AUTH = {"X-Internal-Api-Key": settings.internal_api_key}


def _post(client, data: bytes, filename="photo.png", headers=AUTH):
    return client.post(
        "/internal/v1/detect",
        headers=headers,
        files={"file": (filename, data, "image/png")},
    )


def test_detect_requires_internal_api_key(client_factory):
    client = client_factory(FakeEngine())
    response = _post(client, png_bytes(), headers={})
    assert response.status_code == 401


def test_detect_rejects_wrong_api_key(client_factory):
    client = client_factory(FakeEngine())
    response = _post(client, png_bytes(), headers={"X-Internal-Api-Key": "wrong"})
    assert response.status_code == 401


def test_detect_rejects_unreadable_bytes(client_factory):
    client = client_factory(FakeEngine())
    response = _post(client, b"this is not an image")
    assert response.status_code == 422


def test_detect_rejects_empty_file(client_factory):
    client = client_factory(FakeEngine())
    response = _post(client, b"")
    assert response.status_code == 422


def test_detect_returns_503_when_models_missing(client_factory, unloaded_engine):
    client = client_factory(FakeEngine(loaded=False))
    response = _post(client, png_bytes())
    assert response.status_code == 503
    assert "download_models" in response.json()["detail"]


def test_detect_returns_faces_in_contract_shape(client_factory):
    engine = FakeEngine(faces=[make_face(x=5, y=6, w=40, h=50, score=0.9), make_face(x=80, y=10)])
    client = client_factory(engine)
    response = _post(client, png_bytes(height=120, width=160))
    assert response.status_code == 200
    body = response.json()
    assert body["width"] == 160
    assert body["height"] == 120
    assert len(body["faces"]) == 2
    first = body["faces"][0]
    assert first["bbox"] == {"x": 5, "y": 6, "width": 40, "height": 50}
    assert first["confidence"] == pytest.approx(0.9)
    assert len(first["embedding"]) == 128
    assert len(first["landmarks"]) == 5
    assert body["models_used"]["recognizer"] == "fake-sface.onnx"


def test_detect_returns_empty_list_when_no_faces(client_factory):
    client = client_factory(FakeEngine(faces=[]))
    response = _post(client, png_bytes())
    assert response.status_code == 200
    assert response.json()["faces"] == []


def test_detect_rejects_embedding_with_wrong_dimension(client_factory):
    from app.face_engine import DetectedFaceResult

    bad = DetectedFaceResult(x=1, y=1, width=10, height=10, confidence=0.9,
                             landmarks=[[0, 0]] * 5, embedding=[0.1] * 64)
    client = client_factory(FakeEngine(faces=[bad]))
    response = _post(client, png_bytes())
    assert response.status_code == 500


@requires_models
def test_real_models_detect_on_blank_image_finds_no_faces():
    from app.face_engine import FaceEngine
    from app.image_utils import decode_image

    engine = FaceEngine()
    engine.load()
    image = decode_image(png_bytes(height=300, width=300, color=(255, 255, 255)))
    assert engine.detect_faces(image) == []


@requires_models
def test_real_models_detect_faces_in_sample_photo(tmp_path):
    """Set TEST_FACE_IMAGE to a local photo containing at least one face."""
    import os

    from app.face_engine import FaceEngine
    from app.image_utils import decode_image

    path = os.environ.get("TEST_FACE_IMAGE")
    if not path or not os.path.isfile(path):
        pytest.skip("Set TEST_FACE_IMAGE to a local photo with at least one face")

    engine = FaceEngine()
    engine.load()
    with open(path, "rb") as handle:
        image = decode_image(handle.read())
    faces = engine.detect_faces(image)
    assert len(faces) >= 1
    for face in faces:
        assert len(face.embedding) == 128
        assert abs(sum(v * v for v in face.embedding) - 1.0) < 1e-3

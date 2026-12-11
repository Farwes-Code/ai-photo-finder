import hashlib

import pytest

from app.face_engine import FaceEngine, ModelChecksumError, ModelNotAvailableError


def test_engine_reports_missing_models(tmp_path):
    engine = FaceEngine(model_dir=tmp_path, yunet_sha256="", sface_sha256="")
    assert engine.try_load() is False
    assert engine.is_loaded is False
    assert engine.load_error and "download_models" in engine.load_error


def test_engine_load_raises_for_missing_model(tmp_path):
    engine = FaceEngine(model_dir=tmp_path, yunet_sha256="", sface_sha256="")
    with pytest.raises(ModelNotAvailableError):
        engine.load()


def test_engine_detects_checksum_mismatch(tmp_path):
    (tmp_path / "det.onnx").write_bytes(b"fake model bytes")
    (tmp_path / "rec.onnx").write_bytes(b"fake model bytes")
    engine = FaceEngine(
        model_dir=tmp_path,
        yunet_file="det.onnx",
        sface_file="rec.onnx",
        yunet_sha256="0" * 64,
        sface_sha256="",
    )
    with pytest.raises(ModelChecksumError):
        engine.load()


def test_engine_accepts_matching_checksum_then_fails_on_invalid_onnx(tmp_path):
    content = b"fake model bytes"
    (tmp_path / "det.onnx").write_bytes(content)
    (tmp_path / "rec.onnx").write_bytes(content)
    digest = hashlib.sha256(content).hexdigest()
    engine = FaceEngine(
        model_dir=tmp_path,
        yunet_file="det.onnx",
        sface_file="rec.onnx",
        yunet_sha256=digest,
        sface_sha256=digest,
    )
    # Checksums pass; OpenCV then rejects the bogus ONNX payload.
    with pytest.raises(Exception) as info:
        engine.load()
    assert not isinstance(info.value, (ModelChecksumError, ModelNotAvailableError))
    assert engine.is_loaded is False

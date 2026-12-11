"""Face detection and embedding engine.

Models (both commercially usable, see docs/ai-licensing.md):
  * YuNet  - face detector, MIT License
  * SFace  - face recognition / embeddings (128-d), Apache-2.0

Both run through OpenCV's DNN-based `cv2.FaceDetectorYN` and
`cv2.FaceRecognizerSF`. DeepFace is intentionally not used for inference: its
default recognition weights do not carry the commercial rights this project
needs, and pulling them at runtime would make licensing hard to audit.

OpenCV detectors are not thread-safe, so every call is serialised with a lock.
"""

from __future__ import annotations

import hashlib
import logging
import threading
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from app.config import settings
from app.image_utils import downscale_for_detection
from app.vectors import EMBEDDING_DIM, l2_normalize

logger = logging.getLogger("ai_service.face_engine")

DETECTOR_INPUT_SIZE = (320, 320)  # placeholder; real size is set per image


class ModelNotAvailableError(RuntimeError):
    """A model file is missing from the configured model directory."""


class ModelChecksumError(RuntimeError):
    """A model file does not match its pinned SHA-256."""


@dataclass(frozen=True)
class DetectedFaceResult:
    x: int
    y: int
    width: int
    height: int
    confidence: float
    landmarks: list[list[float]]
    embedding: list[float]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class FaceEngine:
    def __init__(
        self,
        model_dir: Path | None = None,
        yunet_file: str | None = None,
        sface_file: str | None = None,
        yunet_sha256: str | None = None,
        sface_sha256: str | None = None,
    ) -> None:
        self._model_dir = Path(model_dir or settings.model_dir)
        self._yunet_path = self._model_dir / (yunet_file or settings.yunet_model_file)
        self._sface_path = self._model_dir / (sface_file or settings.sface_model_file)
        self._yunet_sha256 = (yunet_sha256 if yunet_sha256 is not None else settings.yunet_sha256).lower()
        self._sface_sha256 = (sface_sha256 if sface_sha256 is not None else settings.sface_sha256).lower()
        self._lock = threading.Lock()
        self._detector: cv2.FaceDetectorYN | None = None
        self._recognizer: cv2.FaceRecognizerSF | None = None
        self._load_error: str | None = None

    # ------------------------------------------------------------------ state
    @property
    def is_loaded(self) -> bool:
        return self._detector is not None and self._recognizer is not None

    @property
    def load_error(self) -> str | None:
        return self._load_error

    @property
    def model_names(self) -> dict[str, str]:
        return {"detector": self._yunet_path.name, "recognizer": self._sface_path.name}

    # ---------------------------------------------------------------- loading
    def _verify(self, path: Path, expected: str) -> None:
        if not path.is_file():
            raise ModelNotAvailableError(
                f"Model file not found: {path}. Run `python scripts/download_models.py`."
            )
        if expected:
            actual = sha256_file(path)
            if actual != expected:
                raise ModelChecksumError(
                    f"Checksum mismatch for {path.name}: expected {expected}, got {actual}"
                )
        else:
            logger.warning("No SHA-256 pin configured for %s; checksum not verified", path.name)

    def load(self) -> None:
        """Load both models. Safe to call repeatedly; raises on failure."""
        with self._lock:
            if self.is_loaded:
                return
            try:
                self._verify(self._yunet_path, self._yunet_sha256)
                self._verify(self._sface_path, self._sface_sha256)
                self._detector = cv2.FaceDetectorYN.create(
                    str(self._yunet_path),
                    "",
                    DETECTOR_INPUT_SIZE,
                    settings.detector_score_threshold,
                    settings.detector_nms_threshold,
                    settings.detector_top_k,
                )
                self._recognizer = cv2.FaceRecognizerSF.create(str(self._sface_path), "")
                self._load_error = None
                logger.info("Face models loaded: %s", self.model_names)
            except (ModelNotAvailableError, ModelChecksumError) as exc:
                self._detector = None
                self._recognizer = None
                self._load_error = str(exc)
                raise

    def try_load(self) -> bool:
        """Attempt to load and report success instead of raising."""
        try:
            self.load()
            return True
        except (ModelNotAvailableError, ModelChecksumError) as exc:
            logger.warning("Face models unavailable: %s", exc)
            return False

    # -------------------------------------------------------------- inference
    def detect_faces(self, image_bgr: np.ndarray) -> list[DetectedFaceResult]:
        """Detect faces and compute an L2-normalised embedding for each one.

        Returned coordinates are in the original image's pixel space.
        """
        if not self.is_loaded:
            self.load()  # raises ModelNotAvailableError when files are missing

        with self._lock:
            assert self._detector is not None and self._recognizer is not None
            work, scale = downscale_for_detection(image_bgr, settings.max_detection_edge)
            work_h, work_w = work.shape[:2]
            self._detector.setInputSize((work_w, work_h))
            _, raw = self._detector.detect(work)
            if raw is None or len(raw) == 0:
                return []

            results: list[DetectedFaceResult] = []
            for row in raw:
                # Row layout: x, y, w, h, 5 landmark pairs (10 values), score
                x, y, w, h = (float(v) for v in row[0:4])
                score = float(row[14])

                ox, oy = x / scale, y / scale
                ow, oh = w / scale, h / scale
                if min(ow, oh) < settings.min_face_size:
                    continue

                aligned = self._recognizer.alignCrop(work, row)
                feature = self._recognizer.feature(aligned)
                embedding = l2_normalize(feature)
                if embedding.shape[0] != EMBEDDING_DIM:
                    raise RuntimeError(f"Unexpected embedding size {embedding.shape[0]}")

                landmarks = [
                    [round(float(row[4 + i * 2]) / scale, 2), round(float(row[5 + i * 2]) / scale, 2)]
                    for i in range(5)
                ]

                results.append(
                    DetectedFaceResult(
                        x=max(0, round(ox)),
                        y=max(0, round(oy)),
                        width=round(ow),
                        height=round(oh),
                        confidence=round(score, 4),
                        landmarks=landmarks,
                        embedding=[round(float(v), 6) for v in embedding],
                    )
                )
            return results

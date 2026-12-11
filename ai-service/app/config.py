from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# ai-service/ directory (parent of the `app` package)
BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    internal_api_key: str = "dev_internal_api_key_please_change_in_production"
    log_level: str = "info"

    # --- Model configuration -------------------------------------------------
    # Commercially licensed OpenCV Zoo models (see docs/ai-licensing.md):
    #   YuNet  (face detection)   MIT License
    #   SFace  (face recognition) Apache-2.0
    model_dir: Path = BASE_DIR / "models"
    yunet_model_file: str = "face_detection_yunet_2023mar.onnx"
    sface_model_file: str = "face_recognition_sface_2021dec.onnx"
    # Optional SHA-256 pins. When set, the model file must match or loading fails.
    yunet_sha256: str = ""
    sface_sha256: str = ""

    # --- Detection tuning ----------------------------------------------------
    detector_score_threshold: float = 0.8
    detector_nms_threshold: float = 0.3
    detector_top_k: int = 5000
    # Images are downscaled so the longest edge is at most this value for detection.
    max_detection_edge: int = 1600
    # Faces smaller than this (in original pixels) are dropped: embeddings are unreliable.
    min_face_size: int = 40

    # --- Limits --------------------------------------------------------------
    max_upload_bytes: int = 25 * 1024 * 1024

    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()

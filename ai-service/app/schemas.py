from datetime import datetime, timezone

from pydantic import BaseModel, Field, field_validator

from app.vectors import EMBEDDING_DIM


class BoundingBox(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)


class FaceOut(BaseModel):
    bbox: BoundingBox
    confidence: float = Field(ge=0.0, le=1.0)
    landmarks: list[list[float]]
    embedding: list[float]

    @field_validator("embedding")
    @classmethod
    def _check_embedding(cls, value: list[float]) -> list[float]:
        if len(value) != EMBEDDING_DIM:
            raise ValueError(f"embedding must have {EMBEDDING_DIM} values")
        return value


class DetectResponse(BaseModel):
    width: int
    height: int
    faces: list[FaceOut]
    models_used: dict[str, str]
    processed_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

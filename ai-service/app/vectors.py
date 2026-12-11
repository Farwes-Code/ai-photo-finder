"""Vector helpers for face embeddings.

Embeddings are stored L2-normalised so that cosine distance (1 - dot product)
can be computed directly by pgvector's `<=>` operator.
"""

import numpy as np

EMBEDDING_DIM = 128  # SFace output dimensionality


def l2_normalize(vector) -> np.ndarray:
    arr = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm == 0.0 or not np.isfinite(norm):
        raise ValueError("Cannot normalise a zero or non-finite vector")
    return arr / norm


def cosine_distance(a, b) -> float:
    """Cosine distance in [0, 2]. 0 means identical direction."""
    return float(1.0 - np.dot(l2_normalize(a), l2_normalize(b)))

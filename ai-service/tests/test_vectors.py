import numpy as np
import pytest

from app.vectors import cosine_distance, l2_normalize


def test_l2_normalize_produces_unit_length():
    vec = l2_normalize([3.0, 4.0])
    assert np.linalg.norm(vec) == pytest.approx(1.0)


def test_l2_normalize_rejects_zero_vector():
    with pytest.raises(ValueError):
        l2_normalize([0.0, 0.0, 0.0])


def test_cosine_distance_identical_vectors_is_zero():
    assert cosine_distance([1, 2, 3], [2, 4, 6]) == pytest.approx(0.0, abs=1e-6)


def test_cosine_distance_orthogonal_vectors_is_one():
    assert cosine_distance([1, 0], [0, 1]) == pytest.approx(1.0)


def test_cosine_distance_opposite_vectors_is_two():
    assert cosine_distance([1, 0], [-1, 0]) == pytest.approx(2.0)

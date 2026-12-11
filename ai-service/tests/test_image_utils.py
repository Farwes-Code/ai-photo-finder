import numpy as np
import pytest

from app.image_utils import UnreadableImageError, decode_image, downscale_for_detection
from tests.conftest import png_bytes


def test_decode_image_returns_bgr_array():
    image = decode_image(png_bytes(height=50, width=80))
    assert image.shape == (50, 80, 3)


@pytest.mark.parametrize("data", [b"", b"not an image", b"\x00\x01\x02"])
def test_decode_image_rejects_non_images(data):
    with pytest.raises(UnreadableImageError):
        decode_image(data)


def test_downscale_keeps_small_images_untouched():
    image = np.zeros((100, 200, 3), dtype=np.uint8)
    out, scale = downscale_for_detection(image, max_edge=1600)
    assert out is image
    assert scale == 1.0


def test_downscale_limits_longest_edge_and_reports_scale():
    image = np.zeros((3000, 4000, 3), dtype=np.uint8)
    out, scale = downscale_for_detection(image, max_edge=1000)
    assert max(out.shape[:2]) == 1000
    assert scale == pytest.approx(0.25)

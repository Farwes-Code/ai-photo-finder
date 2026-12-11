"""Image decoding and resizing helpers."""

import cv2
import numpy as np


class UnreadableImageError(ValueError):
    """Raised when the uploaded bytes are not a decodable image."""


def decode_image(data: bytes) -> np.ndarray:
    """Decode image bytes to a BGR array.

    OpenCV applies the EXIF orientation tag while decoding, so the returned
    pixels match what a browser displays. Coordinates computed on this array
    are therefore consistent with the frontend and with sharp's `.rotate()`
    used by the backend when generating thumbnails and face crops.
    """
    if not data:
        raise UnreadableImageError("The uploaded file is empty")
    buffer = np.frombuffer(data, dtype=np.uint8)
    image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if image is None or image.size == 0:
        raise UnreadableImageError("The uploaded file could not be decoded as an image")
    return image


def downscale_for_detection(image: np.ndarray, max_edge: int) -> tuple[np.ndarray, float]:
    """Return (working_image, scale) where scale = working / original (<= 1.0)."""
    height, width = image.shape[:2]
    longest = max(height, width)
    if longest <= max_edge:
        return image, 1.0
    scale = max_edge / float(longest)
    resized = cv2.resize(
        image,
        (max(1, round(width * scale)), max(1, round(height * scale))),
        interpolation=cv2.INTER_AREA,
    )
    return resized, scale

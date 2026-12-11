"""Download the commercially licensed face models used by the AI service.

  * YuNet  (face_detection_yunet_2023mar.onnx)  - MIT License
  * SFace  (face_recognition_sface_2021dec.onnx) - Apache-2.0

Source: https://github.com/opencv/opencv_zoo (the models directory of each file).

Usage (from the ai-service directory):
    python scripts/download_models.py            # download to ./models
    python scripts/download_models.py --verify   # only check existing files

The script prints the SHA-256 of each file. Pin those values in .env
(YUNET_SHA256 / SFACE_SHA256) so later downloads cannot silently change.
It writes models/manifest.json with the source URL, licence and hash.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

ZOO = "https://github.com/opencv/opencv_zoo/raw/main/models"

MODELS = [
    {
        "name": "yunet",
        "file": "face_detection_yunet_2023mar.onnx",
        "url": f"{ZOO}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "license": "MIT",
        "license_url": f"{ZOO}/face_detection_yunet/LICENSE",
        "env_pin": "YUNET_SHA256",
    },
    {
        "name": "sface",
        "file": "face_recognition_sface_2021dec.onnx",
        "url": f"{ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
        "license": "Apache-2.0",
        "license_url": f"{ZOO}/face_recognition_sface/LICENSE",
        "env_pin": "SFACE_SHA256",
    },
]

MIN_BYTES = 100_000  # Git LFS pointer stubs are ~130 bytes; reject them.


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, destination: Path) -> None:
    tmp = destination.with_suffix(destination.suffix + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": "ai-photo-finder-model-download"})
    with urllib.request.urlopen(request, timeout=120) as response, tmp.open("wb") as out:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
    if tmp.stat().st_size < MIN_BYTES:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(
            f"Downloaded file from {url} is too small ({MIN_BYTES} bytes minimum). "
            "This usually means a Git LFS pointer was returned instead of the model."
        )
    tmp.replace(destination)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model-dir", default=os.environ.get("MODEL_DIR", "models"))
    parser.add_argument("--verify", action="store_true", help="Only verify existing files")
    args = parser.parse_args()

    model_dir = Path(args.model_dir)
    model_dir.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict[str, str]] = {}
    exit_code = 0

    for model in MODELS:
        target = model_dir / model["file"]
        if not args.verify and not target.exists():
            print(f"[download] {model['file']} <- {model['url']}")
            try:
                download(model["url"], target)
            except Exception as exc:  # network / LFS / HTTP errors
                print(f"[error] {model['file']}: {exc}", file=sys.stderr)
                exit_code = 1
                continue

        if not target.exists():
            print(f"[missing] {model['file']} (run without --verify to download)", file=sys.stderr)
            exit_code = 1
            continue

        digest = sha256(target)
        pinned = os.environ.get(model["env_pin"], "").strip().lower()
        if pinned and pinned != digest:
            print(f"[error] {model['file']} sha256 {digest} does not match {model['env_pin']}", file=sys.stderr)
            exit_code = 1
            continue

        status = "pinned OK" if pinned else "not pinned (set " + model["env_pin"] + " in .env)"
        print(f"[ok] {model['file']} sha256={digest} ({status})")
        manifest[model["name"]] = {
            "file": model["file"],
            "sha256": digest,
            "license": model["license"],
            "license_url": model["license_url"],
            "source_url": model["url"],
        }

    if manifest:
        (model_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())

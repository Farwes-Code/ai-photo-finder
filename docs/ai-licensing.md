# AI Model Licensing

Commercial deployment requires every pretrained model to carry a licence that
allows commercial use. The code licence of a library does not extend to the
model weights it downloads. This project was checked against that rule.

## Selected models

| Role | Model | Source | Licence | Commercial use |
|------|-------|--------|---------|----------------|
| Face detection | YuNet `face_detection_yunet_2023mar.onnx` | opencv/opencv_zoo | MIT | Yes |
| Face recognition (128-d embeddings) | SFace `face_recognition_sface_2021dec.onnx` | opencv/opencv_zoo | Apache-2.0 | Yes |
| Inference runtime | OpenCV `cv2.FaceDetectorYN` / `cv2.FaceRecognizerSF` | opencv-python-headless | Apache-2.0 | Yes |

Licence texts are fetched and recorded in `ai-service/models/manifest.json`
by `scripts/download_models.py`.

## Rejected options

- **InsightFace pretrained models (e.g. `buffalo_l`, ArcFace weights).** The
  InsightFace library code is MIT, but its pretrained models are released for
  non-commercial research only. Do not use them in a commercial deployment.
- **DeepFace as the inference path.** DeepFace fetches its recognition weights
  at runtime, and several defaults come from sources with non-commercial terms.
  It is not used for inference. Its name is kept only as a description of
  the integration intent.

## Obligations

- Keep `manifest.json` with the deployment. It is the record of which file and
  hash were used.
- Pin hashes with `YUNET_SHA256` and `SFACE_SHA256` so a changed file fails
  loudly instead of loading silently.
- Re-verify licences before upgrading a model version, since upstream terms can change.

This document is an engineering record, not legal advice. Have counsel confirm
the licence position before launch.

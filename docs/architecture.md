# Architecture — AI Photo Finder

## Service Topology

```text
[Next.js Frontend :3000]
         |
         | REST (/api/v1/*)
         v
[NestJS Backend :4000] ---> [PostgreSQL + pgvector :5432]
         |              \--> [Redis / BullMQ :6379]
         |
         | Internal HTTP (X-Internal-Api-Key, internal_network only)
         v
[FastAPI AI Service :8000]
```

## Security & Network Isolation
- In Docker Compose, `ai-service` is attached only to `internal_network` (`internal: true`) and does not publish host ports.
- All internal requests between `backend` and `ai-service` require the `X-Internal-Api-Key` header verified using constant-time comparison (`hmac.compare_digest`).

## AI Model Licensing Note (for Phase 4)
Before integrating pretrained face detection and recognition models in Phase 4, each model's license (e.g., InsightFace/ArcFace non-commercial vs. commercially licensed ONNX/DeepFace-supported models) must be verified independently for commercial deployment.

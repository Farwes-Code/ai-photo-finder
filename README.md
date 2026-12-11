# AI Photo Finder

AI-powered event photo filtering and face recognition. Admins upload event photos,
the system detects faces and groups them into people, and users pick a person and
download every photo of that person as one ZIP.

## Status

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Monorepo, Next.js, NestJS, FastAPI, PostgreSQL + pgvector, Redis, Compose | Done |
| 2 | JWT auth, RBAC, event CRUD, event-level access | Done |
| 3 | Multi-photo upload, original + thumbnail storage, gallery | Done |
| 4 | AI face detection (YuNet), 128-d embeddings (SFace), BullMQ processing, job progress and retry | Implemented, unit-tested. Not yet run on real photos (see Known gaps) |
| 5 | Vector clustering into people, manual merge / split / assign, review band | Implemented, unit-tested. Thresholds need calibration |
| 6 | People gallery, search, person-filtered photos, select all | Implemented, frontend builds |
| 7 | Selection across pages, background ZIP worker, expiring authorised downloads | Implemented, ZIP pipeline tested end to end with real files |
| 8 | Test coverage, deployment docs | Partial. See Known gaps |

## Architecture

```text
[Next.js :3000] --REST--> [NestJS API :4000] --> [PostgreSQL + pgvector]
                                |   \--> [Redis / BullMQ]
                                |                 |
                                |        [NestJS worker]  (node backend/dist/worker.js)
                                |                 |  X-Internal-Api-Key
                                v                 v
                          [FastAPI AI service :8000]  (internal network only)
```

- `frontend/`: Next.js App Router, TanStack Query, Zustand, Tailwind, shadcn-style components.
- `backend/`: NestJS API, Prisma, Swagger at `/api/docs`. The `worker.ts` entry runs
  BullMQ processors for photo detection, clustering, ZIP building and cleanup.
- `ai-service/`: FastAPI. Only the backend can call it, with a shared key.
  Models: YuNet (MIT) for detection and SFace (Apache-2.0) for embeddings. See
  `docs/ai-licensing.md`.
- `docs/`: architecture and licensing notes.

## Matching design

Faces are grouped by leader clustering against person centroids, not by comparing
every face with every other face.

- Distance: cosine distance of L2-normalised embeddings.
- `distance <= MATCH_AUTO_MAX_DISTANCE` (0.45): assigned automatically.
- Between that and `MATCH_REVIEW_MAX_DISTANCE` (0.60): left unassigned for human review.
  Uncertain matches are never merged silently.
- Beyond the review distance: a new person group is created.
- Manual decisions are fixed seeds. Re-running clustering rebuilds only automatic groups.
  A face marked as "not this person" is excluded from clustering.

The two thresholds are defaults chosen conservatively. They are not measured
results. Calibrate them on a labelled set before relying on them.

## Quick start (Windows, local development)

Prerequisites: Node.js 20+ (22 recommended), Python 3.11+, Docker Desktop.

```powershell
Copy-Item .env.example .env

# Infrastructure
docker compose up -d postgres redis

# Node dependencies
npm install

# Database schema
npm --workspace=backend run prisma:migrate:deploy

# AI service and face models (once)
python -m venv ai-service\.venv
.\ai-service\.venv\Scripts\Activate.ps1
pip install -r ai-service\requirements.txt
cd ai-service
python scripts\download_models.py
# Copy the printed SHA-256 values into .env as YUNET_SHA256 and SFACE_SHA256
cd ..

# Run each process in its own terminal
.\ai-service\.venv\Scripts\uvicorn app.main:app --app-dir ai-service --port 8000
npm run build:shared; npm run dev:backend
npm --workspace=backend run build; node backend\dist\worker.js
npm run dev:frontend
```

Or run everything in containers, after downloading the models into
`ai-service/models`:

```powershell
docker compose up -d --build
```

## Tests

```powershell
# AI service (real-model tests run when models are present;
# set TEST_FACE_IMAGE to a local photo to exercise real detection)
cd ai-service; python -m pytest

# Backend unit tests (clustering, ZIP naming, processing state machine, real ZIP archive)
npm --workspace=backend run test
```

Current results from the packaged source: AI service 26 passed, 2 skipped without
models. Backend 48 passed. Frontend and backend TypeScript compile cleanly, and
`next build` succeeds.

## Key endpoints

| Area | Endpoints |
|------|-----------|
| Processing | `POST /events/:id/process`, `GET /jobs/:id`, `POST /jobs/:id/retry` |
| People | `GET /events/:id/people`, `GET /people/:id`, `GET /people/:id/photos`, `GET /people/:id/photo-ids` |
| Corrections | `POST /people/merge`, `POST /people/split`, `PATCH /faces/:id/person` |
| Face images | `GET /faces/:id/crop` |
| Downloads | `POST /downloads/zip`, `GET /downloads`, `GET /downloads/:id`, `GET /downloads/:id/file`, `POST /downloads/:id/retry`, `DELETE /downloads/:id` |

Full documentation: `http://localhost:4000/api/docs`.

## Security notes

- Face crops and embeddings are never returned in a form other than the crop image.
  Embedding columns are excluded from every Prisma query.
- Downloads are owner-only (admins excepted), require current event access, and expire
  after `DOWNLOAD_TTL_HOURS`. Expired archives are deleted by the worker's hourly job.
- Ownership of selected photos is checked against the event before a ZIP is queued.
- Face data is biometric. Deployments must obtain consent and provide a deletion route
  before going live. Deletion of a photo already removes its faces and refreshes person groups.

## Known gaps

These are stated plainly so nothing is overclaimed:

1. **Real detection and matching are not yet verified on photographs.** The sandbox that
   built this could not download the model files. Run `scripts/download_models.py` locally,
   then run the real-model tests with `TEST_FACE_IMAGE` set.
2. **Thresholds are untested defaults.** Build a labelled evaluation set, measure precision
   and recall, and tune `MATCH_AUTO_MAX_DISTANCE` and `MATCH_REVIEW_MAX_DISTANCE`.
3. **No end-to-end browser tests yet** (Playwright) and no integration tests against live
   Postgres and Redis. The Prisma-backed services are covered through in-memory fakes.
4. **Docker images have not been built in this environment.** Build them locally.
5. **Benchmarks not run.** Performance claims at 1,000 or 10,000 photos per event require
   measurements on real data.
6. **Person names are generated** ("Person 001"). Renaming is not exposed yet.
7. **R2 storage path is untested** against a real bucket. The local driver is tested.

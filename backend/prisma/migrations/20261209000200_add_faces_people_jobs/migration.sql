-- Phase 4-5: face detection results, person groups and processing jobs.
-- Requires the pgvector extension (infrastructure/postgres/init.sql also creates it).

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateTable
CREATE TABLE "people" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "event_id" UUID NOT NULL,
    "display_name" VARCHAR(255) NOT NULL,
    "representative_face_id" UUID,
    "centroid" vector(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "detected_faces" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "photo_id" UUID NOT NULL,
    "person_id" UUID,
    "bounding_box" JSONB NOT NULL,
    "embedding" vector(128) NOT NULL,
    "detection_confidence" DOUBLE PRECISION NOT NULL,
    "assignment_source" VARCHAR(16),
    "match_distance" DOUBLE PRECISION,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "detected_faces_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "detected_faces_assignment_source_check"
        CHECK ("assignment_source" IS NULL OR "assignment_source" IN ('AUTO', 'MANUAL'))
);

-- CreateTable
CREATE TABLE "processing_jobs" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "event_id" UUID NOT NULL,
    "job_type" VARCHAR(32) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "total_items" INTEGER NOT NULL DEFAULT 0,
    "completed_items" INTEGER NOT NULL DEFAULT 0,
    "failed_items" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processing_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "processing_jobs_counts_check"
        CHECK ("total_items" >= 0 AND "completed_items" >= 0 AND "failed_items" >= 0)
);

-- CreateIndex
CREATE INDEX "people_event_id_idx" ON "people"("event_id");
CREATE INDEX "detected_faces_photo_id_idx" ON "detected_faces"("photo_id");
CREATE INDEX "detected_faces_person_id_idx" ON "detected_faces"("person_id");
CREATE INDEX "processing_jobs_event_id_idx" ON "processing_jobs"("event_id");
CREATE INDEX "processing_jobs_status_idx" ON "processing_jobs"("status");

-- Vector similarity index (cosine distance, HNSW). Used by nearest-neighbour
-- queries; the event-scoped clustering pass is also served by this index.
CREATE INDEX "detected_faces_embedding_hnsw_idx"
    ON "detected_faces" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX "people_centroid_hnsw_idx"
    ON "people" USING hnsw ("centroid" vector_cosine_ops);

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "detected_faces" ADD CONSTRAINT "detected_faces_photo_id_fkey"
    FOREIGN KEY ("photo_id") REFERENCES "photos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "detected_faces" ADD CONSTRAINT "detected_faces_person_id_fkey"
    FOREIGN KEY ("person_id") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "people" ADD CONSTRAINT "people_representative_face_id_fkey"
    FOREIGN KEY ("representative_face_id") REFERENCES "detected_faces"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

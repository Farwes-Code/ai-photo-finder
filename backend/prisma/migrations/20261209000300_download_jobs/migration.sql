-- Phase 7: ZIP download jobs with expiry tracking.

-- CreateTable
CREATE TABLE "download_jobs" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "zip_storage_key" TEXT,
    "selected_photo_ids" JSONB,
    "total_photos" INTEGER NOT NULL,
    "processed_photos" INTEGER NOT NULL DEFAULT 0,
    "file_size" BIGINT,
    "error_message" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "download_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "download_jobs_total_check" CHECK ("total_photos" > 0)
);

-- CreateIndex
CREATE INDEX "download_jobs_user_id_idx" ON "download_jobs"("user_id");
CREATE INDEX "download_jobs_event_id_idx" ON "download_jobs"("event_id");
CREATE INDEX "download_jobs_status_expires_at_idx" ON "download_jobs"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "download_jobs" ADD CONSTRAINT "download_jobs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "download_jobs" ADD CONSTRAINT "download_jobs_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

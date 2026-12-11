'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderUp, ImagePlus, Trash2, X, Image as ImageIcon } from 'lucide-react';
import type { UploadPhotosResponse } from '@ai-photo-finder/shared';
import {
  deletePhoto,
  getEventPhotos,
  getPhotoThumbnailUrl,
  uploadEventPhotos,
} from '@/lib/api';

export function PhotoGallerySection({
  eventId,
  isAdmin,
}: {
  eventId: string;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [page, setPage] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadSummary, setUploadSummary] = useState<UploadPhotosResponse | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['event-photos', eventId, page],
    queryFn: () => getEventPhotos(eventId, page, 24),
  });

  const deleteMutation = useMutation({
    mutationFn: deletePhoto,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-photos', eventId] });
    },
  });

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    setUploadError(null);
    setUploadSummary(null);
    setUploading(true);
    setProgress(0);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      // The backend accepts at most 50 files per request, so send in batches.
      const BATCH_SIZE = 40;
      const batches: File[][] = [];
      for (let i = 0; i < files.length; i += BATCH_SIZE) {
        batches.push(files.slice(i, i + BATCH_SIZE));
      }

      const combined: UploadPhotosResponse = { uploaded: [], duplicates: [], failed: [] };
      for (let index = 0; index < batches.length; index += 1) {
        const batchResult = await uploadEventPhotos(
          eventId,
          batches[index],
          (pct) => setProgress(Math.round(((index + pct / 100) / batches.length) * 100)),
          controller.signal,
        );
        combined.uploaded.push(...batchResult.uploaded);
        combined.duplicates.push(...batchResult.duplicates);
        combined.failed.push(...batchResult.failed);
        queryClient.invalidateQueries({ queryKey: ['event-photos', eventId] });
      }

      setUploadSummary(combined);
      queryClient.invalidateQueries({ queryKey: ['event-photos', eventId] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      abortControllerRef.current = null;
    }
  }

  function handleCancelUpload() {
    abortControllerRef.current?.abort();
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Event Photos</h2>
          <p className="text-sm text-slate-500">
            {data ? `${data.total} photograph(s) in this event` : 'Loading gallery...'}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" />
              Select Photos
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <FolderUp className="h-4 w-4" />
              Select Folder
            </button>
          </div>
        )}
      </div>

      {isAdmin && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`mt-4 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/50'
              : 'border-slate-200 bg-slate-50/50'
          }`}
        >
          <p className="text-sm text-slate-600">
            Drag and drop JPG, JPEG, PNG, or WEBP photographs here
          </p>
        </div>
      )}

      {uploading && (
        <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex items-center justify-between text-sm font-medium text-indigo-900">
            <span>Uploading photos... {progress}%</span>
            <button
              type="button"
              onClick={handleCancelUpload}
              className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-indigo-200">
            <div
              className="h-full bg-indigo-600 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {uploadError && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {uploadError}
        </div>
      )}

      {uploadSummary && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          Uploaded: {uploadSummary.uploaded.length} · Duplicates skipped:{' '}
          {uploadSummary.duplicates.length} · Failed: {uploadSummary.failed.length}
        </div>
      )}

      {isLoading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="aspect-square animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-10 text-center">
          <ImageIcon className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm text-slate-500">No photographs uploaded to this event yet.</p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {data.items.map((photo) => (
              <div
                key={photo.id}
                className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
              >
                <img
                  src={getPhotoThumbnailUrl(photo.id)}
                  alt={photo.fileName}
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
                <div className="flex items-center justify-between bg-white px-2.5 py-2">
                  <span className="truncate text-xs font-medium text-slate-700">
                    {photo.fileName}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(photo.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete photo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {data.totalPages > 1 && (
            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-slate-600">
                Page {data.page} of {data.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

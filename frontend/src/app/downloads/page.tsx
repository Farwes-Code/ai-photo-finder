'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, RotateCcw, Trash2, Loader2 } from 'lucide-react';
import type { DownloadJobDto } from '@ai-photo-finder/shared';
import { AppShell } from '@/components/app-shell';
import { deleteDownload, getDownloadFileUrl, listDownloads, retryDownload } from '@/lib/api';

const ACTIVE = new Set(['QUEUED', 'RUNNING']);

export default function DownloadsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['downloads'],
    queryFn: () => listDownloads(),
    // Keep polling while any archive is still being built.
    refetchInterval: (query) => {
      const jobs = (query.state.data as DownloadJobDto[] | undefined) ?? [];
      return jobs.some((j) => ACTIVE.has(j.status)) ? 2000 : false;
    },
  });

  const retryMutation = useMutation({
    mutationFn: retryDownload,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['downloads'] }),
  });
  const deleteMutation = useMutation({
    mutationFn: deleteDownload,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['downloads'] }),
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl">
        <h1 className="text-2xl font-semibold text-slate-900">ZIP Downloads</h1>
        <p className="text-sm text-slate-500">
          Archives are kept for 24 hours after they are ready, then removed automatically.
        </p>

        {isLoading ? (
          <div className="mt-6 h-32 animate-pulse rounded-xl bg-slate-100" />
        ) : isError ? (
          <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {(error as Error).message}
          </div>
        ) : !data?.length ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-10 text-center text-sm text-slate-500">
            No downloads yet. Select photos in a person's gallery and choose Download ZIP.
          </div>
        ) : (
          <ul className="mt-6 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.map((job) => (
              <li key={job.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    {job.totalPhotos} photo(s) · {new Date(job.createdAt).toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-500">
                    Status: {job.status}
                    {ACTIVE.has(job.status) && ` · ${job.progressPercent}%`}
                    {job.fileSize !== null && ` · ${(job.fileSize / 1048576).toFixed(1)} MB`}
                    {job.expiresAt && job.status === 'COMPLETED' && ` · expires ${new Date(job.expiresAt).toLocaleString()}`}
                  </p>
                  {job.errorMessage && <p className="mt-1 break-words text-xs text-rose-600">{job.errorMessage}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {ACTIVE.has(job.status) && <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />}
                  {job.status === 'COMPLETED' && (
                    <a
                      href={getDownloadFileUrl(job.id)}
                      className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
                    >
                      <Download className="h-4 w-4" /> Download
                    </a>
                  )}
                  {job.status === 'FAILED' && (
                    <button type="button" onClick={() => retryMutation.mutate(job.id)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
                      <RotateCcw className="h-4 w-4" /> Retry
                    </button>
                  )}
                  {(job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'EXPIRED') && (
                    <button type="button" onClick={() => deleteMutation.mutate(job.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

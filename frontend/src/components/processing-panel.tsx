'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, RotateCcw, Play, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import type { ProcessingJobDto } from '@ai-photo-finder/shared';
import { getProcessingJob, retryProcessingJob, startProcessing } from '@/lib/api';

const ACTIVE = new Set(['QUEUED', 'RUNNING']);

const STATUS_LABEL: Record<string, string> = {
  QUEUED: 'Queued',
  RUNNING: 'Processing',
  COMPLETED: 'Completed',
  PARTIAL: 'Completed with errors',
  FAILED: 'Failed',
};

/** Admin control to run face detection on an event and watch its progress. */
export function ProcessingPanel({ eventId }: { eventId: string }) {
  const queryClient = useQueryClient();
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: job } = useQuery({
    queryKey: ['processing-job', jobId],
    queryFn: () => getProcessingJob(jobId as string),
    enabled: Boolean(jobId),
    // Poll while the run is active; stop once it reaches a terminal state.
    refetchInterval: (query) => {
      const current = query.state.data as ProcessingJobDto | undefined;
      return current && ACTIVE.has(current.status) ? 2000 : false;
    },
  });

  const refreshGallery = () => {
    queryClient.invalidateQueries({ queryKey: ['event', eventId] });
    queryClient.invalidateQueries({ queryKey: ['event-people', eventId] });
  };

  const startMutation = useMutation({
    mutationFn: (force: boolean) => startProcessing(eventId, force),
    onSuccess: (created) => {
      setError(null);
      setJobId(created.id);
      refreshGallery();
    },
    onError: (err: Error) => setError(err.message),
  });

  const retryMutation = useMutation({
    mutationFn: () => retryProcessingJob(jobId as string),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['processing-job', jobId] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const busy = !!job && ACTIVE.has(job.status);
  const percent = job?.progressPercent ?? 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Cpu className="h-5 w-5 text-indigo-600" /> AI Face Detection
          </h2>
          <p className="text-sm text-slate-500">
            Detect faces in every photo and group matching faces into people.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || startMutation.isPending}
            onClick={() => startMutation.mutate(false)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" /> Start AI Processing
          </button>
          {job && (job.status === 'FAILED' || job.status === 'PARTIAL') && (
            <button
              type="button"
              disabled={retryMutation.isPending}
              onClick={() => retryMutation.mutate()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" /> Retry failed
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>
      )}

      {job && (
        <div className="mt-5">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium text-slate-800">
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              ) : job.status === 'COMPLETED' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              )}
              {STATUS_LABEL[job.status] ?? job.status}
            </span>
            <span className="text-slate-600">
              {job.completedItems} done · {job.failedItems} failed · {job.remainingItems} remaining · {percent}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-indigo-600 transition-all" style={{ width: `${percent}%` }} />
          </div>
          {job.errorMessage && (
            <p className="mt-2 break-words text-xs text-rose-600">Last error: {job.errorMessage}</p>
          )}
          {job.status === 'COMPLETED' && (
            <p className="mt-2 text-xs text-slate-500">
              Processing finished. Open the People gallery to review groups.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

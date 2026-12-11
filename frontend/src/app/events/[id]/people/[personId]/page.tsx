'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckSquare, Download, Square, Image as ImageIcon, UserX, X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import {
  createZip,
  excludeFaceFromPerson,
  getPerson,
  getPersonFaces,
  getPersonPhotoIds,
  getPersonPhotos,
  getPhotoThumbnailUrl,
  getFaceCropUrl,
} from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';
import { useSelectionStore } from '@/lib/selection-store';

const PAGE_SIZE = 24;
const MAX_ZIP_PHOTOS = 2000;

export default function PersonPhotosPage({
  params,
}: {
  params: Promise<{ id: string; personId: string }>;
}) {
  const { id: eventId, personId } = use(params);
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<'createdAt' | 'fileName'>('createdAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Selection is scoped to the event, so it survives moving between people.
  const { selected, setScope, toggle, selectMany, deselectMany, clear } = useSelectionStore();
  useEffect(() => {
    setScope(`event:${eventId}`);
  }, [eventId, setScope]);

  const { data: person } = useQuery({ queryKey: ['person', personId], queryFn: () => getPerson(personId) });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['person-photos', personId, page, sort, order],
    queryFn: () => getPersonPhotos(personId, page, PAGE_SIZE, sort, order),
  });
  const { data: facesData } = useQuery({
    queryKey: ['person-faces', personId],
    queryFn: () => getPersonFaces(personId),
    enabled: isAdmin,
  });

  const pageIds = data?.items.map((p) => p.id) ?? [];
  const pageSelectedCount = pageIds.filter((pid) => selected.has(pid)).length;
  const allOnPageSelected = pageIds.length > 0 && pageSelectedCount === pageIds.length;

  const selectAllMutation = useMutation({
    mutationFn: () => getPersonPhotoIds(personId),
    onSuccess: (result) => {
      selectMany(result.photoIds);
      setFeedback(`Selected all ${result.total} photo(s) of this person.`);
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const zipMutation = useMutation({
    mutationFn: (photoIds: string[]) => createZip(eventId, photoIds),
    onSuccess: (job) => {
      queryClient.invalidateQueries({ queryKey: ['downloads'] });
      setFeedback(`ZIP queued (${job.totalPhotos} photos). Track it on the Downloads page.`);
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  // Removes this person from a photo by marking each of their faces in it as "not this person".
  const excludeMutation = useMutation({
    mutationFn: async (photoId: string) => {
      const faceIds = (facesData?.faces ?? []).filter((f) => f.photoId === photoId).map((f) => f.faceId);
      for (const faceId of faceIds) {
        await excludeFaceFromPerson(faceId);
      }
      return { photoId, count: faceIds.length };
    },
    onSuccess: ({ photoId, count }) => {
      deselectMany([photoId]);
      setFeedback(
        count > 0
          ? `Removed this person from the photo (${count} face). It will not be grouped automatically again.`
          : 'No face of this person found in that photo.',
      );
      queryClient.invalidateQueries({ queryKey: ['person-photos', personId] });
      queryClient.invalidateQueries({ queryKey: ['person-faces', personId] });
      queryClient.invalidateQueries({ queryKey: ['person', personId] });
      queryClient.invalidateQueries({ queryKey: ['event-people', eventId] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  const selectedCount = selected.size;
  const canZip = selectedCount > 0 && selectedCount <= MAX_ZIP_PHOTOS;

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl pb-28">
        <Link href={`/events/${eventId}/people`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> All people
        </Link>

        <div className="mt-4 flex items-center gap-4">
          <div className="h-16 w-16 overflow-hidden rounded-xl bg-slate-100">
            {person?.representativeFaceId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={getFaceCropUrl(person.representativeFaceId)} alt={person.displayName} className="h-full w-full object-cover" />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">{person?.displayName ?? 'Person'}</h1>
            <p className="text-sm text-slate-500">
              {data ? `${data.total} matching photo(s)` : 'Loading…'} · {person?.faceCount ?? 0} face(s)
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => selectAllMutation.mutate()}
            disabled={selectAllMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <CheckSquare className="h-4 w-4" /> Select all matching
          </button>
          <button
            type="button"
            onClick={() => (allOnPageSelected ? deselectMany(pageIds) : selectMany(pageIds))}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
          >
            {allOnPageSelected ? 'Deselect page' : 'Select page'}
          </button>
          <button
            type="button"
            onClick={clear}
            disabled={selectedCount === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <X className="h-4 w-4" /> Deselect all
          </button>
          <select
            value={`${sort}:${order}`}
            onChange={(e) => {
              const [s, o] = e.target.value.split(':');
              setSort(s as 'createdAt' | 'fileName');
              setOrder(o as 'asc' | 'desc');
              setPage(1);
            }}
            className="ml-auto rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="fileName:asc">File name A–Z</option>
            <option value="fileName:desc">File name Z–A</option>
          </select>
        </div>

        {feedback && (
          <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">{feedback}</div>
        )}

        {isLoading ? (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="aspect-square animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : isError ? (
          <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {(error as Error).message}
          </div>
        ) : !data?.items.length ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-10 text-center text-sm text-slate-500">
            <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-400" />
            No photographs for this person.
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {data.items.map((photo) => {
                const isSelected = selected.has(photo.id);
                const canExclude = isAdmin && (facesData?.faces ?? []).some((f) => f.photoId === photo.id);
                return (
                  <div
                    key={photo.id}
                    className={`group relative overflow-hidden rounded-lg border-2 bg-slate-100 ${
                      isSelected ? 'border-indigo-600' : 'border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(photo.id)}
                      aria-pressed={isSelected}
                      className="relative block w-full text-left"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={getPhotoThumbnailUrl(photo.id)}
                        alt={photo.fileName}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                      <span className="absolute left-2 top-2 rounded bg-white/90 p-1 text-slate-700 shadow">
                        {isSelected ? <CheckSquare className="h-4 w-4 text-indigo-600" /> : <Square className="h-4 w-4" />}
                      </span>
                      <span className="block truncate bg-white px-2 py-1.5 text-xs text-slate-700">{photo.fileName}</span>
                    </button>

                    {canExclude && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm('Remove this person from this photo?')) {
                            excludeMutation.mutate(photo.id);
                          }
                        }}
                        disabled={excludeMutation.isPending}
                        title="Not this person"
                        className="absolute right-2 top-2 rounded bg-white/90 p-1 text-rose-600 shadow hover:bg-rose-50 disabled:opacity-50"
                      >
                        <UserX className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {data.totalPages > 1 && (
              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50">
                  Previous
                </button>
                <span className="text-slate-600">Page {data.page} of {data.totalPages}</span>
                <button type="button" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-50">
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky action bar: selection count and ZIP download stay in reach while paging. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-700">
            <span className="font-semibold">{selectedCount}</span> selected
            {selectedCount > MAX_ZIP_PHOTOS && (
              <span className="ml-2 text-rose-600">ZIP limit is {MAX_ZIP_PHOTOS} photos</span>
            )}
          </p>
          <button
            type="button"
            disabled={!canZip || zipMutation.isPending}
            onClick={() => zipMutation.mutate(Array.from(selected))}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Download ZIP
          </button>
        </div>
      </div>
    </AppShell>
  );
}

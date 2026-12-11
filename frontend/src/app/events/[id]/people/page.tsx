'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckSquare, GitMerge, ImageIcon, Search, Square, Users, X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { getEvent, getFaceCropUrl, listEventPeople, mergePeople } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';
import type { PersonDto } from '@ai-photo-finder/shared';

const PAGE_SIZE = 24;

export default function PeopleGalleryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('faces');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<string | null>(null);

  // Debounce search so each keystroke does not trigger a request.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: event } = useQuery({ queryKey: ['event', id], queryFn: () => getEvent(id) });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['event-people', id, page, search, sort],
    queryFn: () => listEventPeople(id, { page, limit: PAGE_SIZE, search, sort }),
  });

  const people: PersonDto[] = data?.items ?? [];
  const chosenPeople = people.filter((person) => chosen.has(person.id));

  function toggleChosen(personId: string) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(personId)) next.delete(personId);
      else next.add(personId);
      return next;
    });
  }

  // The group with the most faces becomes the target; the others are merged into it.
  const mergeMutation = useMutation({
    mutationFn: async (picked: PersonDto[]) => {
      const target = [...picked].sort((a, b) => b.faceCount - a.faceCount)[0];
      const sources = picked.filter((person) => person.id !== target.id);
      let moved = 0;
      for (const source of sources) {
        const result = await mergePeople(source.id, target.id);
        moved += result.movedFaces;
      }
      return { target, groups: sources.length, moved };
    },
    onSuccess: ({ target, groups, moved }) => {
      setChosen(new Set());
      setFeedback(`${groups} group(s) merged into "${target.displayName}". ${moved} face(s) moved.`);
      queryClient.invalidateQueries({ queryKey: ['event-people', id] });
    },
    onError: (err: Error) => setFeedback(err.message),
  });

  function handleMerge() {
    if (chosenPeople.length < 2) return;
    const target = [...chosenPeople].sort((a, b) => b.faceCount - a.faceCount)[0];
    const confirmed = window.confirm(
      `Merge ${chosenPeople.length} groups into "${target.displayName}"? All faces will be moved into that group.`,
    );
    if (confirmed) mergeMutation.mutate(chosenPeople);
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl pb-28">
        <Link href={`/events/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Back to event
        </Link>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">People</h1>
            <p className="text-sm text-slate-500">
              {event?.name ?? 'Event'} · {data ? `${data.total} person group(s)` : 'Loading…'}
            </p>
          </div>
          <div className="flex gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search person ID"
                className="rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 px-2 py-2 text-sm"
            >
              <option value="faces">Most faces</option>
              <option value="photos">Most photos</option>
              <option value="name">Name</option>
              <option value="newest">Newest</option>
            </select>
          </div>
        </div>

        {feedback && (
          <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">{feedback}</div>
        )}

        {isLoading ? (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-56 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : isError ? (
          <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {(error as Error).message}
          </div>
        ) : !people.length ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm text-slate-500">
              {search ? 'No person matches this search.' : 'No people detected yet. Run AI Processing on the event first.'}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {people.map((person) => {
                const isChosen = chosen.has(person.id);
                return (
                  <div
                    key={person.id}
                    className={`group relative overflow-hidden rounded-xl border-2 bg-white shadow-sm transition hover:shadow-md ${
                      isChosen ? 'border-indigo-600' : 'border-transparent'
                    }`}
                  >
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => toggleChosen(person.id)}
                        aria-pressed={isChosen}
                        title="Select for merge"
                        className="absolute left-2 top-2 z-10 rounded bg-white/90 p-1 text-slate-700 shadow"
                      >
                        {isChosen ? <CheckSquare className="h-4 w-4 text-indigo-600" /> : <Square className="h-4 w-4" />}
                      </button>
                    )}

                    <Link href={`/events/${id}/people/${person.id}`} className="block">
                      <div className="aspect-square bg-slate-100">
                        {person.representativeFaceId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={getFaceCropUrl(person.representativeFaceId)}
                            alt={person.displayName}
                            loading="lazy"
                            className="h-full w-full object-cover transition group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-slate-400">
                            <Users className="h-8 w-8" />
                          </div>
                        )}
                      </div>
                      <div className="space-y-1 p-3">
                        <p className="truncate text-sm font-semibold text-slate-900">{person.displayName}</p>
                        <p className="flex items-center gap-1 text-xs text-slate-500">
                          <ImageIcon className="h-3.5 w-3.5" /> {person.photoCount} photo(s) · {person.faceCount} face(s)
                        </p>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>

            {data && data.totalPages > 1 && (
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

      {/* Admin merge bar: appears when two or more groups are selected. */}
      {isAdmin && chosen.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-700">
              <span className="font-semibold">{chosen.size}</span> group(s) selected
              {chosenPeople.length > 0 && chosen.size === chosenPeople.length && (
                <span className="ml-2 text-slate-500">
                  (target: {[...chosenPeople].sort((a, b) => b.faceCount - a.faceCount)[0].displayName})
                </span>
              )}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setChosen(new Set())}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
              >
                <X className="h-4 w-4" /> Clear
              </button>
              <button
                type="button"
                disabled={chosen.size < 2 || mergeMutation.isPending}
                onClick={handleMerge}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <GitMerge className="h-4 w-4" /> {mergeMutation.isPending ? 'Merging…' : 'Merge selected'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

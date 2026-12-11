'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Search, Users, ImageIcon } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { getEvent, getFaceCropUrl, listEventPeople } from '@/lib/api';

const PAGE_SIZE = 24;

export default function PeopleGalleryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('faces');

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

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl">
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
        ) : !data?.items.length ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm text-slate-500">
              {search ? 'No person matches this search.' : 'No people detected yet. Run AI Processing on the event first.'}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {data.items.map((person) => (
                <Link
                  key={person.id}
                  href={`/events/${id}/people/${person.id}`}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md"
                >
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
    </AppShell>
  );
}

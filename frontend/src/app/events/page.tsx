'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Plus, Trash2, ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { deleteEvent, getEvents } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';

export default function EventsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);

  const { data: events, isLoading, isError, error } = useQuery({
    queryKey: ['events'],
    queryFn: getEvents,
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEvent,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
    },
  });

  return (
    <AppShell>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Events</h1>
          <p className="text-sm text-slate-500">
            {user?.role === 'ADMIN'
              ? 'Create and manage isolated event photo galleries'
              : 'Event galleries you have been granted access to'}
          </p>
        </div>

        {user?.role === 'ADMIN' && (
          <Link
            href="/events/new"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            Create Event
          </Link>
        )}
      </div>

      {isError && (
        <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error instanceof Error ? error.message : 'Failed to load events'}
        </div>
      )}

      {isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : !events?.length ? (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">No events found</h3>
          <p className="mt-1 text-sm text-slate-500">
            {user?.role === 'ADMIN'
              ? 'Create an event to start organizing and uploading photographs.'
              : 'Ask an administrator to grant you access to an event.'}
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <div
              key={event.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">{event.name}</h2>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {event.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">Date: {event.eventDate}</p>
                {event.description && (
                  <p className="mt-2 line-clamp-2 text-sm text-slate-600">{event.description}</p>
                )}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                <Link
                  href={`/events/${event.id}`}
                  className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline"
                >
                  Open Event
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>

                {user?.role === 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Delete "${event.name}"? This cannot be undone.`)) {
                        deleteMutation.mutate(event.id);
                      }
                    }}
                    className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete event"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}

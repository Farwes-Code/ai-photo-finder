'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, UserPlus, Trash2 } from 'lucide-react';
import type { EventStatus } from '@ai-photo-finder/shared';
import { AppShell } from '@/components/app-shell';
import { PhotoGallerySection } from '@/components/photo-gallery-section';
import { ProcessingPanel } from '@/components/processing-panel';
import {
  getEvent,
  grantEventAccess,
  listEventAccess,
  revokeEventAccess,
  updateEvent,
} from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';

export default function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const isAdmin = user?.role === 'ADMIN';

  const { data: event, isLoading, isError, error } = useQuery({
    queryKey: ['event', id],
    queryFn: () => getEvent(id),
  });

  const { data: accessList } = useQuery({
    queryKey: ['event-access', id],
    queryFn: () => listEventAccess(id),
    enabled: isAdmin,
  });

  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<EventStatus>('ACTIVE');
  const [grantEmail, setGrantEmail] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (event) {
      setName(event.name);
      setEventDate(event.eventDate);
      setDescription(event.description ?? '');
      setStatus(event.status);
    }
  }, [event]);

  const updateMutation = useMutation({
    mutationFn: () => updateEvent(id, { name, eventDate, description, status }),
    onSuccess: () => {
      setFeedback('Event updated successfully.');
      queryClient.invalidateQueries({ queryKey: ['event', id] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const grantMutation = useMutation({
    mutationFn: () => grantEventAccess(id, { email: grantEmail }),
    onSuccess: () => {
      setGrantEmail('');
      queryClient.invalidateQueries({ queryKey: ['event-access', id] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) => revokeEventAccess(id, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['event-access', id] });
    },
  });

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl">
        <Link
          href="/events"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>

        {isLoading ? (
          <p className="mt-6 text-sm text-slate-500">Loading event...</p>
        ) : isError ? (
          <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {error instanceof Error ? error.message : 'Unable to load event'}
          </div>
        ) : event ? (
          <div className="mt-4 space-y-8">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h1 className="text-2xl font-bold text-slate-900">{event.name}</h1>
              <p className="mt-1 text-sm text-slate-500">Event Date: {event.eventDate}</p>

              {isAdmin ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setFeedback(null);
                    updateMutation.mutate();
                  }}
                  className="mt-6 space-y-4"
                >
                  {feedback && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                      {feedback}
                    </div>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-medium text-slate-700">Event Name</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700">Event Date</label>
                      <input
                        type="date"
                        required
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700">Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as EventStatus)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="DRAFT">DRAFT</option>
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="PROCESSING">PROCESSING</option>
                      <option value="ARCHIVED">ARCHIVED</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700">Description</label>
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={updateMutation.isPending}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              ) : (
                <p className="mt-4 text-sm text-slate-600">
                  {event.description || 'No description provided.'}
                </p>
              )}
            </div>

            {isAdmin && <ProcessingPanel eventId={id} />}
            <Link
              href={`/events/${id}/people`}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View People &amp; Groups
            </Link>
            <PhotoGallerySection eventId={id} isAdmin={isAdmin} />

            {isAdmin && (
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">Event Access Control</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Grant visitors access to view and download photos from this private event.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    grantMutation.mutate();
                  }}
                  className="mt-4 flex flex-col gap-3 sm:flex-row"
                >
                  <input
                    type="email"
                    required
                    value={grantEmail}
                    onChange={(e) => setGrantEmail(e.target.value)}
                    placeholder="visitor@aiphotofinder.local"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={grantMutation.isPending}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <UserPlus className="h-4 w-4" />
                    Grant Access
                  </button>
                </form>

                {grantMutation.isError && (
                  <p className="mt-2 text-sm text-rose-600">
                    {grantMutation.error instanceof Error
                      ? grantMutation.error.message
                      : 'Failed to grant access'}
                  </p>
                )}

                <div className="mt-5 divide-y divide-slate-100">
                  {!accessList?.length ? (
                    <p className="text-sm text-slate-500">No visitors have been granted access yet.</p>
                  ) : (
                    accessList.map((item) => (
                      <div key={item.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {item.user?.name ?? item.userId}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.user?.email} · {item.accessRole}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => revokeMutation.mutate(item.userId)}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Revoke access"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}

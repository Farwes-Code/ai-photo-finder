'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Image as ImageIcon, ScanFace, Users, Cpu, CheckCircle2, AlertCircle, Plus } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { getDashboardStats } from '@/lib/api';

export default function DashboardPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: getDashboardStats,
  });

  const statCards = [
    { label: 'Total Events', value: data?.totalEvents ?? 0, icon: CalendarDays },
    { label: 'Total Uploaded Photos', value: data?.totalPhotos ?? 0, icon: ImageIcon },
    { label: 'Total Detected Faces', value: data?.totalDetectedFaces ?? 0, icon: ScanFace },
    { label: 'Unique People Groups', value: data?.totalPeopleGroups ?? 0, icon: Users },
    { label: 'Processing Jobs', value: data?.processingJobs ?? 0, icon: Cpu },
    { label: 'Completed Jobs', value: data?.completedJobs ?? 0, icon: CheckCircle2 },
    { label: 'Failed Jobs', value: data?.failedJobs ?? 0, icon: AlertCircle },
  ];

  return (
    <AppShell>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Dashboard</h1>
          <p className="text-sm text-slate-500">Overview of events, photos, AI jobs, and people groups</p>
        </div>
        <Link
          href="/events/new"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          New Event
        </Link>
      </div>

      {isError && (
        <div className="mt-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error instanceof Error ? error.message : 'Failed to load dashboard stats'}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-500">{card.label}</span>
                <Icon className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {isLoading ? '—' : card.value}
              </p>
            </div>
          );
        })}
      </div>

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Recent Events</h2>
          <Link href="/events" className="text-sm font-medium text-indigo-600 hover:underline">
            View all
          </Link>
        </div>

        {isLoading ? (
          <p className="mt-4 text-sm text-slate-500">Loading recent events...</p>
        ) : !data?.recentEvents.length ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-200 p-8 text-center">
            <p className="text-sm text-slate-600">No events created yet.</p>
            <Link
              href="/events/new"
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
            >
              <Plus className="h-4 w-4" />
              Create your first event
            </Link>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {data.recentEvents.map((event) => (
              <Link
                key={event.id}
                href={`/events/${event.id}`}
                className="flex items-center justify-between py-3 hover:bg-slate-50"
              >
                <div>
                  <p className="font-medium text-slate-900">{event.name}</p>
                  <p className="text-xs text-slate-500">{event.eventDate}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {event.status}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}

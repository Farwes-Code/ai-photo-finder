'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, AlertTriangle, XCircle, RefreshCw, Database, Cpu, Layers, LogIn } from 'lucide-react';
import type { DependencyHealth, ServiceStatus } from '@ai-photo-finder/shared';
import { fetchSystemHealth } from '@/lib/api';

function StatusBadge({ status }: { status: ServiceStatus }) {
  if (status === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Operational
      </span>
    );
  }
  if (status === 'degraded') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
        <AlertTriangle className="h-3.5 w-3.5" />
        Degraded
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
      <XCircle className="h-3.5 w-3.5" />
      Offline
    </span>
  );
}

function DependencyCard({
  title,
  icon: Icon,
  health,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  health?: DependencyHealth;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Icon className="h-5 w-5" />
          </div>
          <h3 className="font-semibold text-slate-900">{title}</h3>
        </div>
        {health ? <StatusBadge status={health.status} /> : <StatusBadge status="down" />}
      </div>
      <div className="mt-4 space-y-1 text-sm text-slate-600">
        <p>{health?.message ?? 'Waiting for response...'}</p>
        {health?.latencyMs !== undefined && (
          <p className="text-xs text-slate-400">Latency: {health.latencyMs} ms</p>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['system-health'],
    queryFn: fetchSystemHealth,
    refetchInterval: 15_000,
  });

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-700/10">
            Phase 1 — Foundation
          </span>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            AI Photo Finder
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Service architecture &amp; live connectivity monitor across Next.js, NestJS, PostgreSQL (pgvector), Redis, and FastAPI.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
          >
            <LogIn className="h-4 w-4" />
            Sign In
          </Link>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
        </div>
      </div>

      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Backend API Gateway</h2>
              <p className="text-xs text-slate-500">
                {process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'}
              </p>
            </div>
          </div>

          {isLoading ? (
            <span className="text-sm text-slate-500">Checking...</span>
          ) : isError ? (
            <StatusBadge status="down" />
          ) : (
            <StatusBadge status={data?.status ?? 'down'} />
          )}
        </div>

        {isError && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            Could not reach NestJS backend: {error instanceof Error ? error.message : 'Unknown error'}
          </div>
        )}
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-3">
        <DependencyCard
          title="PostgreSQL + pgvector"
          icon={Database}
          health={data?.dependencies.database}
        />
        <DependencyCard
          title="Redis (BullMQ)"
          icon={Layers}
          health={data?.dependencies.redis}
        />
        <DependencyCard
          title="Python AI Service"
          icon={Cpu}
          health={data?.dependencies.aiService}
        />
      </section>
    </main>
  );
}

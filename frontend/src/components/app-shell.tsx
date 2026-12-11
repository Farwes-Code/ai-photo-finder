'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  CalendarDays,
  Upload,
  Users,
  Cpu,
  Download,
  Settings,
  LogOut,
  Camera,
} from 'lucide-react';
import { getMeRequest, logoutRequest } from '@/lib/api';
import { useAuthStore } from '@/lib/auth-store';

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, adminOnly: true },
  { href: '/events', label: 'Events', icon: CalendarDays, adminOnly: false },
  { href: '/events', label: 'Upload Photos', icon: Upload, adminOnly: true },
  { href: '/events', label: 'People', icon: Users, adminOnly: false },
  { href: '/events', label: 'Processing Jobs', icon: Cpu, adminOnly: true },
  { href: '/downloads', label: 'Downloads', icon: Download, adminOnly: false },
  { href: '/', label: 'Settings & Health', icon: Settings, adminOnly: false },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, setUser, clearUser } = useAuthStore();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['auth-me'],
    queryFn: getMeRequest,
    retry: false,
  });

  useEffect(() => {
    if (data) {
      setUser(data);
    }
  }, [data, setUser]);

  useEffect(() => {
    if (isError) {
      clearUser();
      router.replace('/login');
    }
  }, [isError, clearUser, router]);

  async function handleLogout() {
    try {
      await logoutRequest();
    } finally {
      clearUser();
      router.replace('/login');
    }
  }

  if (isLoading && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  const activeUser = user ?? data;
  if (!activeUser) {
    return null;
  }

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-64 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-6">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Camera className="h-4 w-4" />
          </div>
          <span className="font-semibold text-slate-900">AI Photo Finder</span>
        </div>

        <nav className="flex-1 space-y-1 p-4">
          {navItems
            .filter((item) => !item.adminOnly || activeUser.role === 'ADMIN')
            .map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                </Link>
              );
            })}
        </nav>

        <div className="border-t border-slate-200 p-4">
          <div className="mb-3">
            <p className="truncate text-sm font-medium text-slate-900">{activeUser.name}</p>
            <p className="truncate text-xs text-slate-500">
              {activeUser.email} · {activeUser.role}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6 md:hidden">
          <span className="font-semibold text-slate-900">AI Photo Finder</span>
          <button
            type="button"
            onClick={handleLogout}
            className="text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            Sign Out
          </button>
        </header>
        <main className="flex-1 p-6 md:p-8">{children}</main>
      </div>
    </div>
  );
}

'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Film,
  ListVideo,
  CreditCard,
  Clapperboard,
  Activity,
  Headphones,
  Shield,
  LogOut,
  PlayCircle,
} from 'lucide-react';
import { ROLE_LABELS, Role, useAuth } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/browse', label: 'Browse catalog', icon: Film, roles: ['viewer', 'content_editor', 'administrator'] },
  { href: '/playlists', label: 'Playlists & history', icon: ListVideo, roles: ['viewer'] },
  { href: '/account', label: 'Plan & devices', icon: CreditCard, roles: ['viewer'] },
  { href: '/studio', label: 'Content studio', icon: Clapperboard, roles: ['content_editor', 'administrator'] },
  { href: '/ops', label: 'Media ops & jobs', icon: Activity, roles: ['media_ops_engineer', 'administrator'] },
  { href: '/support', label: 'Subscriber support', icon: Headphones, roles: ['subscription_support', 'administrator'] },
  { href: '/admin', label: 'Administration', icon: Shield, roles: ['administrator'] },
];

export function AppShell({ children, title }: { children: React.ReactNode; title: string }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    document.title = `${title} · StreamSphere`;
  }, [title]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const initials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#14181F]">
      <header className="h-14 bg-[#FFFFFF] border-b border-[#E3E6EB] px-4 flex items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <PlayCircle className="w-5 h-5 text-[#2457C5]" strokeWidth={2} />
          <span className="font-semibold text-[15px] tracking-tight text-[#14181F]">StreamSphere</span>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#F6F7F9] text-[#5E6673] border border-[#E3E6EB]">
            OTT PLATFORM
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:block text-right">
            <div className="text-sm font-medium leading-tight">{user.fullName}</div>
            <div className="text-xs text-[#5E6673]">{ROLE_LABELS[user.role]}</div>
          </div>
          <div className="w-8 h-8 rounded-full bg-[#2457C5] text-[#FFFFFF] text-xs font-medium flex items-center justify-center">
            {initials}
          </div>
          <button
            type="button"
            onClick={() => void logout().then(() => router.push('/login'))}
            aria-label="Sign out"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#5E6673] hover:text-[#14181F] hover:bg-[#F6F7F9] rounded-lg"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
            <span className="hidden md:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden md:flex flex-col w-60 bg-[#FFFFFF] border-r border-[#E3E6EB] py-4 px-2.5 gap-1">
          {visibleNav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`h-9 px-3 rounded-lg flex items-center gap-2.5 text-sm transition-colors ${
                  active
                    ? 'bg-[#F6F7F9] text-[#14181F] font-medium border border-[#E3E6EB]'
                    : 'text-[#5E6673] hover:bg-[#F6F7F9] hover:text-[#14181F]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </aside>

        <main className="flex-1 p-4 md:p-6 pb-20 md:pb-8">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}

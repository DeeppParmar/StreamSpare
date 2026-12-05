'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Play, Search, Sparkles, Clock } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface ContentCardItem {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  category: string;
  content_type: string;
  release_year: number;
  duration_seconds: number;
  maturity_rating: string;
  required_tier_rank: number;
  poster_color: string;
  ready_renditions: number;
  progress?: { position_seconds: number; duration_seconds: number; completed: boolean } | null;
}

const TIER_NAMES: Record<number, string> = { 0: 'Free', 1: 'Basic+', 2: 'Pro+', 3: 'Ultra' };

export default function BrowsePage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [contentType, setContentType] = useState('');

  const { data: catalogData, isLoading } = useQuery({
    queryKey: ['catalog', q, category, contentType],
    queryFn: () => {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set('q', q.trim());
      if (category) sp.set('category', category);
      if (contentType) sp.set('contentType', contentType);
      return apiFetch<{ items: ContentCardItem[] }>(`/api/v1/catalog?${sp.toString()}`);
    },
    enabled: !!user,
  });

  const { data: recsData } = useQuery({
    queryKey: ['recommendations'],
    queryFn: () => apiFetch<{ items: Array<ContentCardItem & { reason: string }>; engine: string }>('/api/v1/recommendations'),
    enabled: !!user,
  });

  const items = catalogData?.items ?? [];
  const featured = items[0];

  return (
    <AppShell title="Browse Catalog">
      <div className="space-y-6">
        {/* Featured Hero */}
        {featured && (
          <section
            className="rounded-xl p-6 md:p-8 text-[#FFFFFF] flex flex-col md:flex-row items-start md:items-end justify-between gap-6"
            style={{ background: `linear-gradient(135deg, ${featured.poster_color} 0%, #0F172A 100%)` }}
          >
            <div className="max-w-xl space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-medium bg-white/15 px-2.5 py-1 rounded-full">
                <span>Featured {featured.content_type}</span>
                <span>·</span>
                <span>{featured.category}</span>
                <span>·</span>
                <span>{TIER_NAMES[featured.required_tier_rank]}</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">{featured.title}</h1>
              <p className="text-sm text-white/85 line-clamp-2">{featured.synopsis}</p>
            </div>
            <Link
              href={`/watch/${featured.id}`}
              className="h-10 px-5 rounded-lg bg-[#FFFFFF] text-[#14181F] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#F6F7F9] shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Watch now</span>
            </Link>
          </section>
        )}

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-3 bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#5E6673] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search movies, series, documentaries..."
              aria-label="Search catalog"
              className="w-full h-9 pl-9 pr-3 text-sm bg-[#F6F7F9] border border-[#E3E6EB] rounded-lg focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#2457C5]"
            />
          </div>
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 px-3 text-sm border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]"
          >
            <option value="">All categories</option>
            <option value="Sci-Fi">Sci-Fi</option>
            <option value="Mystery">Mystery</option>
            <option value="Documentary">Documentary</option>
            <option value="Action">Action</option>
            <option value="Shorts">Shorts</option>
          </select>
          <select
            aria-label="Filter by format"
            value={contentType}
            onChange={(e) => setContentType(e.target.value)}
            className="h-9 px-3 text-sm border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]"
          >
            <option value="">All formats</option>
            <option value="MOVIE">Movies</option>
            <option value="SERIES">Series</option>
            <option value="DOCUMENTARY">Documentaries</option>
            <option value="SHORT">Shorts</option>
          </select>
        </div>

        {/* Personalized Recommendations */}
        {(recsData?.items ?? []).length > 0 && !q && !category && !contentType && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2457C5]" />
                <h2 className="text-base font-semibold text-[#14181F]">Recommended for you</h2>
              </div>
              <span className="text-xs text-[#5E6673]">Powered by {recsData?.engine}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {recsData!.items.slice(0, 3).map((rec) => (
                <Link
                  key={rec.id}
                  href={`/watch/${rec.id}`}
                  className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4 hover:border-[#2457C5] transition-colors flex items-start gap-3"
                >
                  <div
                    className="w-14 h-20 rounded-md shrink-0 flex items-center justify-center text-[#FFFFFF]"
                    style={{ backgroundColor: rec.poster_color }}
                  >
                    <Play className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#14181F] truncate">{rec.title}</div>
                    <div className="text-xs text-[#2457C5] mt-0.5">{rec.reason}</div>
                    <div className="text-xs text-[#5E6673] mt-1">
                      {rec.category} · {Math.round(rec.duration_seconds / 60)} min · {TIER_NAMES[rec.required_tier_rank]}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Main Catalog Grid */}
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-[#14181F]">All available titles ({items.length})</h2>
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => <div key={i} className="h-52 bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg animate-pulse" />)}
            </div>
          ) : items.length === 0 ? (
            <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-8 text-center text-sm text-[#5E6673]">
              No titles match your search.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {items.map((item) => {
                const pct = item.progress
                  ? Math.min(100, Math.round((item.progress.position_seconds / Math.max(1, item.progress.duration_seconds)) * 100))
                  : 0;
                return (
                  <Link
                    key={item.id}
                    href={`/watch/${item.id}`}
                    className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden hover:border-[#2457C5] transition-colors flex flex-col"
                  >
                    <div
                      className="h-32 p-4 flex flex-col justify-between text-[#FFFFFF]"
                      style={{ background: `linear-gradient(135deg, ${item.poster_color} 0%, #0F172A 100%)` }}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium">
                        <span className="px-2 py-0.5 rounded bg-black/30">{item.content_type}</span>
                        <span className="px-2 py-0.5 rounded bg-black/30">{TIER_NAMES[item.required_tier_rank]}</span>
                      </div>
                      <div className="text-base font-semibold truncate">{item.title}</div>
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <p className="text-xs text-[#5E6673] line-clamp-2">{item.synopsis}</p>
                      <div className="space-y-2">
                        {pct > 0 && (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-[#5E6673]">
                              <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {item.progress?.completed ? 'Watched' : 'Resume'}</span>
                              <span>{pct}%</span>
                            </div>
                            <div className="h-1.5 bg-[#F6F7F9] rounded-full overflow-hidden">
                              <div className="h-full bg-[#2457C5]" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-xs text-[#5E6673]">
                          <span>{item.category} · {item.release_year}</span>
                          <span>{Math.round(item.duration_seconds / 60)} min</span>
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

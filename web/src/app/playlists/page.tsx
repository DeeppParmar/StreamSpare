'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2, Play } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Playlist {
  id: string;
  name: string;
  description: string;
  items: Array<{ id: string; content_id: string; title: string; category: string; duration_seconds: number }>;
}

export default function PlaylistsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  const { data: pls } = useQuery({
    queryKey: ['playlists'],
    queryFn: () => apiFetch<{ items: Playlist[] }>('/api/v1/playlists'),
    enabled: !!user,
  });

  const { data: history } = useQuery({
    queryKey: ['watch-progress'],
    queryFn: () => apiFetch<{ items: Array<{ content_id: string; title: string; category: string; position_seconds: number; duration_seconds: number; completed: boolean }> }>('/api/v1/progress'),
    enabled: !!user,
  });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/api/v1/playlists', { method: 'POST', body: JSON.stringify({ name, description: desc }) }),
    onSuccess: () => {
      setName('');
      setDesc('');
      void qc.invalidateQueries({ queryKey: ['playlists'] });
    },
  });

  const removeMut = useMutation({
    mutationFn: ({ plId, contentId }: { plId: string; contentId: string }) =>
      apiFetch(`/api/v1/playlists/${plId}/items/${contentId}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['playlists'] }),
  });

  return (
    <AppShell title="Playlists & Watch History">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold">My Playlists & Watch History</h1>
          <p className="text-sm text-[#5E6673]">Organize titles to watch later and resume where you left off</p>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }}
          className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4 flex flex-wrap gap-3 items-end"
        >
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-[#5E6673] mb-1">New playlist name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#E3E6EB] rounded-lg" placeholder="Friday Night Sci-Fi" />
          </div>
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-medium text-[#5E6673] mb-1">Description</label>
            <input value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#E3E6EB] rounded-lg" placeholder="Optional note" />
          </div>
          <button type="submit" className="h-9 px-4 rounded-lg bg-[#2457C5] text-[#FFFFFF] text-sm font-medium">
            Create playlist
          </button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Saved Playlists</h2>
            {(pls?.items ?? []).map((pl) => (
              <div key={pl.id} className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4 space-y-3">
                <div>
                  <div className="text-sm font-semibold">{pl.name}</div>
                  {pl.description && <div className="text-xs text-[#5E6673]">{pl.description}</div>}
                </div>
                {pl.items.length === 0 ? (
                  <p className="text-xs text-[#5E6673]">No titles added yet.</p>
                ) : (
                  <div className="divide-y divide-[#E3E6EB]">
                    {pl.items.map((it) => (
                      <div key={it.id} className="py-2 flex items-center justify-between text-sm">
                        <Link href={`/watch/${it.content_id}`} className="font-medium text-[#2457C5] hover:underline flex items-center gap-1.5">
                          <Play className="w-3.5 h-3.5" /> {it.title}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeMut.mutate({ plId: pl.id, contentId: it.content_id })}
                          aria-label={`Remove ${it.title}`}
                          className="text-[#5E6673] hover:text-[#B42318]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Watch History</h2>
            <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg divide-y divide-[#E3E6EB]">
              {(history?.items ?? []).length === 0 ? (
                <div className="p-6 text-sm text-[#5E6673]">No watch history recorded yet.</div>
              ) : (
                (history?.items ?? []).map((h) => {
                  const pct = Math.min(100, Math.round((h.position_seconds / Math.max(1, h.duration_seconds)) * 100));
                  return (
                    <Link key={h.content_id} href={`/watch/${h.content_id}`} className="p-4 flex items-center justify-between hover:bg-[#F6F7F9]">
                      <div>
                        <div className="text-sm font-medium">{h.title}</div>
                        <div className="text-xs text-[#5E6673]">{h.category} · {h.completed ? 'Completed' : `${pct}% watched`}</div>
                      </div>
                      <span className="text-xs font-medium text-[#2457C5]">Resume</span>
                    </Link>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

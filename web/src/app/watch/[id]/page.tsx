'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Play, Pause, ShieldCheck, AlertTriangle, Plus, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface DetailResponse {
  item: {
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
    status: string;
  };
  renditions: Array<{ id: string; profile: string; bitrate_kbps: number; codec: string; cdn_path: string }>;
  progress: { position_seconds: number; duration_seconds: number; completed: boolean } | null;
  entitled: boolean;
}

interface AuthzResponse {
  sessionId: string;
  expiresAt: string;
  maxResolution: string;
  signedManifestUrl: string;
  resumePositionSeconds: number;
  renditions: Array<{ profile: string; bitrate_kbps: number; cdn_path: string }>;
}

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();

  const [session, setSession] = useState<AuthzResponse | null>(null);
  const [manifestVerified, setManifestVerified] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [posSeconds, setPosSeconds] = useState(0);
  const [quality, setQuality] = useState('1080p');
  const [playErr, setPlayErr] = useState<string | null>(null);
  const [playlistMsg, setPlaylistMsg] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['catalog-detail', id],
    queryFn: () => apiFetch<DetailResponse>(`/api/v1/catalog/${id}`),
    enabled: !!user && !!id,
  });

  const { data: playlists } = useQuery({
    queryKey: ['playlists'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string }> }>('/api/v1/playlists'),
    enabled: !!user && user.role === 'viewer',
  });

  useEffect(() => {
    if (data?.progress?.position_seconds) {
      setPosSeconds(data.progress.position_seconds);
    }
  }, [data]);

  // Animated HTML5 Canvas stream renderer when playing
  useEffect(() => {
    if (!playing || !canvasRef.current || !data) return;
    const ctx = canvasRef.current.getContext('2d');
    let frame = 0;
    const anim = setInterval(() => {
      frame += 1;
      if (ctx && canvasRef.current) {
        const w = canvasRef.current.width;
        const h = canvasRef.current.height;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, data.item.poster_color || '#1E3A8A');
        grad.addColorStop(1, '#0F172A');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.arc((frame * 6) % w, h / 2 + Math.sin(frame / 10) * 40, 48, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.fillText(data.item.title, 32, 54);
        ctx.font = '14px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(`Streaming ${quality} · Signed Session Active`, 32, 82);
      }
      setPosSeconds((p) => Math.min(data.item.duration_seconds, p + 1));
    }, 1000);
    return () => clearInterval(anim);
  }, [playing, data, quality]);

  const startPlaybackMut = useMutation({
    mutationFn: async () => {
      setPlayErr(null);
      const fp = typeof window !== 'undefined' ? `${navigator.userAgent.slice(0, 40)}-web` : 'web-browser';
      const authz = await apiFetch<AuthzResponse>('/api/v1/playback/authorize', {
        method: 'POST',
        body: JSON.stringify({
          contentId: id,
          deviceFingerprint: fp,
          deviceName: 'StreamSphere Web Player',
          platform: 'Web',
        }),
      });
      const manifest = await apiFetch<{ authorized: boolean }>(authz.signedManifestUrl);
      if (!manifest.authorized) throw new Error('Manifest verification failed');
      return authz;
    },
    onSuccess: (authz) => {
      setSession(authz);
      setManifestVerified(true);
      setQuality(authz.maxResolution === '4K' ? '1080p' : authz.maxResolution);
      setPosSeconds(authz.resumePositionSeconds || 0);
      setPlaying(true);
    },
    onError: (err) => {
      setPlaying(false);
      setPlayErr(err instanceof ApiError ? err.payload.message : 'Unable to start playback');
    },
  });

  const syncProgressMut = useMutation({
    mutationFn: (sec: number) =>
      apiFetch('/api/v1/progress', {
        method: 'POST',
        body: JSON.stringify({
          contentId: id,
          positionSeconds: sec,
          durationSeconds: data?.item.duration_seconds ?? 3600,
        }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['catalog-detail', id] }),
  });

  const addPlaylistMut = useMutation({
    mutationFn: (plId: string) =>
      apiFetch(`/api/v1/playlists/${plId}/items`, {
        method: 'POST',
        body: JSON.stringify({ contentId: id }),
      }),
    onSuccess: () => {
      setPlaylistMsg('Added to your playlist.');
      void qc.invalidateQueries({ queryKey: ['playlists'] });
    },
  });

  return (
    <AppShell title={data?.item.title ?? 'Watch'}>
      <div className="space-y-6">
        <Link href="/browse" className="inline-flex items-center gap-1.5 text-sm text-[#5E6673] hover:text-[#14181F]">
          <ArrowLeft className="w-4 h-4" /> Back to catalog
        </Link>

        {isLoading || !data ? (
          <div className="h-80 bg-[#FFFFFF] border border-[#E3E6EB] rounded-xl animate-pulse" />
        ) : (
          <>
            {/* Player Surface */}
            <section className="bg-[#0F172A] rounded-xl overflow-hidden border border-[#1E293B] text-[#FFFFFF]">
              <div className="relative aspect-video max-h-[460px] w-full flex items-center justify-center bg-[#0B1120]">
                {session && manifestVerified ? (
                  <canvas ref={canvasRef} width={960} height={540} className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-6 space-y-4 max-w-lg">
                    <div className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-white/10">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>Entitlement & Signed URL Protected</span>
                    </div>
                    <h1 className="text-2xl font-semibold">{data.item.title}</h1>
                    <p className="text-sm text-white/75">{data.item.synopsis}</p>
                    {playErr ? (
                      <div role="alert" className="bg-[#FEF2F2] text-[#B42318] border border-[#FECACA] rounded-lg p-3 text-sm flex items-center gap-2 text-left">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{playErr}</span>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => startPlaybackMut.mutate()}
                      disabled={startPlaybackMut.isPending}
                      className="h-11 px-6 rounded-lg bg-[#2457C5] text-[#FFFFFF] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#1D48A8]"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>{startPlaybackMut.isPending ? 'Authorizing stream...' : posSeconds > 0 ? `Resume from ${Math.floor(posSeconds / 60)}m` : 'Start playback'}</span>
                    </button>
                  </div>
                )}
              </div>

              {session && (
                <div className="bg-[#111827] px-4 py-3 flex flex-wrap items-center justify-between gap-4 border-t border-[#1E293B]">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !playing;
                        setPlaying(next);
                        if (!next) syncProgressMut.mutate(posSeconds);
                      }}
                      className="h-8 px-3 rounded bg-[#2457C5] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{playing ? 'Pause' : 'Play'}</span>
                    </button>
                    <input
                      aria-label="Seek playback position"
                      type="range"
                      min={0}
                      max={data.item.duration_seconds}
                      value={posSeconds}
                      onChange={(e) => setPosSeconds(Number(e.target.value))}
                      onMouseUp={() => syncProgressMut.mutate(posSeconds)}
                      className="w-48 md:w-72"
                    />
                    <span className="text-xs tabular-nums text-white/80">
                      {Math.floor(posSeconds / 60)}:{String(posSeconds % 60).padStart(2, '0')} / {Math.floor(data.item.duration_seconds / 60)}:00
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Stream quality"
                      value={quality}
                      onChange={(e) => setQuality(e.target.value)}
                      className="h-8 px-2 text-xs rounded bg-[#1E293B] border border-[#334155] text-[#FFFFFF]"
                    >
                      {session.renditions.map((r) => (
                        <option key={r.profile} value={r.profile}>{r.profile} ({r.bitrate_kbps} kbps)</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => syncProgressMut.mutate(posSeconds)}
                      className="h-8 px-3 rounded border border-[#334155] text-xs hover:bg-[#1E293B]"
                    >
                      Save progress
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Metadata & Playlist Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{data.item.title}</h2>
                  <span className="text-xs px-2.5 py-0.5 rounded bg-[#F6F7F9] border border-[#E3E6EB] text-[#5E6673]">
                    {data.item.maturity_rating} · {data.item.release_year} · {data.item.category}
                  </span>
                </div>
                <p className="text-sm text-[#5E6673]">{data.item.synopsis}</p>
                <div className="pt-2 border-t border-[#E3E6EB]">
                  <div className="text-xs font-medium text-[#5E6673] mb-2">Available Adaptive Renditions</div>
                  <div className="flex flex-wrap gap-2">
                    {data.renditions.map((r) => (
                      <span key={r.id} className="text-xs px-2.5 py-1 rounded bg-[#F6F7F9] border border-[#E3E6EB]">
                        {r.profile} · {r.bitrate_kbps} kbps
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {user?.role === 'viewer' && (
                <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold">Save to Playlist</h3>
                  <div className="flex gap-2">
                    <select
                      aria-label="Choose playlist"
                      value={selectedPlaylistId || playlists?.items[0]?.id || ''}
                      onChange={(e) => setSelectedPlaylistId(e.target.value)}
                      className="flex-1 h-9 px-2.5 text-sm border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]"
                    >
                      {(playlists?.items ?? []).map((pl) => (
                        <option key={pl.id} value={pl.id}>{pl.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!(selectedPlaylistId || playlists?.items[0]?.id)}
                      onClick={() => addPlaylistMut.mutate(selectedPlaylistId || playlists!.items[0].id)}
                      className="h-9 px-3 rounded-lg bg-[#2457C5] text-[#FFFFFF] text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  {playlistMsg && (
                    <div className="text-xs text-[#1B7F4B] flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {playlistMsg}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

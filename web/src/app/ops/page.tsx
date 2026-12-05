'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface JobRow {
  id: string;
  content_title: string;
  source_filename: string;
  job_type: string;
  status: string;
  attempts: number;
  last_error: string | null;
}

export default function OpsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);

  const { data: analytics } = useQuery({
    queryKey: ['ops-analytics'],
    queryFn: () => apiFetch<{
      total_content: number;
      published_content: number;
      active_streams: number;
      active_subs: number;
      job_success_rate: number;
      failed_jobs: number;
      by_category: Array<{ category: string; count: number }>;
    }>('/api/v1/ops/analytics'),
    enabled: !!user,
  });

  const { data: jobs } = useQuery({
    queryKey: ['ops-jobs'],
    queryFn: () => apiFetch<{ items: JobRow[] }>('/api/v1/ops/jobs'),
    enabled: !!user,
  });

  const retryMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/ops/jobs/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      setMsg('Transcoding job retried and completed; renditions are now READY.');
      void qc.invalidateQueries({ queryKey: ['ops-jobs'] });
      void qc.invalidateQueries({ queryKey: ['ops-analytics'] });
    },
  });

  const failMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/ops/jobs/${id}/fail`, { method: 'POST' }),
    onSuccess: () => {
      setMsg('Simulated worker timeout on job for incident drill.');
      void qc.invalidateQueries({ queryKey: ['ops-jobs'] });
      void qc.invalidateQueries({ queryKey: ['ops-analytics'] });
    },
  });

  return (
    <AppShell title="Media Ops & Transcoding">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Media Operations & Transcoding Pipeline</h1>
          <p className="text-sm text-[#5E6673]">Monitor active streams, retry failed transcoding jobs, and inspect catalog distribution</p>
        </div>

        {msg && <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#1B7F4B] rounded-lg px-4 py-2.5 text-sm">{msg}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4">
            <div className="text-xs text-[#5E6673]">Published Titles</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{analytics?.published_content ?? 0}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4">
            <div className="text-xs text-[#5E6673]">Active Streams</div>
            <div className="text-2xl font-semibold tabular-nums mt-1 text-[#2457C5]">{analytics?.active_streams ?? 0}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4">
            <div className="text-xs text-[#5E6673]">Job Success Rate</div>
            <div className="text-2xl font-semibold tabular-nums mt-1 text-[#1B7F4B]">{analytics?.job_success_rate ?? 100}%</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4">
            <div className="text-xs text-[#5E6673]">Failed / Dead-Letter Jobs</div>
            <div className="text-2xl font-semibold tabular-nums mt-1 text-[#B45309]">{analytics?.failed_jobs ?? 0}</div>
          </div>
        </div>

        {analytics?.by_category && (
          <section className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5">
            <h2 className="text-base font-semibold mb-3">Catalog Titles by Category</h2>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.by_category} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3E6EB" vertical={false} />
                  <XAxis dataKey="category" tick={{ fill: '#5E6673', fontSize: 12 }} axisLine={{ stroke: '#E3E6EB' }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#5E6673', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2457C5" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        <section className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E3E6EB] font-semibold text-sm">Transcoding & Media Processing Jobs</div>
          <table className="w-full text-sm">
            <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
              <tr>
                <th className="px-3 py-2 font-medium">Title</th>
                <th className="px-3 py-2 font-medium">Source File</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Attempts</th>
                <th className="px-3 py-2 font-medium">Last Error</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E6EB]">
              {(jobs?.items ?? []).map((j) => (
                <tr key={j.id} className="h-10">
                  <td className="px-3 font-medium">{j.content_title}</td>
                  <td className="px-3 text-[#5E6673]">{j.source_filename}</td>
                  <td className="px-3 text-[#5E6673]">{j.job_type}</td>
                  <td className="px-3">
                    <span className={`text-xs px-2 py-0.5 rounded border ${
                      j.status === 'COMPLETED' ? 'bg-[#ECFDF5] text-[#1B7F4B] border-[#A7F3D0]'
                        : 'bg-[#FEF2F2] text-[#B42318] border-[#FECACA]'
                    }`}>
                      {j.status}
                    </span>
                  </td>
                  <td className="px-3 tabular-nums">{j.attempts}</td>
                  <td className="px-3 text-xs text-[#5E6673] max-w-xs truncate">{j.last_error ?? '—'}</td>
                  <td className="px-3 text-right space-x-2">
                    {j.status !== 'COMPLETED' ? (
                      <button
                        type="button"
                        onClick={() => retryMut.mutate(j.id)}
                        className="h-7 px-2.5 text-xs font-medium rounded bg-[#2457C5] text-[#FFFFFF] inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" /> Retry job
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => failMut.mutate(j.id)}
                        className="h-7 px-2.5 text-xs rounded border border-[#E3E6EB] text-[#B45309] inline-flex items-center gap-1"
                      >
                        <AlertTriangle className="w-3 h-3" /> Simulate failure
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </AppShell>
  );
}

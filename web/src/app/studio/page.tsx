'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, CheckCircle2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface StudioItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  content_type: string;
  required_tier_rank: number;
  status: string;
  ready_renditions: number;
  version: number;
}

export default function StudioPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [uploadFor, setUploadFor] = useState<StudioItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [form, setForm] = useState({
    slug: '',
    title: '',
    synopsis: '',
    category: 'Sci-Fi',
    contentType: 'MOVIE',
    releaseYear: '2026',
    durationSeconds: '3600',
    requiredTierRank: '1',
  });
  const [uploadForm, setUploadForm] = useState({ filename: 'master-1080p.mp4', resolution: '1080p', sizeMb: '250' });

  const { data } = useQuery({
    queryKey: ['studio-catalog'],
    queryFn: () => apiFetch<{ items: StudioItem[] }>('/api/v1/catalog'),
    enabled: !!user,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/catalog', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          releaseYear: Number(form.releaseYear),
          durationSeconds: Number(form.durationSeconds),
          requiredTierRank: Number(form.requiredTierRank),
        }),
      }),
    onSuccess: () => {
      setShowCreate(false);
      setMsg('Title created as DRAFT. Upload a media asset and publish when ready.');
      setForm({ slug: '', title: '', synopsis: '', category: 'Sci-Fi', contentType: 'MOVIE', releaseYear: '2026', durationSeconds: '3600', requiredTierRank: '1' });
      void qc.invalidateQueries({ queryKey: ['studio-catalog'] });
    },
    onError: (e) => setErr(e instanceof ApiError ? e.payload.message : 'Failed to create title'),
  });

  const uploadMut = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/media/upload', {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: JSON.stringify({
          contentId: uploadFor!.id,
          filename: uploadForm.filename,
          mimeType: 'video/mp4',
          sizeBytes: Number(uploadForm.sizeMb) * 1024 * 1024,
          resolution: uploadForm.resolution,
          durationSeconds: 3600,
        }),
      }),
    onSuccess: () => {
      setMsg(`Uploaded asset & generated adaptive renditions for ${uploadFor?.title}.`);
      setUploadFor(null);
      void qc.invalidateQueries({ queryKey: ['studio-catalog'] });
    },
    onError: (e) => setErr(e instanceof ApiError ? e.payload.message : 'Upload failed'),
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status, version }: { id: string; status: string; version: number }) =>
      apiFetch(`/api/v1/catalog/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, version }),
      }),
    onSuccess: () => {
      setMsg('Catalog status updated.');
      void qc.invalidateQueries({ queryKey: ['studio-catalog'] });
    },
    onError: (e) => setErr(e instanceof ApiError ? e.payload.message : 'Update failed'),
  });

  return (
    <AppShell title="Content Studio">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Content Studio & Metadata</h1>
            <p className="text-sm text-[#5E6673]">Create catalog entries, upload master video assets, and publish titles</p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="h-9 px-4 rounded-lg bg-[#2457C5] text-[#FFFFFF] text-sm font-medium hover:bg-[#1D48A8]"
          >
            {showCreate ? 'Close form' : 'New title'}
          </button>
        </div>

        {msg && <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#1B7F4B] rounded-lg px-4 py-2.5 text-sm flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{msg}</div>}
        {err && <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B42318] rounded-lg px-4 py-2.5 text-sm">{err}</div>}

        {showCreate && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Slug</label>
              <input required value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="solar-drift" className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Title</label>
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Solar Drift" className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]">
                <option value="Sci-Fi">Sci-Fi</option>
                <option value="Mystery">Mystery</option>
                <option value="Documentary">Documentary</option>
                <option value="Action">Action</option>
                <option value="Shorts">Shorts</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Format</label>
              <select value={form.contentType} onChange={(e) => setForm({ ...form, contentType: e.target.value })} className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]">
                <option value="MOVIE">Movie</option>
                <option value="SERIES">Series</option>
                <option value="DOCUMENTARY">Documentary</option>
                <option value="SHORT">Short</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Required Plan Tier</label>
              <select value={form.requiredTierRank} onChange={(e) => setForm({ ...form, requiredTierRank: e.target.value })} className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]">
                <option value="0">Free (0)</option>
                <option value="1">Basic+ (1)</option>
                <option value="2">Pro+ (2)</option>
                <option value="3">Ultra (3)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Synopsis</label>
              <input required value={form.synopsis} onChange={(e) => setForm({ ...form, synopsis: e.target.value })} placeholder="Short description..." className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg" />
            </div>
            <div className="md:col-span-3 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="h-9 px-3 rounded-lg border border-[#E3E6EB]">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#2457C5] text-[#FFFFFF] font-medium">Save draft</button>
            </div>
          </form>
        )}

        {uploadFor && (
          <form onSubmit={(e) => { e.preventDefault(); uploadMut.mutate(); }} className="bg-[#FFFFFF] border border-[#2457C5] rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="md:col-span-3 font-medium">Upload Master Asset for {uploadFor.title}</div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Filename</label>
              <input required value={uploadForm.filename} onChange={(e) => setUploadForm({ ...uploadForm, filename: e.target.value })} className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E6673] mb-1">Source Resolution</label>
              <select value={uploadForm.resolution} onChange={(e) => setUploadForm({ ...uploadForm, resolution: e.target.value })} className="w-full h-9 px-3 border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]">
                <option value="1080p">1080p</option>
                <option value="4K">4K</option>
                <option value="720p">720p</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button type="button" onClick={() => setUploadFor(null)} className="h-9 px-3 rounded-lg border border-[#E3E6EB]">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#2457C5] text-[#FFFFFF] font-medium">Validate & Upload</button>
            </div>
          </form>
        )}

        <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
              <tr>
                <th className="px-3 py-2 font-medium">Title</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Format</th>
                <th className="px-3 py-2 font-medium">Renditions</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E6EB]">
              {(data?.items ?? []).map((item) => (
                <tr key={item.id} className="h-10">
                  <td className="px-3 font-medium">{item.title}</td>
                  <td className="px-3 text-[#5E6673]">{item.category}</td>
                  <td className="px-3 text-[#5E6673]">{item.content_type}</td>
                  <td className="px-3 tabular-nums">{item.ready_renditions} ready</td>
                  <td className="px-3">
                    <span className={`text-xs px-2 py-0.5 rounded border ${item.status === 'PUBLISHED' ? 'bg-[#ECFDF5] text-[#1B7F4B] border-[#A7F3D0]' : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="px-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setUploadFor(item)}
                      className="h-7 px-2.5 text-xs rounded border border-[#E3E6EB] hover:bg-[#F6F7F9] inline-flex items-center gap-1"
                    >
                      <Upload className="w-3 h-3" /> Upload
                    </button>
                    {item.status !== 'PUBLISHED' && (
                      <button
                        type="button"
                        onClick={() => statusMut.mutate({ id: item.id, status: 'PUBLISHED', version: item.version })}
                        className="h-7 px-2.5 text-xs font-medium rounded bg-[#2457C5] text-[#FFFFFF]"
                      >
                        Publish
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}

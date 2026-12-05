'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface SubscriberRow {
  id: string;
  email: string;
  full_name: string;
  subscription_id: string | null;
  sub_status: string | null;
  plan_name: string | null;
  current_period_end: string | null;
  active_devices: number;
}

export default function SupportPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['support-subscribers', q],
    queryFn: () => apiFetch<{ items: SubscriberRow[] }>(`/api/v1/support/subscribers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    enabled: !!user,
  });

  const statusMut = useMutation({
    mutationFn: ({ subId, status }: { subId: string; status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' }) =>
      apiFetch(`/api/v1/support/subscriptions/${subId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_res, vars) => {
      setMsg(`Subscription status updated to ${vars.status}. Active playback sessions updated accordingly.`);
      void qc.invalidateQueries({ queryKey: ['support-subscribers'] });
    },
  });

  const grantMut = useMutation({
    mutationFn: (userId: string) =>
      apiFetch('/api/v1/support/entitlements', {
        method: 'POST',
        body: JSON.stringify({ userId, entitlementKey: 'SUPPORT_COMPLIMENTARY_7D', days: 7 }),
      }),
    onSuccess: () => setMsg('Granted 7-day complimentary entitlement override.'),
  });

  return (
    <AppShell title="Subscriber Support">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Subscriber & Entitlement Support</h1>
            <p className="text-sm text-[#5E6673]">Inspect viewer plans, expire/renew subscriptions, and grant support overrides</p>
          </div>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search subscriber email..."
            className="h-9 px-3 text-sm border border-[#E3E6EB] rounded-lg bg-[#FFFFFF] w-64"
          />
        </div>

        {msg && <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#1B7F4B] rounded-lg px-4 py-2.5 text-sm">{msg}</div>}

        <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
              <tr>
                <th className="px-3 py-2 font-medium">Subscriber</th>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Plan</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Devices</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E6EB]">
              {(data?.items ?? []).map((s) => (
                <tr key={s.id} className="h-10">
                  <td className="px-3 font-medium">{s.full_name}</td>
                  <td className="px-3 text-[#5E6673]">{s.email}</td>
                  <td className="px-3">{s.plan_name ?? 'None'}</td>
                  <td className="px-3">
                    <span className={`text-xs px-2 py-0.5 rounded border ${
                      s.sub_status === 'ACTIVE' ? 'bg-[#ECFDF5] text-[#1B7F4B] border-[#A7F3D0]' : 'bg-[#FEF2F2] text-[#B42318] border-[#FECACA]'
                    }`}>
                      {s.sub_status ?? 'NONE'}
                    </span>
                  </td>
                  <td className="px-3 tabular-nums">{s.active_devices}</td>
                  <td className="px-3 text-right space-x-1.5">
                    {s.subscription_id && s.sub_status !== 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => statusMut.mutate({ subId: s.subscription_id!, status: 'ACTIVE' })}
                        className="h-7 px-2.5 text-xs font-medium rounded bg-[#2457C5] text-[#FFFFFF]"
                      >
                        Renew
                      </button>
                    )}
                    {s.subscription_id && s.sub_status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => statusMut.mutate({ subId: s.subscription_id!, status: 'EXPIRED' })}
                        className="h-7 px-2.5 text-xs rounded border border-[#FECACA] text-[#B42318] hover:bg-[#FEF2F2]"
                      >
                        Expire now
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => grantMut.mutate(s.id)}
                      className="h-7 px-2.5 text-xs rounded border border-[#E3E6EB] hover:bg-[#F6F7F9]"
                    >
                      +7d pass
                    </button>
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

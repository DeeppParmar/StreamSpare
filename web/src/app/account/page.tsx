'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Smartphone } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function AccountPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const { data: me } = useQuery({
    queryKey: ['me-account'],
    queryFn: () => apiFetch<{
      subscription: { id: string; status: string; plan_code: string; plan_name: string; price_monthly: string; max_concurrent_devices: number; max_resolution: string; current_period_end: string; cancel_at_period_end: boolean } | null;
      devices: Array<{ id: string; device_name: string; platform: string; last_seen_at: string; revoked_at: string | null }>;
    }>('/api/v1/me'),
    enabled: !!user,
  });

  const { data: plans } = useQuery({
    queryKey: ['plans'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; code: string; name: string; price_monthly: string; max_concurrent_devices: number; max_resolution: string }> }>('/api/v1/plans'),
    enabled: !!user,
  });

  const subscribeMut = useMutation({
    mutationFn: (planId: string) =>
      apiFetch('/api/v1/subscriptions/subscribe', {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: JSON.stringify({ planId }),
      }),
    onSuccess: () => {
      setMsg('Subscription plan updated and active.');
      setErr(null);
      void qc.invalidateQueries({ queryKey: ['me-account'] });
    },
    onError: (e) => setErr(e instanceof ApiError ? e.payload.message : 'Failed to update plan'),
  });

  const cancelMut = useMutation({
    mutationFn: () => apiFetch('/api/v1/subscriptions/cancel', { method: 'POST' }),
    onSuccess: () => {
      setMsg('Auto-renewal cancelled at end of billing period.');
      void qc.invalidateQueries({ queryKey: ['me-account'] });
    },
  });

  return (
    <AppShell title="Plan & Devices">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Subscription Plan & Registered Devices</h1>
          <p className="text-sm text-[#5E6673]">Manage your streaming tier, device limits, and billing renewal</p>
        </div>

        {msg && <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#1B7F4B] rounded-lg px-4 py-2.5 text-sm">{msg}</div>}
        {err && <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B42318] rounded-lg px-4 py-2.5 text-sm">{err}</div>}

        <section className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          {me?.subscription ? (
            <>
              <div>
                <div className="text-xs font-medium text-[#5E6673]">Current Plan</div>
                <div className="text-lg font-semibold">{me.subscription.plan_name} · ${me.subscription.price_monthly}/mo</div>
                <div className="text-xs text-[#5E6673] mt-0.5">
                  Status: <span className="font-medium text-[#14181F]">{me.subscription.status}</span> · Max {me.subscription.max_concurrent_devices} concurrent devices · {me.subscription.max_resolution}
                </div>
              </div>
              {me.subscription.status === 'ACTIVE' && !me.subscription.cancel_at_period_end && (
                <button
                  type="button"
                  onClick={() => cancelMut.mutate()}
                  className="h-9 px-3 text-sm rounded-lg border border-[#E3E6EB] text-[#B42318] hover:bg-[#FEF2F2]"
                >
                  Cancel auto-renewal
                </button>
              )}
            </>
          ) : (
            <div className="text-sm text-[#5E6673]">No active subscription. Choose a plan below to start streaming.</div>
          )}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(plans?.items ?? []).map((p) => {
            const isCurrent = me?.subscription?.plan_code === p.code && me?.subscription?.status === 'ACTIVE';
            return (
              <div key={p.id} className={`bg-[#FFFFFF] border rounded-lg p-5 flex flex-col justify-between ${isCurrent ? 'border-[#2457C5]' : 'border-[#E3E6EB]'}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">{p.name}</h2>
                    {isCurrent && <CheckCircle2 className="w-4 h-4 text-[#2457C5]" />}
                  </div>
                  <div className="text-2xl font-semibold mt-2">${p.price_monthly}<span className="text-xs font-normal text-[#5E6673]">/mo</span></div>
                  <ul className="mt-3 space-y-1 text-xs text-[#5E6673]">
                    <li>Up to {p.max_concurrent_devices} concurrent stream(s)</li>
                    <li>Max resolution: {p.max_resolution}</li>
                  </ul>
                </div>
                <button
                  type="button"
                  disabled={isCurrent || subscribeMut.isPending}
                  onClick={() => subscribeMut.mutate(p.id)}
                  className={`mt-4 h-9 rounded-lg text-sm font-medium ${isCurrent ? 'bg-[#F6F7F9] text-[#5E6673]' : 'bg-[#2457C5] text-[#FFFFFF] hover:bg-[#1D48A8]'}`}
                >
                  {isCurrent ? 'Current plan' : 'Switch to plan'}
                </button>
              </div>
            );
          })}
        </section>

        <section className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#2457C5]" />
            <h2 className="text-base font-semibold">Registered Devices</h2>
          </div>
          {(me?.devices ?? []).length === 0 ? (
            <p className="text-sm text-[#5E6673]">No devices registered yet.</p>
          ) : (
            <div className="divide-y divide-[#E3E6EB] text-sm">
              {me!.devices.map((d) => (
                <div key={d.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-medium">{d.device_name}</div>
                    <div className="text-xs text-[#5E6673]">{d.platform} · Last active {d.last_seen_at.slice(0, 16)}</div>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded border ${d.revoked_at ? 'bg-[#FEF2F2] text-[#B42318] border-[#FECACA]' : 'bg-[#ECFDF5] text-[#1B7F4B] border-[#A7F3D0]'}`}>
                    {d.revoked_at ? 'REVOKED' : 'ACTIVE'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

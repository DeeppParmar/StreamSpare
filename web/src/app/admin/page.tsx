'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { ROLE_LABELS, Role, useAuth } from '@/lib/auth';

export default function AdminPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'users' | 'plans' | 'audit' | 'notifications'>('users');
  const [newUser, setNewUser] = useState({ email: '', fullName: '', password: 'DemoPass123!', role: 'viewer' as Role });

  const { data: users } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; email: string; full_name: string; role: Role; status: string }> }>('/api/v1/admin/users'),
    enabled: !!user && tab === 'users',
  });

  const { data: plans } = useQuery({
    queryKey: ['admin-plans'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; code: string; name: string; price_monthly: string; max_concurrent_devices: number; max_resolution: string }> }>('/api/v1/plans'),
    enabled: !!user && tab === 'plans',
  });

  const { data: audit } = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; actor_role: string; action: string; entity_type: string; entity_id: string; created_at: string }> }>('/api/v1/admin/audit'),
    enabled: !!user && tab === 'audit',
  });

  const { data: notifs } = useQuery({
    queryKey: ['admin-notifs'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; channel: string; recipient: string; subject: string; status: string; created_at: string }> }>('/api/v1/admin/notifications'),
    enabled: !!user && tab === 'notifications',
  });

  const createUserMut = useMutation({
    mutationFn: () => apiFetch('/api/v1/admin/users', { method: 'POST', body: JSON.stringify(newUser) }),
    onSuccess: () => {
      setNewUser({ email: '', fullName: '', password: 'DemoPass123!', role: 'viewer' });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  return (
    <AppShell title="Administration">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Platform Administration</h1>
            <p className="text-sm text-[#5E6673]">Manage staff roles, subscription tiers, audit logs, and email notifications</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([
              ['users', 'Users & roles'],
              ['plans', 'Plans & limits'],
              ['audit', 'Audit log'],
              ['notifications', 'Notifications'],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`h-8 px-3 text-xs font-medium rounded-lg border ${tab === k ? 'bg-[#2457C5] text-[#FFFFFF] border-[#2457C5]' : 'bg-[#FFFFFF] text-[#5E6673] border-[#E3E6EB]'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'users' && (
          <div className="space-y-4">
            <form onSubmit={(e) => { e.preventDefault(); createUserMut.mutate(); }} className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
              <input required placeholder="Full name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className="h-9 px-3 border border-[#E3E6EB] rounded-lg" />
              <input required type="email" placeholder="Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className="h-9 px-3 border border-[#E3E6EB] rounded-lg" />
              <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as Role })} className="h-9 px-3 border border-[#E3E6EB] rounded-lg bg-[#FFFFFF]">
                {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#2457C5] text-[#FFFFFF] font-medium">Create user</button>
            </form>

            <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Email</th>
                    <th className="px-3 py-2 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E6EB]">
                  {(users?.items ?? []).map((u) => (
                    <tr key={u.id} className="h-9">
                      <td className="px-3 font-medium">{u.full_name}</td>
                      <td className="px-3 text-[#5E6673]">{u.email}</td>
                      <td className="px-3">{ROLE_LABELS[u.role]}</td>
                      <td className="px-3">{u.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'plans' && (
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
                <tr>
                  <th className="px-3 py-2 font-medium">Code</th>
                  <th className="px-3 py-2 font-medium">Plan Name</th>
                  <th className="px-3 py-2 font-medium">Max Devices</th>
                  <th className="px-3 py-2 font-medium">Max Resolution</th>
                  <th className="px-3 py-2 font-medium text-right">Monthly Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E6EB]">
                {(plans?.items ?? []).map((p) => (
                  <tr key={p.id} className="h-9">
                    <td className="px-3 font-medium">{p.code}</td>
                    <td className="px-3">{p.name}</td>
                    <td className="px-3 tabular-nums">{p.max_concurrent_devices}</td>
                    <td className="px-3">{p.max_resolution}</td>
                    <td className="px-3 text-right tabular-nums">${p.price_monthly}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'audit' && (
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
                <tr>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Actor Role</th>
                  <th className="px-3 py-2 font-medium">Entity</th>
                  <th className="px-3 py-2 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E6EB]">
                {(audit?.items ?? []).map((a) => (
                  <tr key={a.id} className="h-9">
                    <td className="px-3 font-medium">{a.action}</td>
                    <td className="px-3 text-[#5E6673]">{a.actor_role ?? 'system'}</td>
                    <td className="px-3 text-[#5E6673]">{a.entity_type}</td>
                    <td className="px-3 text-xs tabular-nums text-[#5E6673]">{a.created_at.slice(0, 19)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="bg-[#FFFFFF] border border-[#E3E6EB] rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#F6F7F9] text-left text-xs text-[#5E6673] border-b border-[#E3E6EB]">
                <tr>
                  <th className="px-3 py-2 font-medium">Channel</th>
                  <th className="px-3 py-2 font-medium">Recipient</th>
                  <th className="px-3 py-2 font-medium">Subject</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E6EB]">
                {(notifs?.items ?? []).map((n) => (
                  <tr key={n.id} className="h-9">
                    <td className="px-3 font-medium">{n.channel}</td>
                    <td className="px-3 text-[#5E6673]">{n.recipient}</td>
                    <td className="px-3">{n.subject}</td>
                    <td className="px-3">{n.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

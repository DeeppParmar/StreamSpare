'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlayCircle } from 'lucide-react';
import { ROLE_HOME, useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Viewer (Pro Active)', email: 'viewer@streamsphere.local', desc: 'Browse, stream 1080p, playlists, watch history' },
  { label: 'Viewer (Expired Plan)', email: 'expired@streamsphere.local', desc: 'Test expired-subscription playback block' },
  { label: 'Content Editor', email: 'editor@streamsphere.local', desc: 'Catalog metadata, media upload, publish' },
  { label: 'Media Ops Engineer', email: 'ops@streamsphere.local', desc: 'Transcoding jobs, retries, streaming analytics' },
  { label: 'Subscription Support', email: 'support@streamsphere.local', desc: 'Subscriber plans, expiry, manual entitlements' },
  { label: 'Administrator', email: 'admin@streamsphere.local', desc: 'Users, roles, audit logs, notifications' },
];

export default function LoginPage() {
  const { login, register, user } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = 'Sign in · StreamSphere';
    if (user) {
      router.replace(ROLE_HOME[user.role] ?? '/browse');
    }
  }, [user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(email, fullName, password);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.payload.message : 'Unable to reach server');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F6F7F9] p-4">
      <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E3E6EB] rounded-xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <PlayCircle className="w-7 h-7 text-[#2457C5]" />
            <div>
              <h1 className="text-xl font-semibold text-[#14181F]">StreamSphere</h1>
              <p className="text-xs text-[#5E6673]">Video Content & Subscription Platform</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}
            className="text-xs font-medium text-[#2457C5] hover:underline"
          >
            {mode === 'login' ? 'Create viewer account' : 'Back to sign in'}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="fullName" className="block text-sm font-medium text-[#14181F] mb-1">Full name</label>
              <input
                id="fullName"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#E3E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2457C5]"
                placeholder="Alex Morgan"
              />
            </div>
          )}
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-[#14181F] mb-1">Email address</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-[#E3E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2457C5]"
              placeholder="viewer@streamsphere.local"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-[#14181F] mb-1">Password</label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-[#E3E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2457C5]"
              placeholder="DemoPass123!"
            />
          </div>

          {error && (
            <div role="alert" className="text-sm text-[#B42318] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 bg-[#2457C5] text-[#FFFFFF] text-sm font-medium rounded-lg hover:bg-[#1D48A8] disabled:opacity-60"
          >
            {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="mt-6 pt-5 border-t border-[#E3E6EB]">
            <div className="text-xs font-medium text-[#5E6673] mb-2">
              Demo roles (click to auto-fill, password: <code>DemoPass123!</code>)
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => { setEmail(acc.email); setPassword('DemoPass123!'); }}
                  className="text-left px-3 py-2 rounded-lg border border-[#E3E6EB] hover:bg-[#F6F7F9] flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-medium text-[#14181F]">{acc.label}</div>
                    <div className="text-[11px] text-[#5E6673]">{acc.desc}</div>
                  </div>
                  <span className="text-[11px] text-[#2457C5] font-medium shrink-0">Use</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

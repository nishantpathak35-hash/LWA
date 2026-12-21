'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { StateProvider, useAppState } from '../../components/StateProvider';
import LoginScreen from '../../components/LoginScreen';
import HrmsStandaloneShell from '../../components/hrms/HrmsStandaloneShell';

function readInviteToken() {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return params.get('invite') || '';
}

function HrmsAppContent() {
  const { token, user, loading, error, logout } = useAppState();
  const [inviteToken, setInviteToken] = useState(readInviteToken);

  const handleClearInvite = () => {
    setInviteToken('');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url);
    }
  };

  if (token && !user && !loading && error) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-background text-foreground p-6 text-center gap-4">
        <div className="max-w-sm space-y-2">
          <h2 className="text-base font-bold">Could not load HRMS session</h2>
          <p className="text-xs text-muted-foreground">{String(error).replace(/^Error:\s*/i, '')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => window.location.reload()} className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-xs font-semibold cursor-pointer">
            Retry
          </button>
          <button type="button" onClick={logout} className="px-4 py-2 rounded-md border border-border bg-card text-foreground text-xs font-semibold cursor-pointer">
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (loading || (token && !user)) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-background text-foreground select-none">
        <div className="flex flex-col items-center gap-4 animate-logo-beat">
          <div className="relative flex items-center justify-center w-16 h-16 rounded-2xl bg-card border border-border shadow-sm overflow-hidden p-2.5">
            <Image
              src="/api/brand-logo"
              alt="Luxeworx Atelier"
              width={64}
              height={64}
              unoptimized
              priority
              className="h-full w-full object-contain"
            />
          </div>
          <div className="flex flex-col items-center gap-1">
            <span className="text-xs font-semibold tracking-wider text-primary font-display">LUXEWORX ATELIER</span>
            <span className="text-[11px] text-muted-foreground font-medium">HRMS &amp; Workforce Portal</span>
          </div>
        </div>
      </div>
    );
  }

  if (!token) {
    return <LoginScreen inviteToken={inviteToken} clearInvite={handleClearInvite} />;
  }

  return <HrmsStandaloneShell />;
}

export default function HrmsPage() {
  return (
    <StateProvider lightweight>
      <HrmsAppContent />
    </StateProvider>
  );
}

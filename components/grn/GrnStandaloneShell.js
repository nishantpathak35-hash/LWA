'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAppState } from '../StateProvider';
import BrandIdentity from '../BrandIdentity';
import { GRNListView } from '../views/grn/GRNListView';
import { Button } from '../ui/core';
import { LogOut, ArrowLeft, Sun, Moon } from 'lucide-react';
import { isSuperAdmin } from '../../app/lib/config';
import { isGrnOnlyUser } from '../../app/lib/permissions';

export default function GrnStandaloneShell() {
  const { user, call, logout, companySettings } = useAppState();
  const [poOptions, setPoOptions] = useState([]);
  const [theme, setTheme] = useState(() => {
    if (typeof window === 'undefined') return 'dark';
    try { return localStorage.getItem('lx_theme') || 'dark'; } catch { return 'dark'; }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = window.document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('lx_theme', next); } catch {}
  };

  useEffect(() => {
    call('listPOOptionsForGRN')
      .then(rows => setPoOptions(Array.isArray(rows) ? rows : []))
      .catch(() => setPoOptions([]));
  }, [call]);

  const grnOnly = useMemo(() => isGrnOnlyUser(user), [user]);
  const canConvert = useMemo(() => {
    if (!user?.email) return false;
    if (isSuperAdmin(user.email)) return true;
    const roles = (user.roles || []).map(r => String(r || '').toLowerCase().trim());
    return roles.some(r => ['admin', 'director', 'finance', 'accountant'].includes(r));
  }, [user]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="h-[54px] px-4 sm:px-6 border-b border-border bg-card flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <BrandIdentity title="Site GRN" subtitle="GOODS RECEIPT PORTAL" size="sm" showDivider={true} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!grnOnly && (
            <a
              href="/"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to PTS
            </a>
          )}
          <span className="hidden md:inline text-xs text-muted-foreground truncate max-w-[180px]">
            {user?.name || user?.email}
          </span>
          <Button type="button" variant="ghost" size="icon" onClick={toggleTheme} title="Toggle theme">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={logout} className="h-8 gap-1.5 text-xs">
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2 pb-2 border-b border-border">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">Goods Receipt Notes</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Snap vendor invoice / challan photos, log received PO quantities, and download GRN slips.
            </p>
          </div>
        </div>

        <GRNListView
          pos={poOptions}
          call={call}
          canConvert={canConvert}
          companyDetails={companySettings}
        />
      </main>
    </div>
  );
}

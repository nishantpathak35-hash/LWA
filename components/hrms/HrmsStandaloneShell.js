'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useAppState } from '../StateProvider';
import BrandIdentity from '../BrandIdentity';
import ErrorBoundary from '../ErrorBoundary';
import { NotificationsPanel } from '../ui/NotificationsPanel';
import { Button, Badge } from '../ui/core';
import { isSuperAdmin } from '../../app/lib/config';
import { hasUserPermission, canViewHrmsSubmodule } from '../../app/lib/permissions';
import {
  LayoutDashboard, Users, HardHat, Clock, Calendar, Briefcase, Award,
  CheckCircle2, FileText, Bell, ClipboardCheck, IndianRupee, Sparkles,
  FileSpreadsheet, Settings, Camera, History, UserCheck, Menu, X, Sun, Moon,
  LogOut, ArrowLeft, Link2, Check, MapPin, ShieldCheck, Receipt, Laptop, LifeBuoy, Network, Target, RefreshCw
} from 'lucide-react';
import { cn } from '../../app/lib/utils';

const HrmsView = dynamic(() => import('../views/HrmsView'), {
  loading: () => (
    <div className="p-6 space-y-4 animate-pulse">
      <div className="h-8 w-56 rounded-lg bg-muted" />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="h-24 rounded-xl bg-muted/70" />
        <div className="h-24 rounded-xl bg-muted/70" />
        <div className="h-24 rounded-xl bg-muted/70" />
        <div className="h-24 rounded-xl bg-muted/70" />
      </div>
      <div className="h-64 rounded-xl bg-muted/50" />
    </div>
  )
});
const MyAttendanceView = dynamic(() => import('../views/MyAttendanceView'), {
  loading: () => (
    <div className="p-6 space-y-4 animate-pulse">
      <div className="h-8 w-48 rounded-lg bg-muted" />
      <div className="h-44 rounded-xl bg-muted/60" />
    </div>
  )
});

const HR_GROUPS = [
  {
    id: 'overview',
    label: 'Overview & Analytics',
    items: [
      { id: 'dashboard', label: 'HR Dashboard', icon: TrendingUpIcon },
      { id: 'analytics', label: 'Reports & Analytics', icon: Sparkles }
    ]
  },
  {
    id: 'people',
    label: 'People & Onboarding',
    items: [
      { id: 'directory', label: 'Employee Directory', icon: Users },
      { id: 'org_chart', label: 'Org Chart', icon: Network },
      { id: 'documents', label: 'Employee Documents', icon: FileText },
      { id: 'onboarding_exit', label: 'Onboarding & Exit', icon: ClipboardCheck },
      { id: 'hr_letters', label: 'HR Letters', icon: FileText },
      { id: 'allocation', label: 'Site Allocation', icon: HardHat }
    ]
  },
  {
    id: 'time',
    label: 'Time & Attendance',
    items: [
      { id: 'attendance', label: 'Attendance Register', icon: Clock },
      { id: 'live_tracking', label: 'Live Site Tracking', icon: MapPin },
      { id: 'shifts', label: 'Shifts & Hours', icon: Briefcase },
      { id: 'holidays', label: 'Holiday Calendar', icon: Award }
    ]
  },
  {
    id: 'leaves',
    label: 'Leave & Approvals',
    items: [
      { id: 'leave', label: 'Leave Management', icon: Calendar },
      { id: 'leave_automation', label: 'Accrual & Workflows', icon: ShieldCheck },
      { id: 'comp_off', label: 'Compensatory Off', icon: Calendar },
      { id: 'approvals', label: 'Approvals Center', icon: CheckCircle2, badgeKey: 'approvals' }
    ]
  },
  {
    id: 'payroll',
    label: 'Compensation & Payroll',
    items: [
      { id: 'salary_payslips', label: 'Salary & Payslips', icon: IndianRupee, payrollOnly: true },
      { id: 'tax_compliance', label: 'Tax, PF ECR & F&F', icon: ShieldCheck, payrollOnly: true },
      { id: 'expenses_loans', label: 'Expenses & Advances', icon: Receipt },
      { id: 'payroll_export', label: 'Payroll Export', icon: FileSpreadsheet, payrollOnly: true }
    ]
  },
  {
    id: 'support',
    label: 'Performance & Operations',
    items: [
      { id: 'pms', label: 'Performance & OKRs', icon: Target },
      { id: 'assets', label: 'Company Assets', icon: Laptop },
      { id: 'helpdesk', label: 'HR Helpdesk', icon: LifeBuoy }
    ]
  },
  {
    id: 'config',
    label: 'Configuration',
    items: [
      { id: 'policies', label: 'Policies & Notices', icon: Bell },
      { id: 'settings', label: 'HRMS Settings', icon: Settings },
      { id: 'users_access', label: 'Users & Access', icon: ShieldCheck }
    ]
  }
];

function TrendingUpIcon(props) {
  return <LayoutDashboard {...props} />;
}

const SELF_ITEMS = [
  { id: 'my_dashboard', label: 'My Dashboard', icon: LayoutDashboard },
  { id: 'punch', label: 'Punch In / Out', icon: Camera },
  { id: 'history', label: 'My Attendance', icon: History },
  { id: 'regularisations', label: 'Regularisations', icon: Clock },
  { id: 'leaves', label: 'Leaves & Balances', icon: Calendar },
  { id: 'comp_off', label: 'My Comp-Off', icon: Calendar },
  { id: 'holidays', label: 'Shift & Holidays', icon: Award },
  { id: 'documents', label: 'My Documents', icon: FileText },
  { id: 'payslips', label: 'My Payslips', icon: IndianRupee },
  { id: 'tax', label: 'Tax & Form-16', icon: ShieldCheck },
  { id: 'expenses_loans', label: 'Expenses & Loans', icon: Receipt },
  { id: 'pms', label: 'Goals & Appraisals', icon: Target },
  { id: 'assets', label: 'My Assets', icon: Laptop },
  { id: 'letters', label: 'My HR Letters', icon: FileText },
  { id: 'helpdesk', label: 'HR Helpdesk', icon: LifeBuoy },
  { id: 'org_chart', label: 'Org Chart', icon: Network },
  { id: 'team_approvals', label: 'Team Approvals', icon: UserCheck, badgeKey: 'teamApprovals' },
  { id: 'announcements', label: 'Notices & Policies', icon: Bell }
];

const SELF_TAB_ALIASES = {
  my_dashboard: 'my_dashboard',
  punch: 'punch',
  history: 'history',
  regularisations: 'regularisations',
  my_leaves: 'leaves',
  my_comp_off: 'comp_off',
  my_holidays: 'holidays',
  my_documents: 'documents',
  payslips: 'payslips',
  tax: 'tax',
  letters: 'letters',
  team_approvals: 'team_approvals',
  my_announcements: 'announcements'
};

const HR_TAB_IDS = new Set(HR_GROUPS.flatMap(g => g.items.map(i => i.id)));

function readStoredTheme() {
  if (typeof window === 'undefined') return 'dark';
  try {
    return localStorage.getItem('lx_theme') || 'dark';
  } catch {
    return 'dark';
  }
}

export default function HrmsStandaloneShell() {
  const { user, logout, callRpc } = useAppState();
  const [theme, setTheme] = useState(readStoredTheme);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pendingCounts, setPendingCounts] = useState({ totalPending: 0 });

  const roles = useMemo(() => (user?.roles || []).map(r => String(r).toLowerCase().trim()), [user]);
  const isSuper = user && isSuperAdmin(user.email);

  const hasHrmsPortalAccess = useMemo(() => {
    if (!user) return false;
    if (isSuper) return true;
    if (roles.some(r => ['admin', 'director', 'operations', 'hr', 'hr_admin', 'finance', 'accountant', 'pm', 'site_supervisor', 'manager'].includes(r))) {
      return true;
    }
    return hasUserPermission(user, 'hrms');
  }, [user, isSuper, roles]);

  const isHR = useMemo(() => {
    if (!user) return false;
    if (isSuper) return true;
    return roles.some(r => ['admin', 'director', 'hr', 'hr_admin', 'operations'].includes(r));
  }, [user, isSuper, roles]);

  const canAccessPayroll = useMemo(() => {
    if (!user) return false;
    if (isSuper) return true;
    if (user.permissions && typeof user.permissions.view_payroll === 'boolean') {
      return user.permissions.view_payroll || Boolean(user.permissions.payroll_manage);
    }
    if (hasUserPermission(user, 'view_payroll') || hasUserPermission(user, 'payroll_manage')) return true;
    if (isHR) return true;
    return roles.some(r => ['finance', 'accountant'].includes(r));
  }, [user, isSuper, isHR, roles]);

  // Mode: 'hr' (HR & Management Suite) vs 'self' (Employee Self-Service)
  const [mode, setMode] = useState(() => (hasHrmsPortalAccess ? 'hr' : 'self'));
  const [hrTab, setHrTab] = useState('dashboard');
  const [selfTab, setSelfTab] = useState('my_dashboard');

  const visibleHrTabs = useMemo(() => {
    if (!user) return [];
    return HR_GROUPS.flatMap(g =>
      g.items.filter(i => canViewHrmsSubmodule(user, i.id) && (!i.payrollOnly || canAccessPayroll))
    );
  }, [user, canAccessPayroll]);

  useEffect(() => {
    if (mode !== 'hr' || !hasHrmsPortalAccess || visibleHrTabs.length === 0) return;
    if (!visibleHrTabs.some(t => t.id === hrTab)) {
      setHrTab(visibleHrTabs[0].id);
    }
  }, [mode, hasHrmsPortalAccess, visibleHrTabs, hrTab]);

  // Parse query parameters for deep-linking (e.g. /hrms?tab=punch, /hrms?tab=approvals, /hrms?mode=self)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const qTab = params.get('tab');
    const qMode = params.get('mode');

    if (qMode === 'self') {
      setMode('self');
    } else if (qMode === 'hr' && hasHrmsPortalAccess) {
      setMode('hr');
    } else if (!hasHrmsPortalAccess) {
      setMode('self');
    } else if (!qTab && hasHrmsPortalAccess) {
      setMode('hr');
    }

    if (qTab) {
      const preferSelf = qMode === 'self' || !hasHrmsPortalAccess;
      if (qTab === 'my_dashboard' || qTab === 'punch' || qTab === 'payslips' || qTab === 'tax' || qTab === 'letters' || qTab === 'team_approvals' || qTab === 'history' || qTab === 'regularisations' || SELF_TAB_ALIASES[qTab]) {
        setMode('self');
        setSelfTab(SELF_TAB_ALIASES[qTab] || qTab);
      } else if (preferSelf && ['leaves', 'comp_off', 'holidays', 'documents', 'announcements', 'expenses_loans', 'pms', 'assets', 'helpdesk', 'org_chart'].includes(qTab)) {
        setMode('self');
        setSelfTab(qTab);
      } else if (HR_TAB_IDS.has(qTab) && hasHrmsPortalAccess) {
        setMode('hr');
        setHrTab(qTab);
      }
    }
  }, [hasHrmsPortalAccess]);

  // Sync theme
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = window.document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const toggleTheme = () => {
    try {
      const next = theme === 'dark' ? 'light' : 'dark';
      setTheme(next);
      localStorage.setItem('lx_theme', next);
    } catch {}
  };

  // Load pending approvals count for sidebar badges (receives pushed updates from active views to avoid duplicate RPCs)
  const loadPendingSummary = useCallback(async () => {
    if (!user || !canViewHrmsSubmodule(user, 'approvals')) return;
    try {
      const res = await callRpc('getPendingApprovalsSummary');
      if (res) setPendingCounts({ totalPending: res.totalPending || 0 });
    } catch {}
  }, [callRpc, user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const onPushCount = (e) => {
      cancelled = true;
      if (typeof e?.detail === 'number') setPendingCounts({ totalPending: e.detail });
    };
    const onRefresh = () => loadPendingSummary();
    window.addEventListener('hrms:pending-count', onPushCount);
    window.addEventListener('hrms:approvals-updated', onRefresh);

    // Fallback fetch if the active sub-tab doesn't push pending counts within 350ms
    const timer = setTimeout(() => {
      if (!cancelled) loadPendingSummary();
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('hrms:pending-count', onPushCount);
      window.removeEventListener('hrms:approvals-updated', onRefresh);
    };
  }, [user, loadPendingSummary]);

  const handleCopyHrmsLink = async () => {
    try {
      const url = `${window.location.origin}/hrms`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSelectHrTab = (tabId) => {
    setMode('hr');
    setHrTab(tabId);
    setMobileMenuOpen(false);
  };

  const handleSelectSelfTab = (tabId) => {
    setMode('self');
    setSelfTab(tabId);
    setMobileMenuOpen(false);
  };

  const activeTitle = useMemo(() => {
    if (mode === 'self') {
      return SELF_ITEMS.find(i => i.id === selfTab)?.label || 'My Employee Space';
    }
    for (const g of HR_GROUPS) {
      const found = g.items.find(i => i.id === hrTab);
      if (found) return found.label;
    }
    return 'HRMS Portal';
  }, [mode, hrTab, selfTab]);

  const SidebarContent = (
    <aside className="flex flex-col h-full w-64 bg-card border-r border-border select-none">
      {/* Brand */}
      <div className="p-4 border-b border-border flex items-center justify-between">
        <BrandIdentity title="LWA HRMS" subtitle="WORKFORCE & PAYROLL" size="sm" showDivider={true} />
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden p-1 text-muted-foreground hover:text-foreground rounded-md"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* User Summary */}
      {user && (
        <div className="px-4 py-3 border-b border-border flex items-center gap-2.5 bg-muted/20">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-500 border border-amber-500/30 font-bold flex items-center justify-center text-xs shrink-0">
            {(user.name || user.email || 'U').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-foreground truncate">{user.name || user.email}</div>
            <div className="text-[10px] text-muted-foreground capitalize truncate">
              {isSuper ? 'Super Admin' : (roles[0] || 'Employee')}
            </div>
          </div>
        </div>
      )}

      {/* Workspace Mode Switcher */}
      {hasHrmsPortalAccess && (
        <div className="px-3 pt-3 pb-1">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/60 border border-border">
            <button
              onClick={() => setMode('hr')}
              className={cn(
                'py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                mode === 'hr' ? 'bg-background text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              HR Suite
            </button>
            <button
              onClick={() => setMode('self')}
              className={cn(
                'py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                mode === 'self' ? 'bg-background text-amber-500 shadow-xs' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              My Space
            </button>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {mode === 'self' || !hasHrmsPortalAccess ? (
          <div className="space-y-1">
            <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
              Employee Self-Service
            </div>
            {SELF_ITEMS.filter(item => item.id !== 'team_approvals' || pendingCounts.totalPending > 0).map(item => {
              const Icon = item.icon;
              const isActive = mode === 'self' && selfTab === item.id;
              const badge = item.badgeKey === 'teamApprovals' ? pendingCounts.totalPending : 0;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectSelfTab(item.id)}
                  className={cn(
                    'w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer',
                    isActive ? 'bg-amber-500/15 text-amber-500 font-semibold border border-amber-500/30' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </span>
                  {badge > 0 && (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-500">{badge}</Badge>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          HR_GROUPS.map(group => {
            const visibleItems = group.items.filter(i => canViewHrmsSubmodule(user, i.id) && (!i.payrollOnly || canAccessPayroll));
            if (!visibleItems.length) return null;
            return (
              <div key={group.id} className="space-y-1">
                <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </div>
                {visibleItems.map(item => {
                  const Icon = item.icon;
                  const isActive = mode === 'hr' && hrTab === item.id;
                  const badge = item.badgeKey === 'approvals' ? pendingCounts.totalPending : 0;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelectHrTab(item.id)}
                      className={cn(
                        'w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer',
                        isActive ? 'bg-primary/10 text-primary font-semibold border border-primary/20' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </span>
                      {badge > 0 && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-500">{badge}</Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </nav>

      {/* Footer Actions */}
      <div className="p-3 border-t border-border space-y-1.5 bg-muted/10">
        <button
          onClick={handleCopyHrmsLink}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
        >
          {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Link2 className="w-3.5 h-3.5" />}
          <span>{copiedLink ? 'HRMS Link Copied!' : 'Copy HRMS Direct Link'}</span>
        </button>

        {hasHrmsPortalAccess && (
          <Link
            href="/"
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to PTS ERP</span>
          </Link>
        )}

        <button
          onClick={logout}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background text-foreground font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:block shrink-0 h-full">
        {SidebarContent}
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 h-full">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 border-b border-border bg-card px-4 md:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground"
              aria-label="Open HRMS menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <Badge variant="outline" className="border-amber-500/40 text-amber-500 bg-amber-500/10 text-[10px] font-bold hidden sm:inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                {mode === 'hr' ? 'HRMS ADMIN' : 'EMPLOYEE PORTAL'}
              </Badge>
              <h2 className="text-sm font-bold text-foreground truncate">{activeTitle}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('hrms:refresh'))}
              title="Refresh active workspace"
              className="p-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {hasHrmsPortalAccess && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMode(mode === 'hr' ? 'self' : 'hr')}
                className="text-[11px] sm:text-xs h-8 px-2 sm:px-3"
              >
                <span className="hidden sm:inline">{mode === 'hr' ? 'Switch to My Space' : 'Switch to HR Suite'}</span>
                <span className="sm:hidden">{mode === 'hr' ? 'My Space' : 'HR Suite'}</span>
              </Button>
            )}
            <NotificationsPanel />
            <button
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="p-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Active Workspace */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <ErrorBoundary label={activeTitle}>
            {mode === 'hr' && hasHrmsPortalAccess ? (
              <HrmsView
                controlledTab={hrTab}
                onTabChange={setHrTab}
                hideTabsBar={true}
              />
            ) : (
              <div className="p-3 sm:p-4 md:p-6">
                <MyAttendanceView
                  controlledTab={selfTab}
                  onTabChange={setSelfTab}
                  hideTabsBar={true}
                />
              </div>
            )}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

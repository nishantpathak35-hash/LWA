'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { isSuperAdmin } from '../app/lib/config';
import { useNotifications } from './hooks/useNotifications';

const StateContext = createContext(null);

function readStoredToken() {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('lx_auth_token') || '';
  } catch {
    return '';
  }
}

function isUnauthenticatedError(msg) {
  if (!msg || typeof msg !== 'string') return false;
  if (msg.includes('AUTH:Unauthorized') || msg.includes('AUTH:Forbidden') || msg.includes('AUTH:Only users') || msg.includes('Unauthorized')) {
    return false;
  }
  return (
    msg.includes('AUTH:Not signed in') ||
    msg.includes('AUTH:Token expired') ||
    msg.includes('AUTH:User not found') ||
    msg.includes('AUTH:User inactive') ||
    msg.includes('AUTH:Invalid or expired token') ||
    msg.includes('AUTH:No token provided') ||
    msg.includes('AUTH:Unauthenticated') ||
    msg.includes('session expired') ||
    msg.includes('invalid session')
  );
}

export function StateProvider({ children, lightweight = false }) {
  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);
  const [activeView, changeActiveView] = useState('dashboard');
  const [viewTarget, setViewTarget] = useState(null);
  const setActiveView = useCallback((view, target = null) => {
    setViewTarget(target);
    changeActiveView(view);
  }, []);
  const [loading, setLoading] = useState(true);
  const [booting, setBooting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const stored = readStoredToken();
    if (stored) {
      setToken(stored);
    } else {
      setLoading(false);
    }
    
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const view = params.get('view');
      if (view) {
        setActiveView(view);
      }
      const targetPo = params.get('po');
      if (targetPo) {
        setTargetPo(targetPo);
      }
    }
  }, []);

  // Cached data state
  const [kpis, setKpis] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [pos, setPos] = useState([]);
  const [projects, setProjects] = useState([]);
  const [payments, setPayments] = useState([]);
  const [tdsSections, setTdsSections] = useState([]);
  const [companySettings, setCompanySettings] = useState(null);
  const [featurePermissions, setFeaturePermissions] = useState({});
  // Role switching: when Super Admin selects a specific role to impersonate
  const [activeRole, setActiveRole] = useState(null);
  // Command-palette deep-link: when set, POsView highlights/scrolls to this PO
  const [targetPo, setTargetPo] = useState(null);
  const [hasMoreVendors, setHasMoreVendors] = useState(true);
  const [activeLocks, setActiveLocks] = useState({});
  const [activePresence, setActivePresence] = useState({});
  const [hasMorePOs, setHasMorePOs] = useState(true);
  const [hasMorePayments, setHasMorePayments] = useState(true);
  const [syncStatus, setSyncStatus] = useState('connected'); // 'connected' | 'syncing' | 'reconnecting'

  const broadcastLocalChange = useCallback((entity) => {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        const channel = new BroadcastChannel('lwa_app_sync');
        channel.postMessage({ entity, timestamp: Date.now() });
        channel.close();
      } catch (e) {}
    }
  }, []);

  const logout = useCallback(async () => {
    const currentToken = token || localStorage.getItem('lx_auth_token');
    try {
      localStorage.removeItem('lx_auth_token');
      localStorage.removeItem('lx_login_time');
      setToken('');
      setUser(null);
      setKpis(null);
      setVendors([]);
      setPos([]);
      setProjects([]);
      setPayments([]);
      setTdsSections([]);
      setCompanySettings(null);
      setFeaturePermissions({});
      setActiveRole(null);
      setTargetPo(null);
      setViewTarget(null);
      setActiveLocks({});
      setActivePresence({});
      setError(null);
      setActiveView('dashboard');
      setLoading(false);
      setBooting(false);
      if (currentToken) {
        // Silent logout
        fetch('/api/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-lwa-token': currentToken },
          body: JSON.stringify({ method: 'logoutUser', args: [currentToken] })
        }).catch(() => {});
      }
    } catch (e) {
      console.error(e);
    }
  }, [token]);

  // Deep circular structure and DOM/React SyntheticEvent replacer for JSON.stringify
  const getCircularReplacer = () => {
    const seen = new WeakSet();
    return (key, value) => {
      if (typeof value === 'object' && value !== null) {
        if (
          value.nativeEvent ||
          value._reactName ||
          typeof value.preventDefault === 'function' ||
          (typeof Element !== 'undefined' && value instanceof Element) ||
          (typeof Window !== 'undefined' && value instanceof Window)
        ) {
          return undefined;
        }
        if (seen.has(value)) {
          return undefined;
        }
        seen.add(value);
      }
      return value;
    };
  };

  // Sanitize arguments to prevent circular React/DOM SyntheticEvents from crashing JSON.stringify
  const sanitizeRpcArgs = (args) => {
    return args.map(arg => {
      if (arg && typeof arg === 'object') {
        if (
          arg.nativeEvent ||
          arg._reactName ||
          typeof arg.preventDefault === 'function' ||
          (typeof Element !== 'undefined' && arg instanceof Element) ||
          (typeof Window !== 'undefined' && arg instanceof Window)
        ) {
          return undefined;
        }
      }
      return arg;
    });
  };

  // Direct un-gated server call (no x-lwa-token header required, e.g., loginUser, getMySession)
  const callDirect = useCallback(async (method, ...args) => {
    try {
      const response = await fetch('/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, args: sanitizeRpcArgs(args) }, getCircularReplacer())
      });
      const data = await response.json();
      if (!response.ok || (data && data.error)) {
        throw new Error((data && data.error) || 'API Error');
      }
      return data;
    } catch (e) {
      const msg = e.message || String(e);
      if (isUnauthenticatedError(msg)) {
        logout();
      }
      throw e;
    }
  }, [logout]);

  // Standard API call with token
  const call = useCallback(async (method, ...args) => {
    const currentToken = token || localStorage.getItem('lx_auth_token');
    if (!currentToken) {
      logout();
      throw new Error('AUTH:Not signed in.');
    }
    try {
      const response = await fetch('/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-lwa-token': currentToken
        },
        body: JSON.stringify({ method, args: sanitizeRpcArgs(args) }, getCircularReplacer())
      });
      const data = await response.json();
      if (!response.ok || (data && data.error)) {
        throw new Error((data && data.error) || 'API Error');
      }

      // Auto-broadcast mutative changes across open browser tabs
      const lower = String(method || '').toLowerCase();
      if (lower.includes('create') || lower.includes('update') || lower.includes('approve') ||
          lower.includes('reject') || lower.includes('delete') || lower.includes('issue') ||
          lower.includes('remit') || lower.includes('save')) {
        let entity = 'general';
        if (lower.includes('po')) entity = 'po';
        else if (lower.includes('payment')) entity = 'payment';
        else if (lower.includes('vendor')) entity = 'vendor';
        broadcastLocalChange(entity);
      }

      return data;
    } catch (e) {
      const msg = e.message || String(e);
      if (isUnauthenticatedError(msg)) {
        logout();
      }
      throw e;
    }
  }, [token, logout, broadcastLocalChange]);

  const notificationState = useNotifications({ call, user, enabled: !!token });

  const refreshActiveLocks = useCallback(async () => {
    if (!token) return;
    try {
      const locks = await call('getActiveLocks');
      if (locks) {
        setActiveLocks(locks);
      }
    } catch (e) {
      console.error('Active locks refresh failed:', e);
    }
  }, [token, call]);

  const refreshActivePresence = useCallback(async () => {
    if (!token) return;
    try {
      const presence = await call('getActivePresence');
      if (presence) {
        setActivePresence(presence);
      }
    } catch (e) {
      console.error('Active presence refresh failed:', e);
    }
  }, [token, call]);

  // Load all app data (boot bundle, or lightweight session/projects in HRMS standalone mode)
  const refreshData = useCallback(async () => {
    if (!token || lightweight) return;
    try {
      const bundle = await call('getBootBundle');
      if (bundle) {
        if (bundle.user || bundle.session) {
          const u = bundle.user || bundle.session;
          if (u && isSuperAdmin(u.email)) {
            if (!u.roles) u.roles = [];
            if (!u.roles.includes('admin')) u.roles = [...u.roles, 'admin'];
          }
          setUser(u);
        }
        if (bundle.kpis) setKpis(bundle.kpis);
        if (bundle.master) {
          const loadedVendors = bundle.master.vendors || [];
          const loadedPOs = bundle.master.pos || [];
          setVendors(loadedVendors);
          setPos(loadedPOs);
          setProjects(bundle.master.projects || []);
          setTdsSections(bundle.master.tdsSections || []);
          setHasMoreVendors(bundle.master.hasMoreVendors ?? (loadedVendors.length >= 100));
          setHasMorePOs(bundle.master.hasMorePOs ?? (loadedPOs.length >= 100));
        }
        const loadedPayments = bundle.payments || [];
        setPayments(loadedPayments);
        setHasMorePayments(bundle.hasMorePayments ?? (loadedPayments.length >= 100));
        if (bundle.featurePermissions && typeof bundle.featurePermissions === 'object') {
          setFeaturePermissions(bundle.featurePermissions);
        }
        // Also refresh locks and presence
        await Promise.all([refreshActiveLocks(), refreshActivePresence()]);
      }
    } catch (e) {
      console.error('Data refresh failed:', e);
    }
  }, [token, lightweight, call, refreshActiveLocks, refreshActivePresence]);

  const refreshVendors = useCallback(async () => {
    if (!token) return;
    try {
      const res = await call('getVendorsOnly', { limit: 0, offset: 0 });
      if (res && res.vendors) {
        setVendors(res.vendors);
        setHasMoreVendors(res.hasMore ?? false);
      }
    } catch (e) {
      console.error('Vendors refresh failed:', e);
    }
  }, [token, call]);

  const refreshPOs = useCallback(async () => {
    if (!token) return;
    try {
      const res = await call('getPOsOnly', { limit: 0, offset: 0 });
      if (res && res.pos) {
        setPos(res.pos);
        setHasMorePOs(res.hasMore ?? false);
      }
    } catch (e) {
      console.error('POs refresh failed:', e);
    }
  }, [token, call]);

  const refreshPayments = useCallback(async () => {
    if (!token) return;
    try {
      const res = await call('getPaymentsOnly', { limit: 0, offset: 0 });
      if (res && res.payments) {
        setPayments(res.payments);
        setHasMorePayments(res.hasMore ?? false);
      }
    } catch (e) {
      console.error('Payments refresh failed:', e);
    }
  }, [token, call]);

  const refreshKPIs = useCallback(async () => {
    if (!token) return;
    try {
      const res = await call('getDashboardKPIs');
      if (res) {
        setKpis(res);
      }
    } catch (e) {
      console.error('KPIs refresh failed:', e);
    }
  }, [token, call]);

  const loadMoreVendors = useCallback(async () => {
    try {
      const currentOffset = vendors.length;
      const res = await call('getVendorsOnly', { limit: 100, offset: currentOffset });
      if (res && res.vendors) {
        setHasMoreVendors(res.vendors.length >= 100);
        setVendors(prev => {
          const existingCodes = new Set(prev.map(v => v.code));
          const newVendors = res.vendors.filter(v => !existingCodes.has(v.code));
          return [...prev, ...newVendors];
        });
      }
    } catch (e) {
      console.error('Load more vendors failed:', e);
    }
  }, [call, vendors]);

  const loadMorePOs = useCallback(async () => {
    try {
      const currentOffset = pos.length;
      const res = await call('getPOsOnly', { limit: 100, offset: currentOffset });
      if (res && res.pos) {
        setHasMorePOs(res.hasMore ?? false);
        setPos(prev => {
          const existingNos = new Set(prev.map(p => p.po_no));
          const newPOs = res.pos.filter(p => !existingNos.has(p.po_no));
          return [...prev, ...newPOs];
        });
      }
    } catch (e) {
      console.error('Load more POs failed:', e);
    }
  }, [call, pos]);

  const loadMorePayments = useCallback(async () => {
    try {
      const currentOffset = payments.length;
      const res = await call('getPaymentsOnly', { limit: 100, offset: currentOffset });
      if (res && res.payments) {
        setHasMorePayments(res.payments.length >= 100);
        setPayments(prev => {
          const existingIds = new Set(prev.map(p => p.id));
          const newPayments = res.payments.filter(p => !existingIds.has(p.id));
          return [...prev, ...newPayments];
        });
      }
    } catch (e) {
      console.error('Load more payments failed:', e);
    }
  }, [call, payments]);

  // Validate session when token changes
  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;
    async function validate() {
      setBooting(true);
      try {
        if (lightweight) {
          const boot = await call('getBootData');
          if (!active) return;
          if (boot?.user) {
            const u = boot.user;
            if (isSuperAdmin(u.email)) {
              if (!u.roles) u.roles = [];
              if (!u.roles.includes('admin')) u.roles = [...u.roles, 'admin'];
            }
            setUser(u);
            setError(null);
            if (Array.isArray(boot.projects)) setProjects(boot.projects);
            if (boot.companySettings) setCompanySettings(boot.companySettings);
          } else {
            logout();
          }
          return;
        }
        const bundle = await call('getBootBundle');
        if (!active) return;
        if (bundle?.user || bundle?.session) {
          const u = bundle.user || bundle.session;
          if (u && isSuperAdmin(u.email)) {
            if (!u.roles) u.roles = [];
            if (!u.roles.includes('admin')) u.roles = [...u.roles, 'admin'];
          }
          setUser(u);
          setError(null);
          if (bundle.kpis) setKpis(bundle.kpis);
          if (bundle.master) {
            const loadedVendors = bundle.master.vendors || [];
            const loadedPOs = bundle.master.pos || [];
            setVendors(loadedVendors);
            setPos(loadedPOs);
            setProjects(bundle.master.projects || []);
            setTdsSections(bundle.master.tdsSections || []);
            setHasMoreVendors(bundle.master.hasMoreVendors ?? (loadedVendors.length >= 100));
            setHasMorePOs(bundle.master.hasMorePOs ?? (loadedPOs.length >= 100));
          }
          const loadedPayments = bundle.payments || [];
          setPayments(loadedPayments);
          setHasMorePayments(bundle.hasMorePayments ?? (loadedPayments.length >= 100));
          if (bundle.featurePermissions && typeof bundle.featurePermissions === 'object') {
            setFeaturePermissions(bundle.featurePermissions);
          }
          // Also refresh locks and presence on boot
          const [locks, presence] = await Promise.all([
            call('getActiveLocks'),
            call('getActivePresence')
          ]);
          if (locks && active) {
            setActiveLocks(locks);
          }
          if (presence && active) {
            setActivePresence(presence);
          }
        } else {
          logout();
        }
      } catch (e) {
        if (active) {
          // Only logout on actual auth failures — not on network/DB errors
          const msg = e.message || String(e);
          const isAuthError = isUnauthenticatedError(msg);
          if (isAuthError) {
            logout();
          } else {
            // Non-auth error (network blip, DB error, etc.) — don't kick the user out
            console.error('Boot bundle failed (non-auth):', e);
            setError(msg || 'Could not connect to workspace. Please retry.');
            setLoading(false);
            setBooting(false);
          }
        }
      } finally {
        setLoading(false);
        setBooting(false);
      }
    }

    validate();
    return () => { active = false; };
  }, [token, lightweight, call, logout]);

  const login = useCallback(async (email, password) => {
    setError(null);
    try {
      const res = await callDirect('loginUser', email, password);
      if (res && res.token) {
        localStorage.setItem('lx_auth_token', res.token);
        // Store login timestamp so session-expiry warning can compute time remaining
        localStorage.setItem('lx_login_time', Date.now().toString());
        setError(null);
        setLoading(true);
        setToken(res.token);
        return true;
      }
      setError('Login failed. Please try again.');
      return false;
    } catch (e) {
      setError(e.message || 'Login failed');
      throw e;
    }
  }, [callDirect]);

  // Track user activity to prevent background idle tabs from draining Vercel Serverless CPU
  const lastActiveTimestampRef = useRef(Date.now());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleUserActivity = () => {
      const now = Date.now();
      const wasIdle = now - lastActiveTimestampRef.current > 600000;
      lastActiveTimestampRef.current = now;

      // If user returned after being idle, do one quick refresh
      if (wasIdle && user) {
        refreshData();
      }
    };

    window.addEventListener('mousemove', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });
    window.addEventListener('click', handleUserActivity, { passive: true });
    window.addEventListener('scroll', handleUserActivity, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
      window.removeEventListener('click', handleUserActivity);
      window.removeEventListener('scroll', handleUserActivity);
    };
  }, [user, lightweight, refreshData]);

  // Optimized periodic sync (throttled to 10 mins when tab is active and visible; disabled in lightweight HRMS mode)
  useEffect(() => {
    if (!user || lightweight) return;
    
    const interval = window.setInterval(() => {
      const isIdle = Date.now() - lastActiveTimestampRef.current > 120000;
      if (document.visibilityState === 'visible' && !isIdle) {
        refreshData();
      }
    }, 600000); // 10 minutes

    return () => {
      window.clearInterval(interval);
    };
  }, [user, lightweight, refreshData]);

  // Refresh each affected dataset once per batch; payment changes also update PO balances.
  const refreshEntities = useCallback(async (entities) => {
    const jobs = new Set();
    for (const entity of entities) {
      if (entity === 'vendor') jobs.add(refreshVendors);
      else if (entity === 'po' || entity === 'payment') {
        jobs.add(refreshPOs); jobs.add(refreshPayments); jobs.add(refreshKPIs);
      } else if (String(entity).endsWith('_lock')) jobs.add(refreshActiveLocks);
      else if (String(entity).endsWith('_presence')) jobs.add(refreshActivePresence);
      else { await refreshData(); return; }
    }
    await Promise.all(Array.from(jobs, refresh => refresh()));
  }, [refreshVendors, refreshPOs, refreshPayments, refreshKPIs, refreshActiveLocks, refreshActivePresence, refreshData]);

  // BroadcastChannel multi-tab sync listener for instant same-browser updates (0 server calls)
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    const channel = new BroadcastChannel('lwa_app_sync');
    channel.onmessage = async (event) => {
      const { entity } = event.data || {};
      setSyncStatus('syncing');
      try { await refreshEntities([entity]); }
      finally { setSyncStatus('connected'); }
    };
    return () => { channel.close(); };
  }, [refreshEntities]);

  // Lightweight REST polling for background events (Vercel serverless CPU optimized)
  useEffect(() => {
    if (!user || !token || lightweight) return;

    let intervalId = null;
    let active = true;
    let lastEventId = 0;

    async function checkForEvents() {
      const isIdle = Date.now() - lastActiveTimestampRef.current > 120000;
      if (!active || document.visibilityState !== 'visible' || isIdle) return;

      const currentToken = token || localStorage.getItem('lx_auth_token');
      if (!currentToken) return;

      try {
        const res = await window.fetch(`/api/events?since=${lastEventId}`, { headers: { 'x-lwa-token': currentToken } });
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data || !Array.isArray(data.events) || data.events.length === 0) return;

        setSyncStatus('syncing');
        const entities = new Set(data.events.map(evt => evt.entity || 'general'));
        await refreshEntities(entities);
        for (const evt of data.events) lastEventId = Math.max(lastEventId, Number(evt.id) || 0);
      } catch (e) {
        // Silent catch for background poll
      } finally {
        if (active) setSyncStatus('connected');
      }
    }

    // Initial check on mount
    checkForEvents();

    // Poll every 10 minutes ONLY if tab is visible and user is actively interacting (free-tier compliant)
    intervalId = setInterval(checkForEvents, 600000);

    return () => {
      active = false;
      if (intervalId) clearInterval(intervalId);
    };
  }, [user, token, lightweight, refreshEntities]);

  const hasPermission = useCallback((feature) => {
    if (!user) return false;

    // When Super Admin is impersonating a specific role, use ONLY that role's permissions
    if (isSuperAdmin(user.email) && activeRole) {
      // Canonical role-alias mapping: DB value → featurePermissions key
      const ROLE_MAP = {
        'procurement': 'proc',
        'maker':       'proc',
        'proc':        'proc',
        'finance':     'finance',
        'accountant':  'accountant',
        'director':    'director',
      };
      const roleKey = ROLE_MAP[activeRole] ?? activeRole;
      // Director always has full access even when impersonated
      if (activeRole === 'director') return true;
      if (featurePermissions[roleKey] && featurePermissions[roleKey].includes(feature)) {
        return true;
      }
      return false;
    }

    // Super Admin with no impersonation — full access
    if (isSuperAdmin(user.email)) return true;
    const userPerms = user.permissions && typeof user.permissions === 'object' ? user.permissions : null;
    if (userPerms?.pts_tabs && typeof userPerms.pts_tabs[feature] === 'boolean') {
      return userPerms.pts_tabs[feature];
    }
    if (userPerms && typeof userPerms[feature] === 'boolean') {
      return userPerms[feature];
    }
    const roles = user.roles || [];
    // Admin and Director always have full access
    if (roles.includes('admin') || roles.includes('director')) return true;
    // Canonical role-alias mapping: DB value → featurePermissions key
    const ROLE_MAP = {
      'procurement': 'proc',
      'maker':       'proc',
      'proc':        'proc',
      'finance':     'finance',
      'accountant':  'accountant',
    };
    // Check each role the user has against the permissions matrix
    for (const role of roles) {
      const roleKey = ROLE_MAP[role] ?? role;
      if (featurePermissions[roleKey] && featurePermissions[roleKey].includes(feature)) {
        return true;
      }
    }
    return false;
  }, [user, featurePermissions, activeRole]);

  const value = {
    token,
    user,
    activeView,
    viewTarget,
    setActiveView,
    loading,
    booting,
    error,
    setError,
    kpis,
    vendors,
    pos,
    setPos,
    projects,
    setProjects,
    payments,
    setPayments,
    tdsSections,
    setTdsSections,
    companySettings,
    featurePermissions,
    setFeaturePermissions,
    hasPermission,
    activeRole,
    setActiveRole,
    login,
    logout,
    call,
    callRpc: call,
    callDirect,
    refreshData,
    refreshVendors,
    refreshPOs,
    refreshPayments,
    refreshKPIs,
    loadMoreVendors,
    loadMorePOs,
    loadMorePayments,
    hasMoreVendors,
    hasMorePOs,
    hasMorePayments,
    targetPo,
    setTargetPo,
    activeLocks,
    refreshActiveLocks,
    activePresence,
    refreshActivePresence,
    notificationState,
    syncStatus,
  };

  return <StateContext.Provider value={value}>{children}</StateContext.Provider>;
}

export function useAppState() {
  const context = useContext(StateContext);
  if (!context) {
    throw new Error('useAppState must be used within a StateProvider');
  }
  return context;
}

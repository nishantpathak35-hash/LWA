'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAppState } from '../../StateProvider';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { ShieldCheck, Search, RefreshCw, Lock, UserCog, RotateCcw, CheckCircle2, UserPlus, KeyRound, Ban, Send, AlertTriangle } from 'lucide-react';
import { isSuperAdmin } from '../../../app/lib/config';
import {
  APPROVAL_PERMISSIONS,
  FINANCE_FEATURE_PERMISSIONS,
  HRMS_SUBMODULE_KEYS,
  parseUserPermissions,
  hasUserPermission
} from '../../../app/lib/permissions';
import { cn } from '../../../app/lib/utils';

const HRMS_RELEVANT_ROLES = [
  { key: 'hr', label: 'HR' },
  { key: 'hr_admin', label: 'HR Admin' },
  { key: 'operations', label: 'Operations' },
  { key: 'pm', label: 'Project Manager' },
  { key: 'site_supervisor', label: 'Site Supervisor' },
  { key: 'finance', label: 'Finance' },
  { key: 'accountant', label: 'Accountant' },
  { key: 'employee', label: 'Employee' },
  { key: 'director', label: 'Director' },
  { key: 'admin', label: 'Admin' }
];

const HRMS_APPROVAL_KEYS = new Set([
  'leave_approve',
  'attendance_approve',
  'expense_approve',
  'expense_mark_paid',
  'loan_approve',
  'payroll_manage',
  'fnf_approve',
  'pms_approve'
]);

const HRMS_FEATURE_KEYS = new Set([
  'view_payroll',
  'view_tax_compliance',
  'manage_assets'
]);

export default function HrmsUsersAccessSection({ showToast }) {
  const { user, activeRole, call } = useAppState();
  const isSuper = user && !activeRole && isSuperAdmin(user.email);

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  const [editingUser, setEditingUser] = useState(null);
  const [accessTab, setAccessTab] = useState('roles');
  const [editRoles, setEditRoles] = useState([]);
  const [editPerms, setEditPerms] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  // Invite User modal state
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    roles: ['hr'],
    department: 'Human Resources & Admin',
    designation: '',
    employeeId: '',
    mobileNumber: '',
    password: ''
  });
  const [inviting, setInviting] = useState(false);

  // Reset Password modal state
  const [resetPwdUser, setResetPwdUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!isSuper) return;
    setLoading(true);
    try {
      const res = await call('listUsersAdmin');
      if (Array.isArray(res)) setUsers(res);
    } catch (err) {
      console.error('Failed to load users for HRMS access:', err);
    } finally {
      setLoading(false);
    }
  }, [call, isSuper]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter(u => {
      const roles = (u.roles || []).map(r => String(r).toLowerCase().trim());
      if (roleFilter !== 'all' && !roles.includes(roleFilter)) return false;
      if (!q) return true;
      return (
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.employee_id || '').toLowerCase().includes(q) ||
        (u.department || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  if (!isSuper) {
    return (
      <div className="flex flex-col items-center justify-center h-80 text-center gap-3 p-6">
        <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center">
          <Lock className="w-6 h-6 text-red-500" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">Super Admin Only</h2>
          <p className="text-xs text-muted-foreground mt-1">
            HRMS Users &amp; Access management is restricted to the Super Admin.
          </p>
        </div>
      </div>
    );
  }

  const openManageModal = (u) => {
    setEditingUser(u);
    setAccessTab('roles');
    setEditRoles(Array.isArray(u.roles) ? [...u.roles] : []);
    setEditPerms(parseUserPermissions(u.permissions));
  };

  const toggleRole = (roleKey) => {
    setEditRoles(prev => {
      const norm = prev.map(r => String(r).toLowerCase().trim());
      if (norm.includes(roleKey)) {
        const next = prev.filter(r => String(r).toLowerCase().trim() !== roleKey);
        return next.length ? next : ['employee'];
      }
      return [...prev, roleKey];
    });
  };

  const setTriStatePerm = (key, mode) => {
    setEditPerms(prev => {
      const next = { ...parseUserPermissions(prev) };
      if (mode === 'default') delete next[key];
      else next[key] = mode === 'allow';
      return next;
    });
  };

  const setHrmsPortalAccess = (mode) => {
    setEditPerms(prev => {
      const next = { ...parseUserPermissions(prev) };
      const ptsTabs = { ...(next.pts_tabs || {}) };
      if (mode === 'default') delete ptsTabs.hrms;
      else ptsTabs.hrms = mode === 'allow';
      next.pts_tabs = ptsTabs;
      return next;
    });
  };

  const setHrmsTabAccess = (tabKey, mode) => {
    setEditPerms(prev => {
      const next = { ...parseUserPermissions(prev) };
      const tabs = { ...(next.hrms_tabs || {}) };
      if (mode === 'default') delete tabs[tabKey];
      else tabs[tabKey] = mode === 'allow';
      next.hrms_tabs = tabs;
      if (mode === 'allow' && ['salary_payslips', 'tax_compliance', 'payroll_export'].includes(tabKey)) {
        next.view_payroll = true;
        if (tabKey === 'tax_compliance') next.view_tax_compliance = true;
      }
      return next;
    });
  };

  const handleGrantAllHrmsTabs = () => {
    setEditPerms(prev => {
      const next = { ...parseUserPermissions(prev) };
      const ptsTabs = { ...(next.pts_tabs || {}), hrms: true };
      const hrmsTabs = {};
      HRMS_SUBMODULE_KEYS.forEach(t => { hrmsTabs[t.key] = true; });
      return {
        ...next,
        pts_tabs: ptsTabs,
        hrms_tabs: hrmsTabs,
        view_payroll: true,
        view_tax_compliance: true
      };
    });
  };

  const handleResetHrmsOverrides = () => {
    setEditPerms(prev => {
      const next = { ...parseUserPermissions(prev) };
      delete next.hrms_tabs;
      if (next.pts_tabs) {
        const ptsTabs = { ...next.pts_tabs };
        delete ptsTabs.hrms;
        next.pts_tabs = ptsTabs;
      }
      HRMS_APPROVAL_KEYS.forEach(k => delete next[k]);
      HRMS_FEATURE_KEYS.forEach(k => delete next[k]);
      return next;
    });
  };

  const handleSaveAccess = async () => {
    if (!editingUser) return;
    setSaving(true);
    try {
      const origRoles = JSON.stringify([...(editingUser.roles || [])].sort());
      const nextRoles = JSON.stringify([...editRoles].sort());
      if (origRoles !== nextRoles) {
        await call('setUserRolesAdmin', editingUser.email, editRoles);
      }
      await call('setUserPermissionsAdmin', editingUser.email, editPerms);
      if (showToast) showToast(`Updated HRMS access for ${editingUser.name || editingUser.email}.`);
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      if (showToast) showToast(`Failed to update access: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleInviteUser = async (e) => {
    e.preventDefault();
    const cleanEmail = inviteForm.email.trim().toLowerCase();
    if (!cleanEmail || !inviteForm.name.trim()) {
      if (showToast) showToast('Name and Email are required.', 'error');
      return;
    }
    if (inviteForm.password && inviteForm.password.length < 8) {
      if (showToast) showToast('Optional initial password must be at least 8 characters.', 'error');
      return;
    }
    setInviting(true);
    try {
      const res = await call('inviteUserAdmin', {
        email: cleanEmail,
        name: inviteForm.name.trim(),
        roles: inviteForm.roles.length ? inviteForm.roles : ['employee'],
        department: inviteForm.department.trim() || null,
        designation: inviteForm.designation.trim() || null,
        employeeId: inviteForm.employeeId.trim() || null,
        mobileNumber: inviteForm.mobileNumber.trim() || null,
        password: inviteForm.password || undefined
      });
      if (showToast) {
        showToast(res?.emailSent ? `Invitation sent to ${cleanEmail}.` : `User created for ${cleanEmail} (email: ${res?.emailError || 'skipped'}).`);
      }
      setInviteModalOpen(false);
      setInviteForm({
        name: '',
        email: '',
        roles: ['hr'],
        department: 'Human Resources & Admin',
        designation: '',
        employeeId: '',
        mobileNumber: '',
        password: ''
      });
      await loadUsers();
    } catch (err) {
      if (showToast) showToast(`Failed to invite user: ${err.message}`, 'error');
    } finally {
      setInviting(false);
    }
  };

  const handleToggleUserActive = (u) => {
    const nextActive = !u.active;
    const actionLabel = nextActive ? 'Activate' : 'Deactivate';
    setConfirmState({
      title: `${actionLabel} User`,
      message: `${actionLabel} portal access for ${u.name || u.email}?`,
      confirmLabel: actionLabel,
      destructive: !nextActive,
      onConfirm: async () => {
        try {
          await call('setUserActiveAdmin', u.email, nextActive);
          if (showToast) showToast(`User ${u.email} ${nextActive ? 'activated' : 'deactivated'}.`);
          await loadUsers();
        } catch (err) {
          if (showToast) showToast(`Failed to ${actionLabel.toLowerCase()} user: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleResendInvite = async (u) => {
    try {
      const res = await call('sendInvite', {
        email: u.email,
        name: u.name || '',
        roles: u.roles || ['employee'],
        department: u.department || null,
        designation: u.designation || null,
        employeeId: u.employee_id || null,
        mobileNumber: u.mobile_number || null
      });
      if (showToast) {
        showToast(res?.emailSent ? `Invite re-sent to ${u.email}.` : `Invite updated, but email failed: ${res?.emailError || 'unknown'}`, res?.emailSent ? 'success' : 'error');
      }
      await loadUsers();
    } catch (err) {
      if (showToast) showToast(`Failed to resend invite: ${err.message}`, 'error');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetPwdUser) return;
    if (!newPassword || newPassword.length < 8) {
      if (showToast) showToast('Password must be at least 8 characters.', 'error');
      return;
    }
    setResettingPwd(true);
    try {
      await call('resetUserPasswordAdmin', resetPwdUser.email, newPassword);
      if (showToast) showToast(`Password reset for ${resetPwdUser.email}.`);
      setResetPwdUser(null);
      setNewPassword('');
      await loadUsers();
    } catch (err) {
      if (showToast) showToast(`Failed to reset password: ${err.message}`, 'error');
    } finally {
      setResettingPwd(false);
    }
  };

  const hrmsApprovals = APPROVAL_PERMISSIONS.filter(p => HRMS_APPROVAL_KEYS.has(p.key));
  const hrmsFeatures = FINANCE_FEATURE_PERMISSIONS.filter(p => HRMS_FEATURE_KEYS.has(p.key));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" />
              HRMS Users &amp; Access Control (Super Admin)
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Manage which users can access the HR Suite, approve leaves/expenses/payroll, and view specific HRMS tabs.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={loadUsers} disabled={loading} className="gap-1.5 text-xs">
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setInviteModalOpen(true)} className="gap-1.5 text-xs">
              <UserPlus className="w-3.5 h-3.5" />
              Invite User
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user by name, email, employee ID, department..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            <Select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-8 w-44 text-xs"
            >
              <option value="all">All Roles</option>
              {HRMS_RELEVANT_ROLES.map(r => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </Select>
          </div>

          <div className="border border-border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">User</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Roles</TableHead>
                  <TableHead className="text-xs">HR Suite Access</TableHead>
                  <TableHead className="text-xs">Payroll / Approvals</TableHead>
                  <TableHead className="text-xs text-right">Manage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                      {loading ? 'Loading users...' : 'No matching users found.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredUsers.map(u => {
                    const hasHrms = hasUserPermission(u, 'hrms');
                    const hasPayroll = hasUserPermission(u, 'view_payroll') || hasUserPermission(u, 'payroll_manage');
                    const customTabCount = Object.keys(parseUserPermissions(u.permissions).hrms_tabs || {}).length;
                    const isSelf = String(u.email || '').toLowerCase() === String(user?.email || '').toLowerCase();
                    return (
                      <TableRow key={u.email}>
                        <TableCell>
                          <div className="text-xs font-semibold text-foreground">{u.name || u.email}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {u.email}
                            {u.employee_id ? ` · ${u.employee_id}` : ''}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[10px]',
                              !u.active
                                ? 'text-rose-500 border-rose-500/30'
                                : u.hasPassword
                                  ? 'text-emerald-500 border-emerald-500/30'
                                  : 'text-amber-500 border-amber-500/30'
                            )}
                          >
                            {!u.active ? 'Disabled' : u.hasPassword ? 'Active' : 'Invited'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {(u.roles || []).map(r => (
                              <Badge key={r} variant="outline" className="text-[10px] capitalize">
                                {r}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[10px]',
                              hasHrms ? 'text-emerald-500 border-emerald-500/30' : 'text-muted-foreground border-border'
                            )}
                          >
                            {hasHrms ? 'HR Suite Enabled' : 'Self-Service Only'}
                          </Badge>
                          {customTabCount > 0 && (
                            <span className="ml-1.5 text-[10px] text-primary font-medium">
                              ({customTabCount} tab override{customTabCount > 1 ? 's' : ''})
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-[11px] text-muted-foreground">
                            {hasPayroll ? 'Payroll Visible' : 'Standard'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openManageModal(u)}
                              className="h-7 px-2 text-[11px] gap-1"
                            >
                              <UserCog className="w-3.5 h-3.5" />
                              Access
                            </Button>
                            {!u.hasPassword && u.active && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleResendInvite(u)}
                                title="Resend Portal Invite"
                                className="h-7 px-2 text-[11px]"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => { setResetPwdUser(u); setNewPassword(''); }}
                              title="Reset Password"
                              className="h-7 px-2 text-[11px]"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </Button>
                            {!isSelf && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleToggleUserActive(u)}
                                title={u.active ? 'Deactivate User' : 'Activate User'}
                                className={cn('h-7 px-2 text-[11px]', u.active ? 'text-rose-500 hover:text-rose-500' : 'text-emerald-500 hover:text-emerald-500')}
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {editingUser && (
        <Dialog open={!!editingUser} onClose={() => setEditingUser(null)}>
          <div className="max-w-3xl w-full bg-card border border-border rounded-xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            {/* Sticky Modal Header & Tabs */}
            <div className="px-6 pt-5 pb-3 border-b border-border bg-card shrink-0 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Manage HRMS Access: {editingUser.name || editingUser.email}
                  </h2>
                  <p className="text-xs text-muted-foreground">{editingUser.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={handleGrantAllHrmsTabs} className="h-7 text-[11px] gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    Grant All HR Tabs
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={handleResetHrmsOverrides} className="h-7 text-[11px] gap-1">
                    <RotateCcw className="w-3 h-3" />
                    Reset Overrides
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                {[
                  { id: 'roles', label: '1. Roles & Portal' },
                  { id: 'approvals', label: '2. Approvals & Payroll' },
                  { id: 'tabs', label: '3. Suite Tabs' }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAccessTab(t.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer',
                      accessTab === t.id
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {accessTab === 'roles' && (
                <>
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary">Assigned Roles</div>
                    <div className="flex flex-wrap gap-1.5">
                      {HRMS_RELEVANT_ROLES.map(r => {
                        const active = editRoles.map(x => String(x).toLowerCase().trim()).includes(r.key);
                        return (
                          <button
                            key={r.key}
                            type="button"
                            onClick={() => toggleRole(r.key)}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer',
                              active
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background text-muted-foreground border-border hover:text-foreground'
                            )}
                          >
                            {r.label}
                          </button>
                        );
                      })}
                    </div>
                    {editPerms?.pts_tabs?.hrms === true && !editRoles.some(r => ['admin', 'director', 'hr', 'hr_admin', 'operations'].includes(String(r).toLowerCase().trim())) && (
                      <p className="text-[11px] text-amber-500">
                        Tip: Assign &quot;HR&quot; or &quot;HR Admin&quot; role above if this user also needs Add/Edit Employee or HR write access.
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-lg border border-border bg-muted/20 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-foreground">HRMS Suite Portal Access</div>
                      <div className="text-[11px] text-muted-foreground">Controls whether this user can open the HR Management Suite.</div>
                    </div>
                    <Select
                      value={editPerms?.pts_tabs?.hrms === true ? 'allow' : editPerms?.pts_tabs?.hrms === false ? 'deny' : 'default'}
                      onChange={(e) => setHrmsPortalAccess(e.target.value)}
                      className="h-7 w-36 text-xs font-medium shrink-0"
                    >
                      <option value="default">Role Default</option>
                      <option value="allow">Allow</option>
                      <option value="deny">Deny</option>
                    </Select>
                  </div>
                </>
              )}

              {accessTab === 'approvals' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[...hrmsApprovals, ...hrmsFeatures].map(p => {
                    const val = editPerms?.[p.key];
                    const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                    return (
                      <div key={p.key} className="p-2.5 rounded-lg border border-border bg-background flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground truncate">{p.label}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{p.desc}</div>
                        </div>
                        <Select
                          value={stateVal}
                          onChange={(e) => setTriStatePerm(p.key, e.target.value)}
                          className="h-7 w-32 text-[11px] font-medium shrink-0"
                        >
                          <option value="default">Role Default</option>
                          <option value="allow">Allow</option>
                          <option value="deny">Deny</option>
                        </Select>
                      </div>
                    );
                  })}
                </div>
              )}

              {accessTab === 'tabs' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {HRMS_SUBMODULE_KEYS.map(t => {
                    const val = editPerms?.hrms_tabs?.[t.key];
                    const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                    return (
                      <div key={t.key} className="p-2 rounded-lg border border-border bg-background flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-medium truncate">{t.label}</span>
                        <Select
                          value={stateVal}
                          onChange={(e) => setHrmsTabAccess(t.key, e.target.value)}
                          className="h-7 w-24 text-[10px] font-medium shrink-0"
                        >
                          <option value="default">Default</option>
                          <option value="allow">Show</option>
                          <option value="deny">Hide</option>
                        </Select>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-3.5 border-t border-border bg-muted/20 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-muted-foreground">
                {editRoles.length} role{editRoles.length !== 1 ? 's' : ''} assigned
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingUser(null)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" disabled={saving} onClick={handleSaveAccess}>
                  {saving ? 'Saving...' : 'Save HRMS Access'}
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* In-App Confirm Dialog */}
      {confirmState && (
        <Dialog open={!!confirmState} onClose={() => setConfirmState(null)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">{confirmState.title}</h3>
                <p className="text-xs text-muted-foreground mt-1">{confirmState.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmState(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={confirmState.destructive ? 'destructive' : 'default'}
                size="sm"
                onClick={async () => {
                  const fn = confirmState.onConfirm;
                  setConfirmState(null);
                  if (fn) await fn();
                }}
              >
                {confirmState.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Invite User Modal */}
      {inviteModalOpen && (
        <Dialog open={inviteModalOpen} onClose={() => setInviteModalOpen(false)}>
          <div className="p-6 max-w-lg w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Invite User to LWA HRMS</h2>
            <form onSubmit={handleInviteUser} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-foreground">Full Name *</label>
                  <Input
                    required
                    value={inviteForm.name}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Priya Verma"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Work Email *</label>
                  <Input
                    required
                    type="email"
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="priya@luxeworxatelier.com"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Employee ID</label>
                  <Input
                    value={inviteForm.employeeId}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, employeeId: e.target.value }))}
                    placeholder="LAIPL-040"
                    className="mt-1 h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Mobile Number</label>
                  <Input
                    value={inviteForm.mobileNumber}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, mobileNumber: e.target.value }))}
                    placeholder="9876543210"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Department</label>
                  <Input
                    value={inviteForm.department}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, department: e.target.value }))}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Designation</label>
                  <Input
                    value={inviteForm.designation}
                    onChange={(e) => setInviteForm(prev => ({ ...prev, designation: e.target.value }))}
                    placeholder="HR Executive"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium text-foreground block mb-1.5">Assign Roles</label>
                <div className="flex flex-wrap gap-1.5">
                  {HRMS_RELEVANT_ROLES.map(r => {
                    const active = inviteForm.roles.includes(r.key);
                    return (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => setInviteForm(prev => {
                          const has = prev.roles.includes(r.key);
                          const next = has ? prev.roles.filter(x => x !== r.key) : [...prev.roles, r.key];
                          return { ...prev, roles: next.length ? next : ['employee'] };
                        })}
                        className={cn(
                          'px-2 py-1 rounded border text-[11px] font-medium cursor-pointer',
                          active ? 'bg-primary text-primary-foreground border-primary' : 'bg-background text-muted-foreground border-border'
                        )}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="font-medium text-foreground">Initial Password (Optional)</label>
                <Input
                  type="text"
                  value={inviteForm.password}
                  onChange={(e) => setInviteForm(prev => ({ ...prev, password: e.target.value }))}
                  placeholder="Min 8 chars (leave empty to set via invite email)"
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setInviteModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={inviting}>
                  {inviting ? 'Sending Invite...' : 'Send Invitation'}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* Reset Password Modal */}
      {resetPwdUser && (
        <Dialog open={!!resetPwdUser} onClose={() => setResetPwdUser(null)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Reset Password</h2>
            <p className="text-xs text-muted-foreground">
              Set a new login password for <strong className="text-foreground">{resetPwdUser.name || resetPwdUser.email}</strong> ({resetPwdUser.email}).
            </p>
            <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-foreground">New Password *</label>
                <Input
                  required
                  minLength={8}
                  type="text"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="mt-1 h-8 text-xs"
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setResetPwdUser(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={resettingPwd}>
                  {resettingPwd ? 'Updating...' : 'Update Password'}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

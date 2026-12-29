'use client';

import { toast } from '../ui/Toast';
import { useConfirm } from '../ui/ConfirmDialog';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAppState } from '../StateProvider';
import { Card, CardHeader, CardTitle, CardContent, Badge, Button, Input, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Dialog } from '../ui/core';
import { Users, Shield, Settings, Key, UserCheck, UserMinus, Plus, Download, Loader2, ClipboardList, ChevronLeft, ChevronRight, Search, ArrowUpDown, Building2, Mail, IndianRupee, Wrench, RefreshCw, Sliders, Layers, Database } from 'lucide-react';
import { cn } from '../../app/lib/utils';
import { isSuperAdmin } from '../../app/lib/config';
import { DEFAULT_CONTROL_POLICIES } from '../../app/lib/paymentStatus.js';
import { APPROVAL_PERMISSIONS, FINANCE_FEATURE_PERMISSIONS, PTS_MODULE_KEYS, HRMS_SUBMODULE_KEYS, parseUserPermissions } from '../../app/lib/permissions';
import SettingsCompanyTab from './settings/SettingsCompanyTab';
import SettingsSystemTab from './settings/SettingsSystemTab';
import SettingsAuditTab from './settings/SettingsAuditTab';
import SettingsPermissionsTab from './settings/SettingsPermissionsTab';
import SettingsUsersTab from './settings/SettingsUsersTab';
import SettingsTDSTab from './settings/SettingsTDSTab';
import SettingsNumberSeriesTab from './settings/SettingsNumberSeriesTab';
import SettingsApprovalWorkflowTab from './settings/SettingsApprovalWorkflowTab';
import SettingsItemMasterTab from './settings/SettingsItemMasterTab';

// ── Module-level constants (stable across renders, safe in useCallback deps) ─
const FEATURE_LABELS = {
  'dashboard': 'Dashboard View',
  'projects': 'Projects Master',
  'site_employees': 'Site Employees & Allocation',
  'site_attendance': 'Site Attendance & Geo-Punch',
  'site_geofence': 'Configure Site Geofences',
  'approve_attendance': 'Approve Attendance Corrections',
  'goods_receipt': 'Goods Receipt Notes (GRN)',
  'purchase_orders': 'Purchase Orders',
  'create_po': 'Create Purchase Order',
  'approve_po': 'Approve Purchase Order',
  'vendors': 'Vendors Master',
  'payments': 'Payment Requests',
  'create_payment': 'Create Payment Request',
  'approve_payment': 'Approve Payments',
  'reject_payment': 'Reject Payments',
  'budgets': 'Budget Tracking & BCS',
  'documents': 'Document Storage',
  'reports': 'Reports & Exports',
  'export_data': 'Export CSV & Excel Data',
  'view_analytics': 'View Financial Analytics',
  'notifications': 'System Notifications',
  'settings': 'Settings View',
  'manage_users': 'Manage Users & Roles',
  'manage_settings': 'Manage System Settings'
};

const ROLE_KEYS = ['proc', 'finance', 'accountant', 'operations', 'director', 'hr', 'pm', 'site_supervisor', 'manager'];
const ROLE_LABELS = {
  'proc': 'Procurement',
  'finance': 'Finance',
  'accountant': 'Accountant',
  'operations': 'Operations',
  'director': 'Director',
  'hr': 'HR',
  'pm': 'Project Manager',
  'site_supervisor': 'Site Supervisor',
  'manager': 'Manager'
};

const STANDARD_DEPARTMENTS = [
  'Operations',
  'Site Operations',
  'Project Management',
  'Procurement',
  'Finance & Accounts',
  'Architecture & Design',
  'Quality & Safety',
  'MEP Engineering',
  'Billing & Estimation',
  'Human Resources & Admin'
];

export default function SettingsView() {
  const confirmDialog = useConfirm();
  const { call, user, refreshData, projects } = useAppState();
  const [activeTab, setActiveTab] = useState('users');
  const [usersList, setUsersList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [usersSearch, setUsersSearch] = useState('');
  
  // Custom Role Name input
  const [newRoleName, setNewRoleName] = useState('');
  
  // Dialog States
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [resetPwdModalOpen, setResetPwdModalOpen] = useState(false);
  
  const generateRandomPassword = () => Math.random().toString(36).slice(-6) + Math.random().toString(36).slice(-4).toUpperCase() + '!';
  
  // Available projects list
  const projectList = useMemo(() => {
    const set = new Set();
    if (Array.isArray(projects)) {
      projects.forEach(p => {
        const name = typeof p === 'string' ? p : p?.project || p?.name;
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort();
  }, [projects]);

  // Dialog Form inputs
  const [targetEmail, setTargetEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRoles, setNewUserRoles] = useState({ proc: false, finance: false, operations: true, accountant: false, director: false });
  const [newUserPassword, setNewUserPassword] = useState(generateRandomPassword());
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [newDesignation, setNewDesignation] = useState('');
  const [newMobileNumber, setNewMobileNumber] = useState('');
  const [newPrimaryProject, setNewPrimaryProject] = useState('');
  
  const [editAccessRoles, setEditAccessRoles] = useState({ proc: false, finance: false, operations: false, accountant: false, director: false });
  const [editUserPermissions, setEditUserPermissions] = useState({});
  const [editModalTab, setEditModalTab] = useState('profile');
  const [editUserName, setEditUserName] = useState('');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editMobileNumber, setEditMobileNumber] = useState('');
  const [editPrimaryProject, setEditPrimaryProject] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState(generateRandomPassword());
  const [inviteResult, setInviteResult] = useState(null);

  // System settings states
  const [poPrefix, setPoPrefix] = useState('');
  const [controlPolicies, setControlPolicies] = useState({ ...DEFAULT_CONTROL_POLICIES });
  const [savingControlPolicies, setSavingControlPolicies] = useState(false);
  const [gdriveConfig, setGDriveConfig] = useState(null);
  const [gdriveForm, setGDriveForm] = useState({ backupMode: 'apps_script', appsScriptUrl: '', appsScriptSecret: '', clientEmail: '', privateKey: '', folderId: '', enabled: false });
  const [gdriveSaving, setGDriveSaving] = useState(false);
  const [gdriveTesting, setGDriveTesting] = useState(false);
  const [gdriveBackingUp, setGDriveBackingUp] = useState(false);
  const [systemHealth, setSystemHealth] = useState(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState('');
  // Raw permissions from DB (source of truth after load)
  const [permissions, setPermissions] = useState({});
  // Controlled local state for the matrix UI (what checkboxes actually reflect)
  const [localPerms, setLocalPerms] = useState({});

  // Company settings states
  const [companyName, setCompanyName] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyGstin, setCompanyGstin] = useState('');
  const [companyLogo, setCompanyLogo] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);

  // Audit Log states
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilterType, setAuditFilterType] = useState('');
  const [auditFilterDept, setAuditFilterDept] = useState('');
  const [auditSortDir, setAuditSortDir] = useState('DESC');

  // Legacy Correction State
  const [legacyPONo, setLegacyPONo] = useState('');
  const [legacyPO, setLegacyPO] = useState(null);
  const [legacyNewPaid, setLegacyNewPaid] = useState('');
  const [legacyReason, setLegacyReason] = useState('');
  const [legacySubmitting, setLegacySubmitting] = useState(false);

  // Project Merger State
  const [mergeTargetProject, setMergeTargetProject] = useState('');
  const [mergeSourceProjects, setMergeSourceProjects] = useState('');
  const [mergeSubmitting, setMergeSubmitting] = useState(false);

  // Load Company Settings
  const loadCompany = useCallback(async () => {
    setLoading(true);
    try {
      const data = await call('getCompanySettings');
      if (data) {
        setCompanyName(data.name || '');
        setCompanyAddress(data.address || '');
        setCompanyGstin(data.gstin || '');
        setCompanyLogo(data.logo || '');
      }
    } catch (e) {
      console.error('Failed to load company settings:', e);
    } finally {
      setLoading(false);
    }
  }, [call]);

  // Load Audit Log
  const loadAuditLog = useCallback(async (pg) => {
    setAuditLoading(true);
    try {
      const filters = {
        page: pg || auditPage,
        pageSize: 25,
        sortDir: auditSortDir
      };
      if (auditSearch.trim()) filters.search = auditSearch.trim();
      if (auditFilterType) filters.actionType = auditFilterType;
      if (auditFilterDept) filters.department = auditFilterDept;
      const result = await call('listAuditLog', filters);
      if (result && result.rows) {
        setAuditLogs(result.rows);
        setAuditTotalPages(result.totalPages || 1);
        setAuditTotal(result.total || 0);
        setAuditPage(result.page || 1);
      } else if (Array.isArray(result)) {
        // Backward compat: old API returns array directly
        setAuditLogs(result);
        setAuditTotalPages(1);
        setAuditTotal(result.length);
      }
    } catch (e) {
      console.error('Failed to load audit log:', e);
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  }, [call, auditPage, auditSearch, auditFilterType, auditFilterDept, auditSortDir]);

  // Verify Director access
  const isDirector = isSuperAdmin(user?.email) || user?.roles?.includes('director');

  // Load Users Tab Data
  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await call('listUsersAdmin');
      setUsersList(list || []);
    } catch (e) {
      console.error('Failed to load users:', e);
    } finally {
      setLoading(false);
    }
  }, [call]);

  // Load System Tab Data
  const loadSystem = useCallback(async () => {
    try {
      const [prefix, policies, gdConfig, health] = await Promise.all([
        call('getPOPrefix'),
        call('getControlPolicies'),
        call('getGoogleDriveConfig').catch(() => null),
        call('getSystemHealthAndDiagnostics').catch(() => null)
      ]);
      setPoPrefix(prefix || '');
      setControlPolicies({ ...DEFAULT_CONTROL_POLICIES, ...(policies || {}) });
      if (gdConfig) {
        setGDriveConfig(gdConfig);
        setGDriveForm({
          backupMode: gdConfig.backupMode || (gdConfig.appsScriptUrl ? 'apps_script' : 'service_account'),
          appsScriptUrl: gdConfig.appsScriptUrl || '',
          appsScriptSecret: gdConfig.hasAppsScriptSecret ? '••••••••' : '',
          clientEmail: gdConfig.clientEmail || '',
          privateKey: gdConfig.hasPrivateKey ? '••••••••••••••••' : '',
          folderId: gdConfig.folderId || '',
          enabled: Boolean(gdConfig.enabled)
        });
      }
      if (health) setSystemHealth(health);
    } catch (e) {
      console.error('Failed to load system settings:', e);
    }
  }, [call]);

  const handleSaveControlPolicies = useCallback(async () => {
    setSavingControlPolicies(true);
    try {
      const result = await call('setControlPolicies', controlPolicies);
      if (result?.policies) setControlPolicies(result.policies);
      toast.success('Control policies saved');
    } catch (e) {
      toast.error(e?.message || 'Failed to save control policies');
    } finally { setSavingControlPolicies(false); }
  }, [call, controlPolicies]);

  const [ccEmails, setCcEmails] = useState('');
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);

  const loadEmailConfig = useCallback(async () => {
    try {
      const ccs = await call('getDefaultCCRecipients');
      setCcEmails((ccs || []).join(', '));
    } catch (e) {
      console.error('Failed to load CC recipients:', e);
    }
  }, [call]);

  // Load Permissions Tab Data
  const loadPermissions = useCallback(async () => {
    try {
      const perms = await call('getFeaturePermissions');
      const merged = perms || {};
      setPermissions(merged);
      // Seed controlled local state — deep clone so changes don't mutate the source
      setLocalPerms(JSON.parse(JSON.stringify(merged)));
    } catch (e) {
      console.error('Failed to load permissions:', e);
    }
  }, [call]);

  useEffect(() => {
    if (!isDirector) return;
    const timer = window.setTimeout(() => {
    if (activeTab === 'users') {
      loadUsers();
    } else if (activeTab === 'permissions') {
      loadPermissions();
    } else if (activeTab === 'system') {
      loadSystem();
    } else if (activeTab === 'company') {
      loadCompany();
    } else if (activeTab === 'audit') {
      loadAuditLog();
    } else if (activeTab === 'email_config') {
      loadEmailConfig();
    }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, isDirector, loadPermissions, loadSystem, loadUsers, loadCompany, loadAuditLog, loadEmailConfig]);

  // Re-fetch audit log when filters change while audit tab is active
  useEffect(() => {
    if (!isDirector || activeTab !== 'audit') return;
    loadAuditLog(1);
  }, [auditFilterType, auditFilterDept, auditSortDir]);

  // Toggle a single feature permission in controlled local state
  const handleTogglePerm = useCallback((role, feature) => {
    setLocalPerms(prev => {
      const current = prev[role] ? [...prev[role]] : [];
      const idx = current.indexOf(feature);
      if (idx === -1) {
        current.push(feature);
      } else {
        current.splice(idx, 1);
      }
      return { ...prev, [role]: current };
    });
  }, []);

  // Grant or revoke all permissions for a role
  const handleToggleRoleAll = useCallback((role, selectAll) => {
    setLocalPerms(prev => ({
      ...prev,
      [role]: selectAll ? [...Object.keys(FEATURE_LABELS)] : []
    }));
  }, []);

  if (!isDirector) {
    return (
      <div className="p-10 text-center text-slate-400">
        <div className="text-lg text-slate-200 mb-2 font-serif font-light">Director access required</div>
        Only the director can manage users and system settings.
      </div>
    );
  }

  // Handle Action Functions
  const handleToggleUserActive = async (email, currentActive) => {
    try {
      await call('setUserActiveAdmin', email, !currentActive);
      toast(`User ${!currentActive ? 'activated' : 'deactivated'}.`);
      loadUsers();
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleDeleteUser = async (email) => {
    const ok = await confirmDialog({
      title: 'Delete user',
      message: `Are you sure you want to delete user ${email}? This action cannot be undone.`,
      confirmLabel: 'Delete user',
      variant: 'destructive'
    });
    if (!ok) return;
    try {
      await call('deleteUserAdmin', email);
      toast.success('User deleted successfully.');
      loadUsers();
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleAddCustomRole = async () => {
    const roleName = newRoleName.trim();
    if (!roleName) {
      toast.error('Please enter a role name.');
      return;
    }
    try {
      const res = await call('addCustomRole', roleName);
      if (res && res.ok) {
        toast.success(`Role "${roleName}" registered successfully!`);
        setNewRoleName('');
        loadUsers();
      }
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleSavePOPrefix = async () => {
    try {
      await call('setPOPrefix', poPrefix);
      toast.success('PO number series prefix saved successfully.');
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleSaveCompany = async (e) => {
    e.preventDefault();
    setSavingCompany(true);
    try {
      await call('setCompanySettings', {
        name: companyName,
        address: companyAddress,
        gstin: companyGstin,
        logo: companyLogo
      });
      toast.success('Company settings saved successfully.');
    } catch (e) {
      toast.error('Error saving company settings: ' + (e.message || String(e)));
    } finally {
      setSavingCompany(false);
    }
  };

  const handleClearServerCache = async () => {
    try {
      await call('clearAllCaches');
      toast('Cache cleared. Reload the page to see fresh data.');
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleSaveGDriveConfig = async () => {
    setGDriveSaving(true);
    try {
      const res = await call('saveGoogleDriveConfig', gdriveForm);
      if (res?.config) {
        setGDriveConfig(prev => ({ ...(prev || {}), ...res.config }));
      }
      toast.success('Google Drive settings saved successfully');
    } catch (e) {
      toast.error('Failed to save Google Drive settings: ' + (e.message || String(e)));
    } finally {
      setGDriveSaving(false);
    }
  };

  const handleTestGDriveConnection = async () => {
    setGDriveTesting(true);
    try {
      const res = await call('testGoogleDriveConnection', gdriveForm);
      if (res?.success) {
        toast.success(`Google Drive connected: Folder "${res.folderName || res.folderId}" is write-accessible!`);
      } else {
        toast.error('Could not verify write access to folder');
      }
    } catch (e) {
      toast.error('Connection test failed: ' + (e.message || String(e)));
    } finally {
      setGDriveTesting(false);
    }
  };

  const handleBackupToGDriveNow = async () => {
    setGDriveBackingUp(true);
    try {
      const res = await call('performAutoBackupToGoogleDrive', 'manual', gdriveForm);
      if (res?.success) {
        toast.success(`Backup uploaded to Google Drive! (${res.fileName})`);
        setGDriveConfig(prev => ({ ...(prev || {}), lastBackup: res }));
      } else {
        toast.error('Backup skipped: ' + (res?.reason || 'Unknown status'));
      }
    } catch (e) {
      toast.error('Google Drive backup failed: ' + (e.message || String(e)));
    } finally {
      setGDriveBackingUp(false);
    }
  };

  const handleDownloadLocalBackup = async () => {
    setBackupDownloading(true);
    try {
      const backup = await call('createDatabaseBackup');
      const jsonStr = JSON.stringify(backup, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const d = new Date().toISOString().replace(/[:.]/g, '-');
      link.href = url;
      link.download = `lwa_pts_backup_${d}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Database snapshot downloaded (${backup?.meta?.totalRecords || 0} records across ${backup?.meta?.totalTables || 0} tables)`);
      loadSystem();
    } catch (e) {
      toast.error('Failed to export database snapshot: ' + (e.message || String(e)));
    } finally {
      setBackupDownloading(false);
    }
  };

  const handleRestoreFromBackupFile = async (file, mode = 'merge') => {
    if (!file) return;
    setRestoringBackup(true);
    setRestoreProgress('Reading & verifying backup file...');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
        throw new Error('Invalid backup JSON format: missing "data" object');
      }

      if (parsed.meta?.checksum && String(parsed.meta.checksum).startsWith('sha256:') && window?.crypto?.subtle) {
        setRestoreProgress('Verifying SHA-256 checksum...');
        const expected = String(parsed.meta.checksum).replace(/^sha256:/, '');
        const encoded = new TextEncoder().encode(JSON.stringify(parsed.data));
        const hashBuf = await window.crypto.subtle.digest('SHA-256', encoded);
        const actual = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
        if (actual !== expected) {
          throw new Error('Backup checksum mismatch! File may be corrupted or modified.');
        }
      }

      const entries = Object.entries(parsed.data).filter(([, rows]) => Array.isArray(rows));
      if (entries.length === 0) {
        throw new Error('No table data found in backup file');
      }

      const CHUNK_SIZE = 150;
      let totalRestored = 0;
      for (let i = 0; i < entries.length; i++) {
        const [tableName, rows] = entries[i];
        const isLastTable = i === entries.length - 1;
        if (rows.length === 0) {
          if (mode === 'replace') {
            setRestoreProgress(`Clearing ${tableName} (${i + 1}/${entries.length})...`);
            await call('restoreDatabaseTableChunk', {
              tableName,
              rows: [],
              mode,
              isFirstChunk: true,
              isFinalChunk: isLastTable,
              auditSummary: `Restored ${entries.length} tables (${totalRestored} rows) from ${file.name}`
            });
          }
          continue;
        }
        for (let offset = 0; offset < rows.length; offset += CHUNK_SIZE) {
          const chunk = rows.slice(offset, offset + CHUNK_SIZE);
          const isFirstChunk = offset === 0;
          const isFinalChunk = isLastTable && (offset + CHUNK_SIZE >= rows.length);
          setRestoreProgress(`Restoring ${tableName} (${i + 1}/${entries.length}) — ${totalRestored + chunk.length} rows...`);
          const res = await call('restoreDatabaseTableChunk', {
            tableName,
            rows: chunk,
            mode,
            isFirstChunk,
            isFinalChunk,
            auditSummary: `Restored ${entries.length} tables (${totalRestored + chunk.length} rows) from ${file.name}`
          });
          totalRestored += Number(res?.inserted || 0);
        }
      }

      toast.success(`Restore complete! ${totalRestored.toLocaleString()} records restored across ${entries.length} tables.`);
      loadSystem();
    } catch (e) {
      toast.error('Restore failed: ' + (e.message || String(e)));
    } finally {
      setRestoringBackup(false);
      setRestoreProgress('');
    }
  };

  const handleRunDiagnostics = async () => {
    setDiagnosticsLoading(true);
    try {
      const health = await call('getSystemHealthAndDiagnostics');
      setSystemHealth(health);
      if (health?.status === 'healthy') {
        toast.success(`System diagnostic passed! Latency: ${health.latencyMs}ms, ${health.totalRows} records verified.`);
      } else {
        toast.warning('System diagnostic completed: Some orphaned records need attention.');
      }
    } catch (e) {
      toast.error('Diagnostic run failed: ' + (e.message || String(e)));
    } finally {
      setDiagnosticsLoading(false);
    }
  };

  const handleSearchLegacyPO = async (e) => {
    e.preventDefault();
    setLegacySubmitting(true);
    setLegacyPO(null);
    try {
      const po = await call('getPOFullDetails', legacyPONo.trim());
      if (po) {
        setLegacyPO(po);
        setLegacyNewPaid(po.legacy_paid || 0);
      } else {
        toast('PO not found.');
      }
    } catch (err) {
      toast.error('Error searching PO: ' + err.message);
    } finally {
      setLegacySubmitting(false);
    }
  };

  const handleCorrectLegacyPO = async (autoRecalculate = false) => {
    const isAuto = autoRecalculate === true;
    if (!legacyPO) {
      toast.error('Please search and select a PO first.');
      return;
    }
    if (!legacyReason.trim()) {
      toast.error('A detailed reason is required for audit logging.');
      return;
    }
    if (!isAuto && legacyNewPaid === '') {
      toast.error('Please enter a new paid amount.');
      return;
    }
    
    const conf = await confirmDialog({
      title: isAuto ? 'Auto-recalculate paid amount' : 'Update paid amount',
      message: `Are you sure you want to ${isAuto ? 'auto-recalculate' : 'manually update'} the paid amount for ${legacyPO.po_no}?`,
      confirmLabel: isAuto ? 'Recalculate' : 'Update'
    });
    if (!conf) return;

    setLegacySubmitting(true);
    try {
      await call('correctLegacyPOPaidAmount', legacyPO.po_no, Number(legacyNewPaid) || 0, isAuto, legacyReason.trim());
      await call('clearAllCaches');
      toast.success('PO paid amount corrected successfully.');
      setLegacyPO(null);
      setLegacyPONo('');
      setLegacyReason('');
      setLegacyNewPaid('');
      await refreshData();
    } catch (err) {
      toast.error('Error correcting PO: ' + err.message);
    } finally {
      setLegacySubmitting(false);
    }
  };

  const handleMergeProjects = async () => {
    if (!mergeTargetProject.trim()) {
      toast.error('Please enter a target project name.');
      return;
    }
    if (!mergeSourceProjects.trim()) {
      toast.error('Please enter at least one source project to merge.');
      return;
    }

    const sourcesArray = mergeSourceProjects.split(',').map(s => s.trim()).filter(Boolean);
    if (sourcesArray.length === 0) {
      toast.error('Invalid source projects format.');
      return;
    }

    if (sourcesArray.includes(mergeTargetProject.trim())) {
      toast('Target project cannot be in the source projects list.');
      return;
    }

    const conf = await confirmDialog({
      title: 'Merge projects',
      message: `Merge ${sourcesArray.length} project(s) (${sourcesArray.join(', ')}) into "${mergeTargetProject}"? All POs and financials will transfer and source projects will be deleted. This cannot be undone.`,
      confirmLabel: 'Merge projects',
      variant: 'destructive'
    });
    if (!conf) return;

    setMergeSubmitting(true);
    try {
      await call('mergeProjects', mergeTargetProject.trim(), sourcesArray);
      await call('clearAllCaches');
      toast.success('Projects merged successfully.');
      setMergeTargetProject('');
      setMergeSourceProjects('');
      await refreshData();
    } catch (err) {
      toast.error('Error merging projects: ' + err.message);
    } finally {
      setMergeSubmitting(false);
    }
  };

  const handleReloadAll = async () => {
    try {
      await call('clearAllCaches');
      toast.success('Data reloaded successfully.');
      window.location.reload();
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleSavePermissions = async () => {
    try {
      // Derive config directly from React state — no DOM scraping
      const newConfig = {};
      roleKeys.forEach(role => {
        newConfig[role] = localPerms[role] ? [...localPerms[role]] : [];
      });
      await call('setFeaturePermissions', newConfig);
      // Sync persisted state so future toggles are relative to saved values
      setPermissions(JSON.parse(JSON.stringify(newConfig)));
      toast.success('Feature permissions saved successfully.');
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleSaveEmailConfig = async () => {
    setSavingEmailConfig(true);
    try {
      const emails = ccEmails.split(',').map(e => e.trim()).filter(e => e);
      await call('setDefaultCCRecipients', emails);
      toast.success('Email CC configuration saved.');
      await loadEmailConfig();
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleInviteUserSubmit = async (e) => {
    e.preventDefault();
    const roles = Object.keys(newUserRoles).filter(r => newUserRoles[r]);
    if (!newUserName.trim() || !targetEmail.trim()) {
      toast.error('Please fill email and name.');
      return;
    }
    if (!roles.length) {
      toast('Select at least one access role.');
      return;
    }
    try {
      const res = await call('inviteUserAdmin', {
        email: targetEmail,
        name: newUserName,
        roles: roles,
        password: newUserPassword,
        employeeId: newEmployeeId,
        department: newDepartment,
        designation: newDesignation,
        mobileNumber: newMobileNumber,
        primaryProject: newPrimaryProject
      });
      
      if (res && res.emailSent) {
        toast(`User created & invite email sent to ${targetEmail}`);
        setInviteModalOpen(false);
        loadUsers();
      } else {
        const inviteUrl = res?.inviteUrl || 'https://lwa-iota.vercel.app/';
        setInviteResult(inviteUrl);
      }
    } catch (err) {
      toast.error('Error: ' + (err.message || String(err)));
    }
  };

  const handleSaveAccess = async () => {
    const roles = Object.keys(editAccessRoles).filter(r => editAccessRoles[r]);
    if (!roles.length) {
      toast('Select at least one access role.');
      return;
    }
    try {
      await call('setUserRolesAdmin', targetEmail, roles);
      await call('setUserPermissionsAdmin', targetEmail, editUserPermissions);
      await call('updateUserDetailsAdmin', targetEmail, {
        name: editUserName.trim() || undefined,
        mobileNumber: editMobileNumber,
        department: editDepartment,
        designation: editDesignation,
        employeeId: editEmployeeId,
        primaryProject: editPrimaryProject
      });
      toast.success('User details updated successfully.');
      setAccessModalOpen(false);
      loadUsers();
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  const handleResetPassword = async () => {
    if (!resetPasswordVal || resetPasswordVal.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    try {
      await call('resetUserPasswordAdmin', targetEmail, resetPasswordVal);
      toast(`Password reset for ${targetEmail}. Share new password with user.`);
      setResetPwdModalOpen(false);
    } catch (e) {
      toast.error('Error: ' + (e.message || String(e)));
    }
  };

  // Export users to CSV
  const handleExportUsers = () => {
    let csv = "\uFEFFEmployee ID,Name,Email,Department,Designation,Mobile,Primary Project,Roles,Status,Last Login\n";
    usersList.forEach(u => {
      const status = u.locked ? 'Locked' : (u.active ? 'Active' : 'Inactive');
      const rs = (u.roles && u.roles.length) ? u.roles.join(', ') : (u.role || '');
      csv += `"${u.employee_id || ''}","${u.name || ''}","${u.email}","${u.department || ''}","${u.designation || ''}","${u.mobile_number || ''}","${u.primary_project || ''}","${rs}","${status}","${u.lastLogin ? new Date(u.lastLogin).toLocaleString() : 'Never'}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "System_Users.csv");
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Users Filter
  const filteredUsers = usersList.filter(u => {
    const q = usersSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.email || '').toLowerCase().includes(q) ||
      (u.name || '').toLowerCase().includes(q) ||
      (u.employee_id || '').toLowerCase().includes(q) ||
      (u.department || '').toLowerCase().includes(q) ||
      (u.designation || '').toLowerCase().includes(q) ||
      (u.mobile_number || '').includes(q) ||
      (u.primary_project || '').toLowerCase().includes(q)
    );
  });

  // Use module-level constants (avoid re-creation on every render)
  const featureLabels = FEATURE_LABELS;
  const roleKeys = ROLE_KEYS;
  const roleLabels = ROLE_LABELS;
  const standardDepartments = STANDARD_DEPARTMENTS;

  const categoryGroups = [
    {
      id: 'access',
      title: 'Access & Security',
      description: 'Users, roles, permissions & workflows',
      icon: Shield,
      tabs: [
        { id: 'users', label: 'Users & Access', icon: Users },
        { id: 'permissions', label: 'Feature Permissions', icon: Shield },
        { id: 'workflow', label: 'Approval Workflows', icon: Sliders }
      ]
    },
    {
      id: 'org',
      title: 'Organization & Setup',
      description: 'Company info, email CC & number series',
      icon: Building2,
      tabs: [
        { id: 'company', label: 'Company Settings', icon: Building2 },
        { id: 'email_config', label: 'Email Configuration', icon: Mail },
        { id: 'number_series', label: 'Number Series', icon: Key }
      ]
    },
    {
      id: 'finance',
      title: 'Finance & Tax',
      description: 'TDS sections & withholding tax',
      icon: IndianRupee,
      tabs: [
        { id: 'tds', label: 'TDS Configuration', icon: IndianRupee }
      ]
    },
    {
      id: 'costing',
      title: 'Costing & Estimation',
      description: 'Item Master, Rate Library & Cost Analysis',
      icon: Database,
      tabs: [
        { id: 'item_master', label: 'Item Master & Rate Library', icon: Database }
      ]
    },
    {
      id: 'maintenance',
      title: 'Maintenance & Logs',
      description: 'System utilities, audit trail & tools',
      icon: Wrench,
      tabs: [
        { id: 'system', label: 'System & Cloud Backup', icon: Database },
        { id: 'audit', label: 'Audit Log', icon: ClipboardList },
        { id: 'legacy_correction', label: 'Legacy Correction', icon: Shield },
        { id: 'project_merger', label: 'Project Merger', icon: Plus }
      ]
    }
  ];

  const activeCategory = categoryGroups.find(c => c.tabs.some(t => t.id === activeTab)) || categoryGroups[0];

  return (
    <div className="space-y-6 animate-fade-in bg-card border border-border rounded-lg p-6 md:p-8 rounded-lg mx-auto w-full max-w-7xl">
      {/* Title Header */}
      <div className="flex flex-wrap justify-between items-start gap-4 pb-2 border-b border-border">
        <div>
          <h2 className="text-3xl font-light text-foreground flex items-center gap-3 font-serif mb-1">
            <Settings className="w-7 h-7 text-amber-600 dark:text-primary" />
            System Settings
          </h2>
          <p className="text-xs font-light text-muted-foreground tracking-wide">
            Centralized control center for system configurations, access management, roles, and enterprise policies.
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={handleReloadAll} className="text-xs text-foreground hover:bg-muted">
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Reload All Data
        </Button>
      </div>

      {/* Top Category Selector Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {categoryGroups.map(cat => {
          const CatIcon = cat.icon;
          const isCatActive = activeCategory.id === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveTab(cat.tabs[0].id)}
              className={cn(
                "p-4 rounded-xl text-left transition-all duration-200 flex flex-col justify-between gap-3 group cursor-pointer border",
                isCatActive
                  ? "bg-amber-500/10 dark:bg-gradient-to-br dark:from-amber-950/40 dark:to-slate-900/90 border-amber-600/60 dark:border-gold/60 shadow-md ring-1 ring-amber-500/30 dark:ring-gold/40 text-slate-950 dark:text-slate-100"
                  : "bg-white dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/80 hover:bg-amber-50/50 dark:hover:bg-slate-900/80 hover:border-slate-300 dark:hover:border-slate-700"
              )}
            >
              <div className="flex items-center justify-between">
                <div className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                  isCatActive
                    ? "bg-amber-600 dark:bg-gold text-white dark:text-slate-950 shadow-xs"
                    : "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 group-hover:text-amber-700 dark:group-hover:text-primary"
                )}>
                  <CatIcon className="w-4 h-4" />
                </div>
                <span className={cn(
                  "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border",
                  isCatActive
                    ? "bg-amber-500/15 dark:bg-gold/15 text-amber-900 dark:text-primary border-amber-500/30 dark:border-gold/30"
                    : "bg-slate-100 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700/60"
                )}>
                  {cat.tabs.length} module{cat.tabs.length > 1 ? 's' : ''}
                </span>
              </div>
              <div>
                <div className={cn(
                  "text-xs font-bold tracking-tight transition-colors",
                  isCatActive
                    ? "text-amber-950 dark:text-slate-100 font-extrabold"
                    : "text-slate-900 dark:text-slate-200 group-hover:text-amber-900 dark:group-hover:text-slate-100"
                )}>
                  {cat.title}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 font-medium truncate mt-0.5">{cat.description}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab Navigation Bar */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800/80 pb-3 overflow-x-auto">
        {activeCategory.tabs.map(tab => {
          const TabIcon = tab.icon;
          const isTabActive = activeTab === tab.id;
          const isSpecialWarning = tab.id === 'legacy_correction';
          const isSpecialDanger = tab.id === 'project_merger';

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all duration-150 whitespace-nowrap border cursor-pointer select-none",
                isTabActive
                  ? "bg-amber-600 text-white dark:bg-gold dark:text-slate-950 border-amber-600 dark:border-gold shadow-sm shadow-amber-600/20 dark:shadow-gold/20"
                  : isSpecialDanger
                  ? "bg-white text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/60 hover:bg-rose-50 dark:hover:bg-rose-900/40"
                  : isSpecialWarning
                  ? "bg-white text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800/60 hover:bg-amber-50 dark:hover:bg-amber-900/40"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-amber-50/60 hover:text-amber-900 hover:border-amber-300 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-800 dark:hover:text-primary dark:hover:border-gold/40"
              )}
            >
              <TabIcon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Users Tab */}
      {activeTab === 'users' && (
        <SettingsUsersTab
          usersSearch={usersSearch} setUsersSearch={setUsersSearch}
          handleExportUsers={handleExportUsers}
          setTargetEmail={setTargetEmail} setNewUserName={setNewUserName}
          setNewUserPassword={setNewUserPassword} setNewUserRoles={setNewUserRoles}
          newEmployeeId={newEmployeeId} setNewEmployeeId={setNewEmployeeId}
          newDepartment={newDepartment} setNewDepartment={setNewDepartment}
          newDesignation={newDesignation} setNewDesignation={setNewDesignation}
          newMobileNumber={newMobileNumber} setNewMobileNumber={setNewMobileNumber}
          newPrimaryProject={newPrimaryProject} setNewPrimaryProject={setNewPrimaryProject}
          editEmployeeId={editEmployeeId} setEditEmployeeId={setEditEmployeeId}
          editDepartment={editDepartment} setEditDepartment={setEditDepartment}
          editDesignation={editDesignation} setEditDesignation={setEditDesignation}
          editMobileNumber={editMobileNumber} setEditMobileNumber={setEditMobileNumber}
          editPrimaryProject={editPrimaryProject} setEditPrimaryProject={setEditPrimaryProject}
          projectList={projectList}
          editUserName={editUserName} setEditUserName={setEditUserName}
          setInviteResult={setInviteResult} setInviteModalOpen={setInviteModalOpen}
          loading={loading} filteredUsers={filteredUsers}
          setEditAccessRoles={setEditAccessRoles} setEditUserPermissions={setEditUserPermissions} setEditModalTab={setEditModalTab} setAccessModalOpen={setAccessModalOpen}
          setResetPasswordVal={setResetPasswordVal} setResetPwdModalOpen={setResetPwdModalOpen}
          handleToggleUserActive={handleToggleUserActive} handleDeleteUser={handleDeleteUser}
          newRoleName={newRoleName} setNewRoleName={setNewRoleName}
          handleAddCustomRole={handleAddCustomRole}
        />
      )}

      {/* Permissions Tab */}
      {activeTab === 'permissions' && (
        <SettingsPermissionsTab
          handleSavePermissions={handleSavePermissions}
          roleKeys={roleKeys}
          roleLabels={roleLabels}
          featureLabels={featureLabels}
          localPerms={localPerms}
          handleTogglePerm={handleTogglePerm}
          handleToggleRoleAll={handleToggleRoleAll}
        />
      )}

      {/* System, Legacy, and Merger Tabs */}
      {(activeTab === 'system' || activeTab === 'legacy_correction' || activeTab === 'project_merger') && (
        <SettingsSystemTab
          activeTab={activeTab}
          poPrefix={poPrefix} setPoPrefix={setPoPrefix} handleSavePOPrefix={handleSavePOPrefix}
          handleClearServerCache={handleClearServerCache} handleReloadAll={handleReloadAll}
          controlPolicies={controlPolicies} setControlPolicies={setControlPolicies}
          handleSaveControlPolicies={handleSaveControlPolicies} savingControlPolicies={savingControlPolicies}
          gdriveConfig={gdriveConfig}
          gdriveForm={gdriveForm} setGDriveForm={setGDriveForm}
          gdriveSaving={gdriveSaving} handleSaveGDriveConfig={handleSaveGDriveConfig}
          gdriveTesting={gdriveTesting} handleTestGDriveConnection={handleTestGDriveConnection}
          gdriveBackingUp={gdriveBackingUp} handleBackupToGDriveNow={handleBackupToGDriveNow}
          backupDownloading={backupDownloading} handleDownloadLocalBackup={handleDownloadLocalBackup}
          restoringBackup={restoringBackup} restoreProgress={restoreProgress} handleRestoreFromBackupFile={handleRestoreFromBackupFile}
          systemHealth={systemHealth} diagnosticsLoading={diagnosticsLoading} handleRunDiagnostics={handleRunDiagnostics}
          legacyPONo={legacyPONo} setLegacyPONo={setLegacyPONo} legacyPO={legacyPO}
          legacyNewPaid={legacyNewPaid} setLegacyNewPaid={setLegacyNewPaid}
          legacyReason={legacyReason} setLegacyReason={setLegacyReason}
          legacySubmitting={legacySubmitting}
          handleSearchLegacyPO={handleSearchLegacyPO} handleCorrectLegacyPO={handleCorrectLegacyPO}
          mergeSourceProjects={mergeSourceProjects} setMergeSourceProjects={setMergeSourceProjects}
          mergeTargetProject={mergeTargetProject} setMergeTargetProject={setMergeTargetProject}
          mergeSubmitting={mergeSubmitting} handleMergeProjects={handleMergeProjects}
        />
      )}

      {/* Item Master & Rate Library Tab */}
      {activeTab === 'item_master' && (
        <SettingsItemMasterTab />
      )}

      {/* Email Config Tab */}
      {activeTab === 'email_config' && (
        <Card className="max-w-2xl border-slate-800">
          <CardHeader>
            <CardTitle className="text-slate-200">Email CC Configuration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="text-xs font-medium text-slate-400 mb-1.5 block">Default CC Recipients</label>
              <Input 
                value={ccEmails} 
                onChange={e => setCcEmails(e.target.value)} 
                placeholder="email1@example.com, email2@example.com"
                className="font-mono text-sm"
              />
              <p className="text-xs text-slate-500 mt-2 font-light">
                Comma-separated list of email addresses that will be CC'd on all automated emails (e.g., PO and Payment Advices).
              </p>
            </div>
            
            <div className="pt-4 flex justify-end">
              <Button variant="primary" onClick={handleSaveEmailConfig} disabled={savingEmailConfig}>
                {savingEmailConfig ? 'Saving...' : 'Save Configuration'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Company Settings Tab */}
      {activeTab === 'company' && (
        <SettingsCompanyTab
          companyName={companyName} setCompanyName={setCompanyName}
          companyAddress={companyAddress} setCompanyAddress={setCompanyAddress}
          companyGstin={companyGstin} setCompanyGstin={setCompanyGstin}
          companyLogo={companyLogo} setCompanyLogo={setCompanyLogo}
          savingCompany={savingCompany} handleSaveCompany={handleSaveCompany}
        />
      )}

      {/* Audit Log Tab */}
      {activeTab === 'audit' && (
        <SettingsAuditTab
          auditTotal={auditTotal} auditSearch={auditSearch} setAuditSearch={setAuditSearch}
          setAuditPage={setAuditPage} loadAuditLog={loadAuditLog}
          auditFilterType={auditFilterType} setAuditFilterType={setAuditFilterType}
          auditFilterDept={auditFilterDept} setAuditFilterDept={setAuditFilterDept}
          auditSortDir={auditSortDir} setAuditSortDir={setAuditSortDir}
          auditLogs={auditLogs} auditLoading={auditLoading}
          auditPage={auditPage} auditTotalPages={auditTotalPages}
        />
      )}


      {/* Enterprise Config Tabs */}
      {activeTab === 'tds' && <SettingsTDSTab />}
      {activeTab === 'number_series' && <SettingsNumberSeriesTab />}
      {activeTab === 'workflow' && <SettingsApprovalWorkflowTab />}

      {/* Invite Modal */}
      <Dialog open={inviteModalOpen} onClose={() => setInviteModalOpen(false)} title="Invite User">
        {inviteResult ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-emerald-400">
              <span className="text-xl">✅</span>
              <div>
                <div className="font-semibold">User Created Successfully</div>
                <div className="text-xs text-slate-400">{targetEmail}</div>
              </div>
            </div>
            <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-400 space-y-3">
              <div className="font-semibold">⚠ Email not sent — share invite link manually</div>
              <div className="text-xs text-slate-400">Copy this link and send it to the user:</div>
              <div className="flex gap-2">
                <Input readOnly value={inviteResult} id="inviteLinkBox" />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const box = document.getElementById('inviteLinkBox');
                    box?.select();
                    document.execCommand('copy');
                    toast('Invite link copied!');
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
            <div className="flex justify-end pt-4">
              <Button onClick={() => { setInviteModalOpen(false); loadUsers(); }} variant="primary">
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteUserSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400 font-light">Email</label>
              <Input
                type="email"
                placeholder="user@company.com"
                required
                value={targetEmail}
                onChange={e => setTargetEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400 font-light">Name</label>
              <Input
                type="text"
                placeholder="Full name"
                required
                value={newUserName}
                onChange={e => setNewUserName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Access Roles</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {roleKeys.map(r => (
                  <label key={r} className="flex items-center gap-2 p-3 rounded-xl border border-border bg-card hover:bg-muted/40 cursor-pointer transition-colors select-none">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-input accent-amber-600 dark:accent-amber-400"
                      checked={Boolean(newUserRoles[r])}
                      onChange={e => setNewUserRoles({ ...newUserRoles, [r]: e.target.checked })}
                    />
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{roleLabels[r] || r}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Temporary Password</label>
              <Input
                type="text"
                required
                value={newUserPassword}
                onChange={e => setNewUserPassword(e.target.value)}
                className="bg-background text-foreground text-xs"
              />
            </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Employee ID</label>
                  <Input
                    type="text"
                    placeholder="e.g. EMP-101"
                    value={newEmployeeId}
                    onChange={e => setNewEmployeeId(e.target.value)}
                    className="bg-background text-foreground text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Mobile Number</label>
                  <Input
                    type="text"
                    placeholder="e.g. +91 9876543210"
                    value={newMobileNumber}
                    onChange={e => setNewMobileNumber(e.target.value)}
                    className="bg-background text-foreground text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Department</label>
                  <select
                    value={standardDepartments.includes(newDepartment) ? newDepartment : (newDepartment ? '__custom__' : '')}
                    onChange={e => {
                      if (e.target.value === '__custom__') {
                        setNewDepartment('');
                      } else {
                        setNewDepartment(e.target.value);
                      }
                    }}
                    className="w-full text-xs p-2 rounded-xl bg-background border border-input text-foreground"
                  >
                    <option value="">-- Select Department --</option>
                    {standardDepartments.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                    <option value="__custom__">+ Custom Department...</option>
                  </select>
                  {(!standardDepartments.includes(newDepartment) || newDepartment === '') && (
                    <Input
                      type="text"
                      placeholder="Type custom department name..."
                      value={newDepartment}
                      onChange={e => setNewDepartment(e.target.value)}
                      className="bg-background text-foreground text-xs mt-1"
                    />
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Designation</label>
                  <Input
                    type="text"
                    list="desig-options-new"
                    placeholder="e.g. Site Engineer"
                    value={newDesignation}
                    onChange={e => setNewDesignation(e.target.value)}
                    className="bg-background text-foreground text-xs"
                  />
                  <datalist id="desig-options-new">
                    <option value="Site Engineer" />
                    <option value="Site Supervisor" />
                    <option value="Senior Project Manager" />
                    <option value="Project Coordinator" />
                    <option value="Quantity Surveyor (QS)" />
                    <option value="MEP Engineer" />
                    <option value="Safety Officer" />
                    <option value="Billing Engineer" />
                  </datalist>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Assigned Site / Project</label>
                <select
                  value={newPrimaryProject}
                  onChange={e => setNewPrimaryProject(e.target.value)}
                  className="w-full text-xs p-2 rounded-xl bg-card border border-border text-foreground"
                >
                  <option value="">-- No initial site allocation --</option>
                  {projectList.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            <div className="text-xs text-muted-foreground pt-1">
              Share the email + temp password with the user. They should change it on first login.
            </div>
            <div className="flex justify-end gap-3 pt-4 border-t border-border">
              <Button type="button" variant="ghost" onClick={() => setInviteModalOpen(false)} className="text-xs">
                Cancel
              </Button>
              <Button type="submit" variant="primary" className="text-xs font-bold">
                Create User
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Edit Access Modal */}
      <Dialog open={accessModalOpen} onClose={() => setAccessModalOpen(false)} title="Edit User Details, Approvals & Permissions" maxWidth="max-w-3xl">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
            <div className="text-xs text-muted-foreground">
              User: <span className="text-slate-900 dark:text-slate-100 font-bold">{targetEmail}</span>
            </div>
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
              {[
                { id: 'profile', label: '1. Profile & Roles' },
                { id: 'approvals', label: '2. Approval Authority' },
                { id: 'features', label: '3. Finance & Features' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEditModalTab(t.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-medium transition-colors',
                    editModalTab === t.id ? 'bg-card text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {editModalTab === 'profile' && (
            <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Full Name</label>
            <Input
              type="text"
              placeholder="User full name"
              value={editUserName}
              onChange={e => setEditUserName(e.target.value)}
              className="bg-background text-foreground text-xs"
            />
          </div>
          <div className="space-y-1.5 pt-2">
            <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Access Roles</label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {roleKeys.map(r => (
              <label key={r} className="flex items-center gap-2.5 p-3 rounded-xl border border-border bg-card hover:bg-muted/40 cursor-pointer transition-colors select-none">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded border-input accent-amber-600 dark:accent-amber-400"
                  checked={Boolean(editAccessRoles[r])}
                  onChange={e => setEditAccessRoles({ ...editAccessRoles, [r]: e.target.checked })}
                />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{roleLabels[r] || r}</span>
              </label>
            ))}
          </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 border-t border-border">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Employee ID</label>
                <Input
                  type="text"
                  placeholder="e.g. EMP-101"
                  value={editEmployeeId}
                  onChange={e => setEditEmployeeId(e.target.value)}
                  className="bg-background text-foreground text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Mobile Number</label>
                <Input
                  type="text"
                  placeholder="e.g. +91 9876543210"
                  value={editMobileNumber}
                  onChange={e => setEditMobileNumber(e.target.value)}
                  className="bg-background text-foreground text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Department</label>
                <select
                  value={standardDepartments.includes(editDepartment) ? editDepartment : (editDepartment ? '__custom__' : '')}
                  onChange={e => {
                    if (e.target.value === '__custom__') {
                      setEditDepartment('');
                    } else {
                      setEditDepartment(e.target.value);
                    }
                  }}
                  className="w-full text-xs p-2 rounded-xl bg-background border border-input text-foreground"
                >
                  <option value="">-- Select Department --</option>
                  {standardDepartments.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                  <option value="__custom__">+ Custom Department...</option>
                </select>
                {(!standardDepartments.includes(editDepartment) || editDepartment === '') && (
                  <Input
                    type="text"
                    placeholder="Type custom department name..."
                    value={editDepartment}
                    onChange={e => setEditDepartment(e.target.value)}
                    className="bg-background text-foreground text-xs mt-1"
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Designation</label>
                <Input
                  type="text"
                  list="desig-options-edit"
                  placeholder="e.g. Site Engineer"
                  value={editDesignation}
                  onChange={e => setEditDesignation(e.target.value)}
                  className="bg-background text-foreground text-xs"
                />
                <datalist id="desig-options-edit">
                  <option value="Site Engineer" />
                  <option value="Site Supervisor" />
                  <option value="Senior Project Manager" />
                  <option value="Project Coordinator" />
                  <option value="Quantity Surveyor (QS)" />
                  <option value="MEP Engineer" />
                  <option value="Safety Officer" />
                  <option value="Billing Engineer" />
                </datalist>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">Assigned Site / Project</label>
              <select
                value={editPrimaryProject}
                onChange={e => setEditPrimaryProject(e.target.value)}
                className="w-full text-xs p-2 rounded-xl bg-card border border-border text-foreground"
              >
                <option value="">-- No primary site allocation --</option>
                {projectList.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            </div>
          )}

          {editModalTab === 'approvals' && (
            <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-muted-foreground">
                  Override role defaults per user. <strong>Default</strong> inherits from the user&apos;s roles; <strong>Allow</strong> / <strong>Deny</strong> applies strictly to this user.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => setEditUserPermissions({})} className="h-7 text-[11px]">
                  Reset All to Default
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {APPROVAL_PERMISSIONS.map(p => {
                  const val = editUserPermissions?.[p.key];
                  const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                  return (
                    <div key={p.key} className="p-2.5 rounded-xl border border-border bg-card flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate">{p.label}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{p.group} · {p.desc}</div>
                      </div>
                      <select
                        value={stateVal}
                        onChange={(e) => {
                          const v = e.target.value;
                          setEditUserPermissions(prev => {
                            const next = { ...parseUserPermissions(prev) };
                            if (v === 'default') delete next[p.key];
                            else next[p.key] = v === 'allow';
                            return next;
                          });
                        }}
                        className={cn(
                          'h-7 px-2 rounded-lg border text-[11px] font-semibold shrink-0',
                          stateVal === 'allow' ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400' :
                          stateVal === 'deny' ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-400' :
                          'bg-background border-input text-muted-foreground'
                        )}
                      >
                        <option value="default">Role Default</option>
                        <option value="allow">Allow</option>
                        <option value="deny">Deny</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {editModalTab === 'features' && (
            <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-primary">Finance &amp; Sensitive Data Access</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {FINANCE_FEATURE_PERMISSIONS.map(f => {
                    const val = editUserPermissions?.[f.key];
                    const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                    return (
                      <div key={f.key} className="p-2.5 rounded-xl border border-border bg-card flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-foreground truncate">{f.label}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{f.desc}</div>
                        </div>
                        <select
                          value={stateVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEditUserPermissions(prev => {
                              const next = { ...parseUserPermissions(prev) };
                              if (v === 'default') delete next[f.key];
                              else next[f.key] = v === 'allow';
                              return next;
                            });
                          }}
                          className={cn(
                            'h-7 px-2 rounded-lg border text-[11px] font-semibold shrink-0',
                            stateVal === 'allow' ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400' :
                            stateVal === 'deny' ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-400' :
                            'bg-background border-input text-muted-foreground'
                          )}
                        >
                          <option value="default">Role Default</option>
                          <option value="allow">Allow</option>
                          <option value="deny">Deny</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border">
                <div className="text-[11px] font-bold uppercase tracking-wider text-primary">PTS Module View Access</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PTS_MODULE_KEYS.map(m => {
                    const val = editUserPermissions?.pts_tabs?.[m.key];
                    const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                    return (
                      <div key={m.key} className="p-2 rounded-lg border border-border bg-card space-y-1">
                        <div className="text-[11px] font-semibold truncate">{m.label}</div>
                        <select
                          value={stateVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEditUserPermissions(prev => {
                              const next = { ...parseUserPermissions(prev) };
                              const tabs = { ...(next.pts_tabs || {}) };
                              if (v === 'default') delete tabs[m.key];
                              else tabs[m.key] = v === 'allow';
                              next.pts_tabs = tabs;
                              return next;
                            });
                          }}
                          className="w-full h-6 px-1.5 rounded border border-input bg-background text-[10px] font-medium"
                        >
                          <option value="default">Default</option>
                          <option value="allow">Show</option>
                          <option value="deny">Hide</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-border">
                <div className="text-[11px] font-bold uppercase tracking-wider text-primary">HRMS Tab View Access</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {HRMS_SUBMODULE_KEYS.map(m => {
                    const val = editUserPermissions?.hrms_tabs?.[m.key];
                    const stateVal = val === true ? 'allow' : val === false ? 'deny' : 'default';
                    return (
                      <div key={m.key} className="p-2 rounded-lg border border-border bg-card flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-medium truncate">{m.label}</span>
                        <select
                          value={stateVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEditUserPermissions(prev => {
                              const next = { ...parseUserPermissions(prev) };
                              const tabs = { ...(next.hrms_tabs || {}) };
                              if (v === 'default') delete tabs[m.key];
                              else tabs[m.key] = v === 'allow';
                              next.hrms_tabs = tabs;
                              return next;
                            });
                          }}
                          className="h-6 px-1 rounded border border-input bg-background text-[10px] font-medium shrink-0"
                        >
                          <option value="default">Default</option>
                          <option value="allow">Show</option>
                          <option value="deny">Hide</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <Button variant="ghost" onClick={() => setAccessModalOpen(false)} className="text-xs">
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveAccess} className="text-xs font-bold">
              Save Changes
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Reset Password Modal */}
      <Dialog open={resetPwdModalOpen} onClose={() => setResetPwdModalOpen(false)} title="Reset User Password">
        <div className="space-y-4">
          <div className="text-xs text-slate-400">
            Reset password for: <span className="text-slate-200 font-semibold">{targetEmail}</span>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 font-light">New Password (8+ chars)</label>
            <Input
              type="text"
              value={resetPasswordVal}
              onChange={e => setResetPasswordVal(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-900">
            <Button variant="ghost" onClick={() => setResetPwdModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleResetPassword}>
              Reset Password
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

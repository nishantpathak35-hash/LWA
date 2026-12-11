'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAppState } from '../StateProvider';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../ui/core';
import {
  Users, HardHat, Calendar, Clock, CheckCircle2, XCircle, AlertTriangle,
  FileSpreadsheet, ShieldCheck, Download, Plus, Search, Filter, Lock, Unlock,
  RefreshCw, Briefcase, ChevronRight, Eye, Edit3, Trash2, Check, Send,
  FileText, Bell, Award, UserPlus, UserMinus, UserX, Settings, TrendingUp, MapPin,
  Camera, AlertCircle, Sparkles, Building2, ExternalLink, IndianRupee, Cake, Mail, ClipboardCheck,
  Receipt, Laptop, LifeBuoy, Network
} from 'lucide-react';
import { cn } from '../../app/lib/utils';
import { exportToCSV, exportToMultiSheetExcel, sortData } from '../../app/lib/exportUtils';
import SortableHeader from '../ui/SortableHeader';
import { isSuperAdmin } from '../../app/lib/config';
import { hasUserPermission, canViewHrmsSubmodule } from '../../app/lib/permissions';
import { HrmsDocumentsSection, HrmsOnboardingChecklistSection } from './hrms/HrmsDocumentsOnboarding';
import { HrmsCompOffSection, HrmsSalaryPayslipsSection } from './hrms/HrmsCompOffSalary';
import { HrmsComplianceFnfSection } from './hrms/HrmsComplianceFnfSection';
import { HrmsPmsSection } from './hrms/HrmsPmsSection';
import { HrmsExpensesLoansSection } from './hrms/HrmsExpensesLoansSection';
import {
  HrmsAssetsSection,
  HrmsHelpdeskSection,
  HrmsLettersSection,
  HrmsOrgChartSection,
  HrmsLeaveAutomationSection
} from './hrms/HrmsOperationsExtrasSection';
import HrmsUsersAccessSection from './hrms/HrmsUsersAccessSection';

const SUBMODULE_GROUPS = [
  { id: 'people', label: 'Overview & Staff', tabs: ['dashboard', 'directory', 'allocation', 'documents', 'onboarding_exit', 'hr_letters', 'org_chart'] },
  { id: 'time', label: 'Time & Leave', tabs: ['attendance', 'absent_report', 'live_tracking', 'leave', 'leave_automation', 'comp_off', 'shifts', 'holidays', 'approvals'] },
  { id: 'payroll', label: 'Payroll & Tax', tabs: ['salary_payslips', 'tax_compliance', 'expenses_loans', 'payroll_export'] },
  { id: 'growth', label: 'Operations & Growth', tabs: ['pms', 'assets', 'helpdesk', 'policies', 'analytics'] },
  { id: 'config', label: 'Settings', tabs: ['settings', 'users_access'] }
];

// Submodules
const SUBMODULES = [
  { id: 'dashboard', label: 'HR Dashboard', icon: TrendingUp },
  { id: 'directory', label: 'Employee Directory', icon: Users },
  { id: 'allocation', label: 'Site & Project Allocation', icon: HardHat },
  { id: 'attendance', label: 'Attendance Management', icon: Clock },
  { id: 'absent_report', label: 'Absent Employee Report', icon: UserX },
  { id: 'live_tracking', label: 'Live Attendance & Tracking', icon: MapPin },
  { id: 'leave', label: 'Leave Management', icon: Calendar },
  { id: 'leave_automation', label: 'Accrual & Workflows', icon: ShieldCheck },
  { id: 'comp_off', label: 'Compensatory Off', icon: Calendar },
  { id: 'shifts', label: 'Shifts & Hours', icon: Briefcase },
  { id: 'holidays', label: 'Holiday Calendar', icon: Award },
  { id: 'approvals', label: 'Approvals Center', icon: CheckCircle2, badgeKey: 'approvals' },
  { id: 'documents', label: 'Employee Documents', icon: FileText },
  { id: 'onboarding_exit', label: 'Onboarding & Exit', icon: ClipboardCheck },
  { id: 'hr_letters', label: 'HR Letters', icon: FileText },
  { id: 'pms', label: 'Performance & OKRs', icon: Award },
  { id: 'expenses_loans', label: 'Expenses & Advances', icon: Receipt },
  { id: 'salary_payslips', label: 'Salary & Payslips', icon: IndianRupee, payrollOnly: true },
  { id: 'tax_compliance', label: 'Tax, PF ECR & F&F', icon: ShieldCheck, payrollOnly: true },
  { id: 'assets', label: 'Company Assets', icon: Laptop },
  { id: 'helpdesk', label: 'HR Helpdesk', icon: LifeBuoy },
  { id: 'org_chart', label: 'Org Chart', icon: Network },
  { id: 'policies', label: 'Policies & Announcements', icon: Bell },
  { id: 'analytics', label: 'Reports & Analytics', icon: Sparkles },
  { id: 'payroll_export', label: 'Payroll Attendance Export', icon: FileSpreadsheet, payrollOnly: true },
  { id: 'settings', label: 'HRMS Settings', icon: Settings },
  { id: 'users_access', label: 'Users & Access', icon: ShieldCheck }
];

export default function HrmsView({ initialTab = 'dashboard', controlledTab, onTabChange, hideTabsBar = false }) {
  const { user, activeRole, projects: rawProjects, companySettings, callRpc } = useAppState();

  const isHR = useMemo(() => {
    if (!user) return false;
    if (!activeRole && isSuperAdmin(user.email)) return true;
    const roles = (activeRole ? [activeRole] : (user.roles || [])).map(r => String(r).toLowerCase().trim());
    return roles.some(r => ['admin', 'director', 'hr', 'hr_admin', 'operations'].includes(r));
  }, [user, activeRole]);

  const canAccessPayroll = useMemo(() => {
    if (!user) return false;
    if (!activeRole && isSuperAdmin(user.email)) return true;
    if (!activeRole && user.permissions && typeof user.permissions.view_payroll === 'boolean') {
      return user.permissions.view_payroll || Boolean(user.permissions.payroll_manage);
    }
    if (hasUserPermission(user, 'view_payroll', activeRole) || hasUserPermission(user, 'payroll_manage', activeRole)) return true;
    if (isHR) return true;
    const roles = (activeRole ? [activeRole] : (user?.roles || [])).map(r => String(r).toLowerCase().trim());
    return roles.some(r => ['finance', 'accountant'].includes(r));
  }, [isHR, user, activeRole]);

  const [internalActiveTab, setInternalActiveTab] = useState(initialTab);
  const activeTab = controlledTab ?? internalActiveTab;
  const setActiveTab = useCallback((tabId) => {
    setInternalActiveTab(tabId);
    if (onTabChange) onTabChange(tabId);
  }, [onTabChange]);
  const [analyticsPayslips, setAnalyticsPayslips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState(null);

  // Projects list
  const projectList = useMemo(() => {
    const set = new Set();
    if (Array.isArray(rawProjects)) {
      rawProjects.forEach(p => {
        const name = typeof p === 'string' ? p : p?.project || p?.name;
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort();
  }, [rawProjects]);

  // Standard + Custom Departments
  const baseDepartments = useMemo(() => [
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
  ], []);

  const [customDepartments, setCustomDepartments] = useState(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = JSON.parse(localStorage.getItem('hrms_custom_departments') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [addingCustomDept, setAddingCustomDept] = useState(false);
  const [customDeptInput, setCustomDeptInput] = useState('');

  const showToast = (msg, type = 'success') => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  // -------------------------------------------------------------
  // Data States
  // -------------------------------------------------------------
  const [dashboardData, setDashboardData] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [approvalsSummary, setApprovalsSummary] = useState({ leaves: [], regularisations: [], compOffs: [], totalPending: 0 });
  const [announcements, setAnnouncements] = useState([]);
  const [hrmsSettings, setHrmsSettings] = useState({});
  const [notificationLogs, setNotificationLogs] = useState([]);
  const [runningReminders, setRunningReminders] = useState(false);
  const [payrollData, setPayrollData] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [leaveStatusFilter, setLeaveStatusFilter] = useState('all');
  const [holidayYear, setHolidayYear] = useState(new Date().getFullYear());
  const [holidayCategoryFilter, setHolidayCategoryFilter] = useState('all');
  const [holidayViewMode, setHolidayViewMode] = useState('table'); // 'table' | 'calendar'
  const getISTDateStr = () => {
    try {
      return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  };
  const [attendanceStartDate, setAttendanceStartDate] = useState(getISTDateStr);
  const [attendanceEndDate, setAttendanceEndDate] = useState(getISTDateStr);
  const [attendanceEmployeeFilter, setAttendanceEmployeeFilter] = useState('all');
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState('all');
  const [absentReportData, setAbsentReportData] = useState(null);
  const [absentReportLoading, setAbsentReportLoading] = useState(false);
  const [absentStartDate, setAbsentStartDate] = useState(getISTDateStr);
  const [absentEndDate, setAbsentEndDate] = useState(getISTDateStr);
  const [absentIncludeWeekOffs, setAbsentIncludeWeekOffs] = useState(false);
  const [absentIncludeHolidays, setAbsentIncludeHolidays] = useState(false);
  const [absentViewMode, setAbsentViewMode] = useState('summary');
  const [hrSelfieModal, setHrSelfieModal] = useState(null);
  const [hrMapModal, setHrMapModal] = useState(null);
  const [payrollMonth, setPayrollMonth] = useState(new Date().getMonth() + 1);
  const [payrollYear, setPayrollYear] = useState(new Date().getFullYear());
  const [payrollCutoffType, setPayrollCutoffType] = useState('calendar');

  // Modals
  const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
  const [employeeModalTab, setEmployeeModalTab] = useState('profile');
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [employeeFormData, setEmployeeFormData] = useState({
    employee_id: '',
    name: '',
    designation: '',
    department: 'Site Operations',
    phone: '',
    email: '',
    photo_url: '',
    date_of_birth: '',
    reporting_manager: '',
    status: 'active',
    primary_project: '',
    joining_date: new Date().toISOString().split('T')[0],
    probation_months: 3,
    employment_type: 'full_time',
    blood_group: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    bank_name: '',
    bank_account_no: '',
    bank_ifsc: '',
    pan_no: '',
    aadhaar_no: '',
    uan_no: '',
    shift_id: 1,
    weekly_off: 'Sunday',
    notice_period_days: 30,
    create_login: true,
    send_invite: true,
    login_roles: ['employee'],
    login_password: 'ChangeMe123!'
  });

  const departmentsList = useMemo(() => {
    const set = new Set(baseDepartments);
    customDepartments.forEach(d => { if (d?.trim()) set.add(d.trim()); });
    employees.forEach(e => { if (e?.department?.trim()) set.add(e.department.trim()); });
    if (employeeFormData?.department?.trim()) set.add(employeeFormData.department.trim());
    return Array.from(set);
  }, [baseDepartments, customDepartments, employees, employeeFormData?.department]);

  const handleAddCustomDepartment = async () => {
    const clean = customDeptInput.trim();
    if (!clean) return;
    setCustomDepartments(prev => {
      const next = prev.includes(clean) ? prev : [...prev, clean];
      try { localStorage.setItem('hrms_custom_departments', JSON.stringify(next)); } catch {}
      return next;
    });
    try { await callRpc('saveHrmsDepartment', { name: clean }); } catch {}
    setEmployeeFormData(prev => ({ ...prev, department: clean }));
    setCustomDeptInput('');
    setAddingCustomDept(false);
    showToast(`Department "${clean}" saved.`);
  };

  useEffect(() => {
    callRpc('listHrmsDepartments', {}).then(res => {
      if (Array.isArray(res) && res.length > 0) {
        setCustomDepartments(prev => {
          const merged = Array.from(new Set([...prev, ...res]));
          try { localStorage.setItem('hrms_custom_departments', JSON.stringify(merged)); } catch {}
          return merged;
        });
      }
    }).catch(() => {});
  }, [callRpc]);

  const [leaveTypeModalOpen, setLeaveTypeModalOpen] = useState(false);
  const [allLeaveTypes, setAllLeaveTypes] = useState([]);
  const [leaveTypeForm, setLeaveTypeForm] = useState({
    code: '',
    name: '',
    default_quota_annual: 12,
    carry_forward_max: 0,
    is_paid: true,
    requires_doc: false,
    is_active: true,
    apply_to_employees: true,
    sync_existing_quota: false,
    isEditing: false
  });
  const [savingLeaveType, setSavingLeaveType] = useState(false);

  const [leaveReviewModalOpen, setLeaveReviewModalOpen] = useState(false);
  const [selectedLeaveReq, setSelectedLeaveReq] = useState(null);
  const [leaveReviewRemarks, setLeaveReviewRemarks] = useState('');
  const [reviewingLeave, setReviewingLeave] = useState(false);
  const [busyApprovalKey, setBusyApprovalKey] = useState('');

  const [applyLeaveModalOpen, setApplyLeaveModalOpen] = useState(false);
  const [leaveFormData, setLeaveFormData] = useState({
    employee_id: '',
    leave_type_code: 'CL',
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date().toISOString().split('T')[0],
    is_half_day: false,
    half_day_type: 'first_half',
    reason: ''
  });

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftFormData, setShiftFormData] = useState({
    name: '',
    code: '',
    start_time: '09:30',
    end_time: '18:30',
    grace_minutes: 15,
    half_day_hours: 4.5,
    full_day_hours: 8.5,
    break_minutes: 60,
    is_overnight: false,
    is_default: false
  });

  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [holidayFormData, setHolidayFormData] = useState({
    title: '',
    date: new Date().toISOString().split('T')[0],
    type: 'national',
    location: 'All',
    description: ''
  });

  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [announcementFormData, setAnnouncementFormData] = useState({
    title: '',
    category: 'announcement',
    content: '',
    target_dept: 'All',
    target_project: 'All',
    is_pinned: false
  });

  const [docUploadModalOpen, setDocUploadModalOpen] = useState(false);
  const [docFormData, setDocFormData] = useState({
    employee_id: '',
    doc_type: 'aadhaar',
    title: '',
    file_url: '',
    notes: ''
  });

  const [lifecycleModalOpen, setLifecycleModalOpen] = useState(false);
  const [lifecycleTarget, setLifecycleTarget] = useState(null);
  const [lifecycleAction, setLifecycleAction] = useState('confirm_probation');
  const [lifecycleNotes, setLifecycleNotes] = useState('');
  const [lifecycleDate, setLifecycleDate] = useState(new Date().toISOString().split('T')[0]);

  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [lockAction, setLockAction] = useState('lock');
  const [lockReason, setLockReason] = useState('');

  // -------------------------------------------------------------
  // Data Loading
  // -------------------------------------------------------------
  const loadDashboard = useCallback(async () => {
    try {
      const res = await callRpc('getHrmsDashboardKPIs');
      if (res) {
        setDashboardData(res);
        if (typeof window !== 'undefined' && res.pendingApprovals) {
          window.dispatchEvent(new CustomEvent('hrms:pending-count', { detail: res.pendingApprovals.total ?? 0 }));
        }
      }
      return res;
    } catch (err) {
      console.error('Failed to load HR dashboard:', err);
      return null;
    }
  }, [callRpc]);

  const loadEmployees = useCallback(async () => {
    try {
      const res = await callRpc('listHrmsEmployees', {
        search: searchQuery,
        department: deptFilter,
        status: statusFilter,
        project: projectFilter
      });
      if (Array.isArray(res)) setEmployees(res);
    } catch (err) {
      console.error('Failed to load employees:', err);
    }
  }, [callRpc, searchQuery, deptFilter, statusFilter, projectFilter]);

  const loadAttendance = useCallback(async () => {
    try {
      const res = await callRpc('getDailyAttendanceRegister', {
        startDate: attendanceStartDate,
        endDate: attendanceEndDate,
        project: projectFilter !== 'all' ? projectFilter : '',
        employeeId: attendanceEmployeeFilter !== 'all' ? attendanceEmployeeFilter : ''
      });
      if (Array.isArray(res)) setAttendanceRecords(res);
    } catch (err) {
      console.error('Failed to load daily attendance:', err);
    }
  }, [callRpc, attendanceStartDate, attendanceEndDate, projectFilter, attendanceEmployeeFilter]);

  const loadAbsentReport = useCallback(async () => {
    setAbsentReportLoading(true);
    try {
      const res = await callRpc('getAbsentEmployeesReport', {
        startDate: absentStartDate,
        endDate: absentEndDate,
        department: deptFilter,
        project: projectFilter,
        employeeId: attendanceEmployeeFilter,
        includeWeekOffs: absentIncludeWeekOffs,
        includeHolidays: absentIncludeHolidays
      });
      if (res) setAbsentReportData(res);
    } catch (err) {
      console.error('Failed to load absent report:', err);
      showToast(err?.message || 'Failed to load absent employee report.', 'error');
    } finally {
      setAbsentReportLoading(false);
    }
  }, [callRpc, absentStartDate, absentEndDate, deptFilter, projectFilter, attendanceEmployeeFilter, absentIncludeWeekOffs, absentIncludeHolidays]);

  const loadLeaveData = useCallback(async () => {
    try {
      const [types, reqs] = await Promise.all([
        callRpc('getLeaveTypes'),
        callRpc('listLeaveRequests', {})
      ]);
      if (Array.isArray(types)) setLeaveTypes(types);
      if (Array.isArray(reqs)) setLeaveRequests(reqs);
    } catch (err) {
      console.error('Failed to load leave data:', err);
    }
  }, [callRpc]);

  const loadShiftsAndHolidays = useCallback(async () => {
    try {
      const [sList, hList] = await Promise.all([
        callRpc('getHrmsShifts'),
        callRpc('getHrmsHolidays', { year: holidayYear, category: holidayCategoryFilter })
      ]);
      if (Array.isArray(sList)) setShifts(sList);
      if (Array.isArray(hList)) setHolidays(hList);
    } catch (err) {
      console.error('Failed to load shifts/holidays:', err);
    }
  }, [callRpc, holidayYear, holidayCategoryFilter]);

  const loadApprovals = useCallback(async () => {
    try {
      const res = await callRpc('getPendingApprovalsSummary');
      if (res) setApprovalsSummary({ compOffs: [], leaves: [], regularisations: [], ...res });
    } catch (err) {
      console.error('Failed to load approvals:', err);
    }
  }, [callRpc]);

  const loadAnnouncementsAndSettings = useCallback(async () => {
    try {
      const [ann, setts, logs] = await Promise.all([
        callRpc('getHrmsAnnouncements'),
        callRpc('getHrmsSettings'),
        isHR ? callRpc('getHrmsNotificationLogs', { limit: 30 }).catch(() => []) : Promise.resolve([])
      ]);
      if (Array.isArray(ann)) setAnnouncements(ann);
      if (setts) setHrmsSettings(setts);
      if (Array.isArray(logs)) setNotificationLogs(logs);
    } catch (err) {
      console.error('Failed to load announcements/settings:', err);
    }
  }, [callRpc, isHR]);

  const loadPayrollExport = useCallback(async () => {
    try {
      const res = await callRpc('getMonthlyPayrollAttendance', {
        month: payrollMonth,
        year: payrollYear,
        cutoff_type: payrollCutoffType,
        project: projectFilter,
        department: deptFilter
      });
      if (res) setPayrollData(res);
    } catch (err) {
      console.error('Failed to load payroll attendance:', err);
    }
  }, [callRpc, payrollMonth, payrollYear, payrollCutoffType, projectFilter, deptFilter]);

  const loadTabSpecificData = useCallback(async (tabId) => {
    if (tabId === 'attendance' || tabId === 'live_tracking') await loadAttendance();
    else if (tabId === 'absent_report') await loadAbsentReport();
    else if (tabId === 'leave') await loadLeaveData();
    else if (tabId === 'analytics') {
      await Promise.all([
        loadLeaveData(),
        canAccessPayroll
          ? (() => {
              const now = new Date();
              return callRpc('listPayslips', { month: now.getMonth() + 1, year: now.getFullYear() })
                .then(slips => { if (Array.isArray(slips)) setAnalyticsPayslips(slips); })
                .catch(() => []);
            })()
          : Promise.resolve()
      ]);
    }
    else if (tabId === 'shifts' || tabId === 'holidays') await loadShiftsAndHolidays();
    else if (tabId === 'policies' || tabId === 'settings') await loadAnnouncementsAndSettings();
    else if (tabId === 'payroll_export') await loadPayrollExport();
  }, [canAccessPayroll, callRpc, loadAttendance, loadAbsentReport, loadLeaveData, loadShiftsAndHolidays, loadAnnouncementsAndSettings, loadPayrollExport]);

  // Manual full refresh handler
  const refreshCurrentTab = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([
        canViewHrmsSubmodule(user, 'dashboard', activeRole) ? loadDashboard() : Promise.resolve(),
        canViewHrmsSubmodule(user, 'directory', activeRole) ? loadEmployees() : Promise.resolve(),
        canViewHrmsSubmodule(user, 'approvals', activeRole) ? loadApprovals() : Promise.resolve(),
        loadTabSpecificData(activeTab)
      ]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, user, activeRole, loadDashboard, loadEmployees, loadApprovals, loadTabSpecificData]);

  const lastSyncRef = useRef(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    lastSyncRef.current = Date.now();
    const onRefresh = () => {
      lastSyncRef.current = Date.now();
      refreshCurrentTab();
    };
    const onForeground = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncRef.current < 15000) return;
      lastSyncRef.current = Date.now();
      refreshCurrentTab();
    };
    window.addEventListener('hrms:refresh', onRefresh);
    window.addEventListener('focus', onForeground);
    document.addEventListener('visibilitychange', onForeground);
    return () => {
      window.removeEventListener('hrms:refresh', onRefresh);
      window.removeEventListener('focus', onForeground);
      document.removeEventListener('visibilitychange', onForeground);
    };
  }, [refreshCurrentTab]);

  // 1. Initial mount load: unblock dashboard numbers immediately once KPIs arrive
  const didMountCoreRef = useRef(false);
  useEffect(() => {
    if (didMountCoreRef.current || !user) return;
    didMountCoreRef.current = true;
    let active = true;
    const canDash = canViewHrmsSubmodule(user, 'dashboard', activeRole);
    const canDir = canViewHrmsSubmodule(user, 'directory', activeRole);
    const canApp = canViewHrmsSubmodule(user, 'approvals', activeRole);
    if (canDash) {
      setLoading(true);
      loadDashboard().finally(() => {
        if (active) setLoading(false);
      });
    } else {
      setLoading(false);
    }
    if (canDir) loadEmployees();
    if (canApp) loadApprovals();
    if (canViewHrmsSubmodule(user, 'settings', activeRole)) {
      callRpc('getHrmsSettings').then(s => { if (s && active) setHrmsSettings(s); }).catch(() => {});
    }
    return () => { active = false; };
  }, [user, activeRole, loadDashboard, loadEmployees, loadApprovals]);

  // 2. Load only active tab's auxiliary data when switching tabs (without wiping/refetching dashboard KPIs)
  useEffect(() => {
    loadTabSpecificData(activeTab);
  }, [activeTab, loadTabSpecificData]);

  // 3. Debounced filter reload for Employee Directory only when search/filters change
  const empFilterMountedRef = useRef(false);
  useEffect(() => {
    if (!empFilterMountedRef.current) {
      empFilterMountedRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      loadEmployees();
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery, deptFilter, statusFilter, projectFilter, loadEmployees]);

  // -------------------------------------------------------------
  // Employee Actions
  // -------------------------------------------------------------
  const getNextEmployeeIdSuggestion = useCallback(() => {
    const prefix = String(hrmsSettings?.employee_id_prefix ?? 'EMP-');
    const padLen = Math.max(1, Math.min(6, Number(hrmsSettings?.employee_id_padding || 3)));
    const configuredNext = Number(hrmsSettings?.employee_id_next_seq || 0);
    let maxExisting = 0;
    employees.forEach(emp => {
      const eid = String(emp.employee_id || '');
      if (prefix && !eid.startsWith(prefix)) return;
      const tail = prefix ? eid.slice(prefix.length) : eid;
      if (/^\d+$/.test(tail)) {
        const n = Number(tail);
        if (n > maxExisting) maxExisting = n;
      }
    });
    const nextNum = Math.max(1, configuredNext, maxExisting + 1);
    return `${prefix}${String(nextNum).padStart(padLen, '0')}`;
  }, [hrmsSettings?.employee_id_prefix, hrmsSettings?.employee_id_next_seq, hrmsSettings?.employee_id_padding, employees]);

  const handleOpenAddEmployee = () => {
    setEditingEmployee(null);
    setEmployeeFormData({
      employee_id: getNextEmployeeIdSuggestion(),
      previous_employee_id: '',
      name: '',
      designation: 'Site Engineer',
      department: 'Site Operations',
      phone: '',
      email: '',
      photo_url: '',
      date_of_birth: '',
      reporting_manager: user?.email || '',
      status: 'active',
      primary_project: projectList[0] || '',
      joining_date: new Date().toISOString().split('T')[0],
      probation_months: 3,
      employment_type: 'full_time',
      blood_group: '',
      emergency_contact_name: '',
      emergency_contact_phone: '',
      bank_name: '',
      bank_account_no: '',
      bank_ifsc: '',
      pan_no: '',
      aadhaar_no: '',
      uan_no: '',
      shift_id: shifts[0]?.id || 1,
      weekly_off: 'Sunday',
      notice_period_days: 30,
      create_login: true,
      send_invite: true,
      login_roles: ['employee'],
      login_password: 'ChangeMe123!'
    });
    setEmployeeModalTab('profile');
    setEmployeeModalOpen(true);
  };

  const handleOpenEditEmployee = (emp) => {
    setEditingEmployee(emp);
    setEmployeeModalTab('profile');
    let parsedPortalRoles = ['employee'];
    if (emp.portal_roles) {
      try {
        const arr = typeof emp.portal_roles === 'string' ? JSON.parse(emp.portal_roles) : emp.portal_roles;
        if (Array.isArray(arr) && arr.length) parsedPortalRoles = arr;
      } catch {}
    }
    setEmployeeFormData({
      employee_id: emp.employee_id,
      previous_employee_id: emp.employee_id,
      name: emp.name,
      designation: emp.designation || '',
      department: emp.department || 'Operations',
      phone: emp.phone || '',
      email: emp.email || '',
      photo_url: emp.photo_url || '',
      date_of_birth: emp.date_of_birth || '',
      reporting_manager: emp.reporting_manager || '',
      status: emp.status || 'active',
      primary_project: emp.primary_project || '',
      joining_date: emp.joining_date || '',
      probation_months: emp.probation_months ?? 3,
      employment_type: emp.employment_type || 'full_time',
      blood_group: emp.blood_group || '',
      emergency_contact_name: emp.emergency_contact_name || '',
      emergency_contact_phone: emp.emergency_contact_phone || '',
      bank_name: emp.bank_name || '',
      bank_account_no: emp.bank_account_no || '',
      bank_ifsc: emp.bank_ifsc || '',
      pan_no: emp.pan_no || '',
      aadhaar_no: emp.aadhaar_no || '',
      uan_no: emp.uan_no || '',
      shift_id: emp.shift_id || 1,
      weekly_off: emp.weekly_off || 'Sunday',
      notice_period_days: emp.notice_period_days || 30,
      create_login: false,
      send_invite: false,
      login_roles: parsedPortalRoles,
      login_password: ''
    });
    setEmployeeModalOpen(true);
  };

  const handleEmployeePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (JPG, PNG, WebP).', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Photo size must be under 5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEmployeeFormData(prev => ({ ...prev, photo_url: reader.result }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendEmployeeInvite = async () => {
    const cleanEmail = (employeeFormData.email || '').trim();
    if (!cleanEmail) {
      showToast('Please enter the employee email address before sending an invite.', 'error');
      return;
    }
    setSendingInvite(true);
    try {
      const res = await callRpc('saveHrmsEmployee', {
        ...employeeFormData,
        create_login: true,
        send_invite: true
      });
      if (res?.inviteEmailSent) {
        showToast(`Portal invitation email sent to ${cleanEmail}.`);
      } else if (res?.inviteError) {
        showToast(`Portal login updated, but invitation email failed: ${res.inviteError}`, 'error');
      } else {
        showToast(`Portal invite prepared for ${cleanEmail}.`);
      }
      loadEmployees();
    } catch (err) {
      showToast(`Failed to send invite: ${err.message}`, 'error');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    if (!String(employeeFormData.employee_id || '').trim() || !String(employeeFormData.name || '').trim()) {
      setEmployeeModalTab('profile');
      showToast('Employee ID and Full Name are required.', 'error');
      return;
    }
    if (!String(employeeFormData.designation || '').trim()) {
      setEmployeeModalTab('job');
      showToast('Designation is required.', 'error');
      return;
    }
    try {
      const res = await callRpc('saveHrmsEmployee', employeeFormData);
      if (res?.inviteEmailSent) {
        showToast(`Employee ${employeeFormData.name} saved & invitation email sent.`);
      } else if (res?.inviteError) {
        showToast(`Employee saved, but invitation email failed: ${res.inviteError}`, 'error');
      } else {
        showToast(`Employee ${employeeFormData.name} saved successfully.`);
      }
      setEmployeeModalOpen(false);
      loadEmployees();
      loadDashboard();
    } catch (err) {
      showToast(`Failed to save employee: ${err.message}`, 'error');
    }
  };

  const handleDeleteEmployee = (emp) => {
    if (!emp?.employee_id) return;
    setConfirmDialog({
      title: 'Delete Employee',
      message: `Permanently delete employee ${emp.name} (${emp.employee_id}) and all associated HRMS records? This cannot be undone.`,
      confirmLabel: 'Delete Employee',
      onConfirm: async () => {
        try {
          await callRpc('deleteHrmsEmployee', { employee_id: emp.employee_id });
          showToast(`Employee ${emp.name} deleted.`);
          await Promise.all([loadEmployees(), loadDashboard(), loadApprovals()]);
        } catch (err) {
          showToast(`Failed to delete employee: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleOpenLeaveTypeConfig = async () => {
    try {
      const list = await callRpc('getLeaveTypes', { includeInactive: true });
      if (Array.isArray(list)) setAllLeaveTypes(list);
    } catch {}
    setLeaveTypeForm({
      code: '', name: '', default_quota_annual: 12, carry_forward_max: 0,
      is_paid: true, requires_doc: false, is_active: true,
      apply_to_employees: true, sync_existing_quota: false, isEditing: false
    });
    setLeaveTypeModalOpen(true);
  };

  const handleSaveLeaveType = async (e) => {
    e.preventDefault();
    if (savingLeaveType) return;
    setSavingLeaveType(true);
    try {
      const res = await callRpc('saveLeaveType', leaveTypeForm);
      showToast(
        `Leave type ${res?.code || leaveTypeForm.code} saved`
        + (res?.appliedCount ? ` and applied to ${res.appliedCount} active employee(s).` : '.')
      );
      const list = await callRpc('getLeaveTypes', { includeInactive: true });
      if (Array.isArray(list)) setAllLeaveTypes(list);
      await loadLeaveData();
      setLeaveTypeForm({
        code: '', name: '', default_quota_annual: 12, carry_forward_max: 0,
        is_paid: true, requires_doc: false, is_active: true,
        apply_to_employees: true, sync_existing_quota: false, isEditing: false
      });
    } catch (err) {
      showToast(`Failed to save leave type: ${err.message}`, 'error');
    } finally {
      setSavingLeaveType(false);
    }
  };

  const handleOpenLifecycle = (emp, action) => {
    setLifecycleTarget(emp);
    setLifecycleAction(action);
    setLifecycleNotes('');
    setLifecycleDate(new Date().toISOString().split('T')[0]);
    setLifecycleModalOpen(true);
  };

  const handleSubmitLifecycle = async () => {
    if (!lifecycleTarget) return;
    try {
      await callRpc('updateEmployeeLifecycle', {
        employee_id: lifecycleTarget.employee_id,
        action: lifecycleAction,
        date: lifecycleDate,
        reason: lifecycleNotes,
        notes: lifecycleNotes,
        confirmation_date: lifecycleDate
      });
      showToast(`Lifecycle status updated for ${lifecycleTarget.name}.`);
      setLifecycleModalOpen(false);
      loadEmployees();
    } catch (err) {
      showToast(`Lifecycle update failed: ${err.message}`, 'error');
    }
  };

  // -------------------------------------------------------------
  // Leave Actions
  // -------------------------------------------------------------
  const handleOpenReviewLeave = (req) => {
    setSelectedLeaveReq(req);
    setLeaveReviewRemarks('');
    setLeaveReviewModalOpen(true);
  };

  const notifyApprovalsUpdated = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('hrms:approvals-updated'));
    }
  };

  const handleSubmitLeaveReview = async (action) => {
    if (!selectedLeaveReq || reviewingLeave) return;
    setReviewingLeave(true);
    try {
      const res = await callRpc('reviewLeaveRequest', {
        request_id: selectedLeaveReq.id,
        action,
        remarks: leaveReviewRemarks
      });
      const msg = res?.status === 'pending_l2'
        ? 'Approved Level 1 — escalated to HR for final approval.'
        : `Leave request ${action === 'approve' ? 'approved' : 'rejected'} successfully.`;
      showToast(msg);
      setLeaveReviewModalOpen(false);
      await Promise.all([loadLeaveData(), loadApprovals(), loadDashboard()]);
      notifyApprovalsUpdated();
    } catch (err) {
      showToast(`Review failed: ${err.message}`, 'error');
    } finally {
      setReviewingLeave(false);
    }
  };

  const handleQuickLeaveAction = async (req, action) => {
    if (!req?.id || busyApprovalKey) return;
    let remarks = '';
    if (action === 'reject') {
      const input = window.prompt(`Optional reason to reject ${req.employee_name || req.employee_id}'s leave:`);
      if (input === null) return;
      remarks = input;
    }
    const lockKey = `leave-${req.id}`;
    setBusyApprovalKey(lockKey);
    try {
      const res = await callRpc('reviewLeaveRequest', {
        request_id: req.id,
        action,
        remarks
      });
      const msg = res?.status === 'pending_l2'
        ? 'Approved Level 1 — escalated to HR for final approval.'
        : `Leave request ${action === 'approve' ? 'approved' : 'rejected'} successfully.`;
      showToast(msg);
      await Promise.all([loadLeaveData(), loadApprovals(), loadDashboard()]);
      notifyApprovalsUpdated();
    } catch (err) {
      showToast(`Review failed: ${err.message}`, 'error');
    } finally {
      setBusyApprovalKey('');
    }
  };

  const handleApplyLeave = async (e) => {
    e.preventDefault();
    try {
      await callRpc('applyLeave', leaveFormData);
      showToast('Leave request submitted successfully.');
      setApplyLeaveModalOpen(false);
      loadLeaveData();
      loadApprovals();
    } catch (err) {
      showToast(`Application failed: ${err.message}`, 'error');
    }
  };

  // -------------------------------------------------------------
  // Attendance Locking & Export Actions
  // -------------------------------------------------------------
  const handleTogglePayrollLock = async () => {
    try {
      await callRpc('lockMonthlyAttendance', {
        month: payrollMonth,
        year: payrollYear,
        action: lockAction,
        cutoff_type: payrollCutoffType,
        reason: lockReason,
        notes: lockReason
      });
      showToast(`Attendance for ${payrollMonth}/${payrollYear} ${lockAction}ed successfully.`);
      setLockConfirmOpen(false);
      loadPayrollExport();
    } catch (err) {
      showToast(`Lock/Unlock action failed: ${err.message}`, 'error');
    }
  };

  const handleExportPayrollExcel = () => {
    if (!payrollData || !payrollData.summary || !payrollData.summary.length) {
      showToast('No payroll attendance data available to export.', 'error');
      return;
    }

    const monthName = new Date(payrollYear, payrollMonth - 1).toLocaleString('default', { month: 'long' });
    const filename = `PTS_Payroll_Attendance_${monthName}_${payrollYear}`;

    // Sheet 1: Monthly Summary Master
    const summaryColumns = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Employee Name', key: 'name' },
      { label: 'Department', key: 'department' },
      { label: 'Designation', key: 'designation' },
      { label: 'Project / Site', key: 'project' },
      { label: 'Calendar Days', key: 'calendar_days' },
      { label: 'Eligible Days', key: 'eligible_days' },
      { label: 'Present Days', key: 'present_days' },
      { label: 'Half Days', key: 'half_days' },
      { label: 'Paid Leave', key: 'paid_leave_days' },
      { label: 'Unpaid Leave (LOP)', key: 'unpaid_leave_days' },
      { label: 'Weekly Offs', key: 'weekly_off_days' },
      { label: 'Paid Holidays', key: 'paid_holiday_days' },
      { label: 'Absent Days', key: 'absent_days' },
      { label: 'Late Arrivals', key: 'late_arrivals' },
      { label: 'Early Departures', key: 'early_departures' },
      { label: 'Overtime Hours', key: 'overtime_hours' },
      { label: 'PAYABLE DAYS', key: 'payable_days' },
      { label: 'Exceptions', key: 'exceptions_count' },
      { label: 'Bank Name', key: 'bank_name' },
      { label: 'Bank Account No', key: 'bank_account_no' },
      { label: 'Bank IFSC', key: 'bank_ifsc' },
      { label: 'PAN No', key: 'pan_no' }
    ];

    // Sheet 2: Daily Attendance Matrix
    const matrixColumns = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Employee Name', key: 'name' },
      { label: 'Department', key: 'department' },
      { label: 'Project', key: 'project' }
    ];
    (payrollData.dateList || []).forEach(dt => {
      const dayNum = dt.split('-')[2];
      matrixColumns.push({
        label: dayNum,
        key: `day_${dt}`,
        formatter: (val, row) => payrollData.dailyMatrix?.[row.employee_id]?.[dt]?.code || 'A'
      });
    });

    // Sheet 3: Overtime & Exceptions Log
    const exceptionColumns = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Name', key: 'name' },
      { label: 'Project', key: 'project' },
      { label: 'Late Arrivals', key: 'late_arrivals' },
      { label: 'Early Departures', key: 'early_departures' },
      { label: 'Overtime Hours', key: 'overtime_hours' },
      { label: 'Pending Exceptions', key: 'exceptions_count' }
    ];
    const exceptionRows = payrollData.summary.filter(r => r.overtime_hours > 0 || r.exceptions_count > 0 || r.late_arrivals > 0);

    const sheets = [
      {
        sheetName: 'Payroll Master Summary',
        columns: summaryColumns,
        rows: payrollData.summary
      },
      {
        sheetName: 'Daily Attendance Matrix',
        columns: matrixColumns,
        rows: payrollData.summary
      },
      {
        sheetName: 'Overtime & Exceptions',
        columns: exceptionColumns,
        rows: exceptionRows
      }
    ];

    exportToMultiSheetExcel(filename, sheets);
    showToast('Multi-sheet Payroll Attendance Excel generated.');
  };

  const handleExportPayrollCSV = () => {
    if (!payrollData || !payrollData.summary) return;
    const monthName = new Date(payrollYear, payrollMonth - 1).toLocaleString('default', { month: 'long' });
    const filename = `Payroll_Attendance_Summary_${monthName}_${payrollYear}.csv`;
    const summaryColumns = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Employee Name', key: 'name' },
      { label: 'Department', key: 'department' },
      { label: 'Designation', key: 'designation' },
      { label: 'Project', key: 'project' },
      { label: 'Calendar Days', key: 'calendar_days' },
      { label: 'Eligible Days', key: 'eligible_days' },
      { label: 'Present Days', key: 'present_days' },
      { label: 'Half Days', key: 'half_days' },
      { label: 'Paid Leave', key: 'paid_leave_days' },
      { label: 'Unpaid Leave (LOP)', key: 'unpaid_leave_days' },
      { label: 'Weekly Offs', key: 'weekly_off_days' },
      { label: 'Paid Holidays', key: 'paid_holiday_days' },
      { label: 'Absent Days', key: 'absent_days' },
      { label: 'Late Arrivals', key: 'late_arrivals' },
      { label: 'Early Departures', key: 'early_departures' },
      { label: 'Overtime Hours', key: 'overtime_hours' },
      { label: 'Payable Days', key: 'payable_days' },
      { label: 'Exceptions', key: 'exceptions_count' }
    ];
    exportToCSV(filename, summaryColumns, payrollData.summary);
  };

  // -------------------------------------------------------------
  // Filtered Lists
  // -------------------------------------------------------------
  const filteredEmployees = useMemo(() => {
    return employees.filter(e => {
      const matchSearch = !searchQuery || 
        e.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        e.employee_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (e.email && e.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (e.designation && e.designation.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchDept = deptFilter === 'all' || e.department === deptFilter;
      const empSt = String(e.status || 'active').toLowerCase();
      const empExit = String(e.exit_status || 'active').toLowerCase();
      const matchStatus = statusFilter === 'all'
        || (statusFilter === 'on_notice' ? (empSt === 'on_notice' || empExit === 'on_notice')
          : statusFilter === 'inactive' ? (empSt === 'inactive' || empExit === 'relieved')
          : statusFilter === 'terminated' ? (empSt === 'terminated' || empExit === 'terminated')
          : e.status === statusFilter);
      const matchProj = projectFilter === 'all' || e.primary_project === projectFilter;
      return matchSearch && matchDept && matchStatus && matchProj;
    });
  }, [employees, searchQuery, deptFilter, statusFilter, projectFilter]);

  const filteredAttendanceRecords = useMemo(() => {
    return attendanceRecords.filter(rec => {
      if (attendanceStatusFilter === 'all') return true;
      if (attendanceStatusFilter === 'missing_punch_out') return Boolean(rec.punch_in_time && !rec.punch_out_time);
      if (attendanceStatusFilter === 'flagged') return Boolean(rec.is_flagged);
      return rec.status === attendanceStatusFilter;
    });
  }, [attendanceRecords, attendanceStatusFilter]);

  // -------------------------------------------------------------
  // Render
  // -------------------------------------------------------------
  const visibleTabs = useMemo(
    () => SUBMODULES.filter(t => canViewHrmsSubmodule(user, t.id, activeRole) && (!t.payrollOnly || canAccessPayroll)),
    [user, activeRole, canAccessPayroll]
  );

  useEffect(() => {
    if (!user || visibleTabs.length === 0) return;
    if (!visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [user, visibleTabs, activeTab, setActiveTab]);

  if (user && visibleTabs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-96 text-center gap-3 p-6">
        <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center">
          <Lock className="w-6 h-6 text-red-500" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">Access Restricted</h2>
          <p className="text-xs text-muted-foreground mt-1">
            HRMS Management is restricted to HR, Finance, and Operations managers. Please use My Attendance for employee self-service.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-full bg-background">
      {/* Toast */}
      {toastMessage && (
        <div className={`fixed top-4 right-4 z-[100] px-4 py-3 rounded-lg shadow-xl text-xs font-medium flex items-center gap-2 border ${
          toastMessage.type === 'error'
            ? 'bg-destructive text-destructive-foreground border-destructive/40'
            : 'bg-primary text-primary-foreground border-primary/40'
        }`}>
          {toastMessage.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{toastMessage.msg}</span>
        </div>
      )}

      {/* Top Header: rendered in embedded PTS mode only; Standalone /hrms uses its own unified header */}
      {!hideTabsBar && (
        <div className="border-b border-border bg-card px-3 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-foreground">HRMS &amp; Workforce</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              People directory, attendance, leave management, payroll &amp; compliance
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={refreshCurrentTab} disabled={loading} className="gap-1.5 text-xs h-8">
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
              Refresh
            </Button>

            {isHR && (
              <Button size="sm" onClick={handleOpenAddEmployee} className="gap-1.5 text-xs h-8 shadow-xs">
                <UserPlus className="w-3.5 h-3.5" />
                Add Employee
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Grouped Submodule Navigation Tabs */}
      {!hideTabsBar && (() => {
        const visibleSet = new Set(visibleTabs.map(t => t.id));
        const activeGroup = SUBMODULE_GROUPS.find(g => g.tabs.includes(activeTab)) || SUBMODULE_GROUPS[0];
        const groupTabs = visibleTabs.filter(t => activeGroup.tabs.includes(t.id));

        return (
          <div className="border-b border-border bg-card">
            {/* Category Tabs (Clean Architectural Underline Bar) */}
            <div className="px-3 sm:px-6 flex items-center gap-4 sm:gap-5 overflow-x-auto scrollbar-none border-b border-border/60">
              {SUBMODULE_GROUPS.filter(g => g.tabs.some(tid => visibleSet.has(tid))).map(g => {
                const isGroupActive = activeGroup.id === g.id;
                const groupBadge = g.tabs.includes('approvals') ? approvalsSummary.totalPending : 0;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      const firstTab = g.tabs.find(tid => visibleSet.has(tid));
                      if (firstTab && !g.tabs.includes(activeTab)) setActiveTab(firstTab);
                    }}
                    className={cn(
                      'py-2.5 text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 border-b-2 -mb-px cursor-pointer',
                      isGroupActive
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <span>{g.label}</span>
                    {groupBadge > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/15 text-primary">
                        {groupBadge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {/* Active Group Submodules */}
            <div className="px-3 sm:px-6 py-2 bg-muted/20 flex items-center gap-1 overflow-x-auto scrollbar-none">
              {groupTabs.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const badgeCount = tab.badgeKey === 'approvals' ? approvalsSummary.totalPending : 0;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-all cursor-pointer',
                      isActive
                        ? 'bg-background text-foreground shadow-xs font-semibold border border-border'
                        : 'text-muted-foreground hover:text-foreground hover:bg-background/60'
                    )}
                  >
                    <Icon className={cn('w-3.5 h-3.5', isActive ? 'text-primary' : 'text-muted-foreground')} />
                    <span>{tab.label}</span>
                    {badgeCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/15 text-primary">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Main Workspace */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 space-y-4 sm:space-y-6">

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 1: HR DASHBOARD */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3.5">
              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-primary/50 transition-colors"
                onClick={() => { setStatusFilter('all'); setDeptFilter('all'); setProjectFilter('all'); setActiveTab('directory'); }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Workforce</span>
                  <div className="text-2xl font-bold mt-1 text-foreground">{dashboardData?.workforce?.total ?? 0}</div>
                  <span className="text-[10px] text-emerald-500 font-medium block">
                    {dashboardData?.workforce?.active ?? 0} Active · {(dashboardData?.workforce?.inactive ?? 0) + (dashboardData?.workforce?.terminated ?? 0)} Inactive/Exit
                  </span>
                </CardContent>
              </Card>

              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-emerald-500/50 transition-colors"
                onClick={() => {
                  const todayStr = getISTDateStr();
                  setAttendanceStartDate(todayStr);
                  setAttendanceEndDate(todayStr);
                  setAttendanceEmployeeFilter('all');
                  setProjectFilter('all');
                  setAttendanceStatusFilter('present');
                  setActiveTab('attendance');
                }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Present Today</span>
                  <div className="text-2xl font-bold mt-1 text-emerald-500">{dashboardData?.workforce?.presentToday ?? 0}</div>
                  <span className="text-[11px] text-muted-foreground">
                    +{dashboardData?.workforce?.halfDayToday ?? 0} Half-day
                  </span>
                </CardContent>
              </Card>

              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-rose-500/50 transition-colors"
                onClick={() => {
                  const todayStr = getISTDateStr();
                  setAbsentStartDate(todayStr);
                  setAbsentEndDate(todayStr);
                  setDeptFilter('all');
                  setProjectFilter('all');
                  setAttendanceEmployeeFilter('all');
                  setActiveTab('absent_report');
                }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Absent Today</span>
                  <div className="text-2xl font-bold mt-1 text-rose-500">{dashboardData?.workforce?.absentToday ?? 0}</div>
                  <span className="text-[11px] text-muted-foreground">
                    {dashboardData?.holidayToday ? `Holiday: ${dashboardData.holidayToday.title}` : 'Unscheduled'}
                  </span>
                </CardContent>
              </Card>

              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-amber-500/50 transition-colors"
                onClick={() => { setLeaveStatusFilter('approved'); setActiveTab('leave'); }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">On Leave Today</span>
                  <div className="text-2xl font-bold mt-1 text-amber-500">{dashboardData?.workforce?.onLeaveToday ?? 0}</div>
                  <span className="text-[10px] text-muted-foreground block">
                    YTD: {dashboardData?.leaveStats?.approved ?? 0} Approved · {dashboardData?.leaveStats?.pending ?? 0} Pending
                  </span>
                </CardContent>
              </Card>

              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-primary/50 transition-colors"
                onClick={() => {
                  const todayStr = getISTDateStr();
                  setAttendanceStartDate(todayStr);
                  setAttendanceEndDate(todayStr);
                  setAttendanceEmployeeFilter('all');
                  setProjectFilter('all');
                  setAttendanceStatusFilter('all');
                  setActiveTab('attendance');
                }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Attendance Rate</span>
                  <div className="text-2xl font-bold mt-1 text-primary">{dashboardData?.workforce?.attendancePercentage ?? 0}%</div>
                  <span className="text-[11px] text-muted-foreground">Daily Compliance</span>
                </CardContent>
              </Card>

              <Card
                className="bg-card border-border shadow-xs cursor-pointer hover:border-amber-500/50 transition-colors"
                onClick={() => {
                  const todayStr = getISTDateStr();
                  setAttendanceStartDate(todayStr);
                  setAttendanceEndDate(todayStr);
                  setAttendanceEmployeeFilter('all');
                  setProjectFilter('all');
                  setAttendanceStatusFilter('missing_punch_out');
                  setActiveTab('attendance');
                }}
              >
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Missing Punch-out</span>
                  <div className="text-2xl font-bold mt-1 text-amber-400">{dashboardData?.workforce?.missingPunchOutToday ?? 0}</div>
                  <span className="text-[11px] text-muted-foreground">Open shifts today</span>
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs cursor-pointer hover:border-primary/40 transition-colors" onClick={() => setActiveTab('approvals')}>
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Pending Approvals</span>
                  <div className="text-2xl font-bold mt-1 text-purple-400">{dashboardData?.pendingApprovals?.total ?? 0}</div>
                  <span className="text-[10px] text-muted-foreground block">
                    {dashboardData?.pendingApprovals?.leave ?? 0} Lv · {dashboardData?.pendingApprovals?.compOff ?? 0} CO · {dashboardData?.pendingApprovals?.regularisation ?? 0} Reg
                  </span>
                </CardContent>
              </Card>
            </div>

            {/* Workforce Classification & Leave Stats Summary */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div
                className="p-3 rounded-lg border border-border bg-card flex items-center justify-between cursor-pointer hover:border-emerald-500/50 transition-colors"
                onClick={() => { setStatusFilter('active'); setDeptFilter('all'); setProjectFilter('all'); setActiveTab('directory'); }}
              >
                <span className="text-muted-foreground">Strictly Active</span>
                <span className="font-bold text-emerald-500">{dashboardData?.workforce?.strictlyActive ?? 0}</span>
              </div>
              <div
                className="p-3 rounded-lg border border-border bg-card flex items-center justify-between cursor-pointer hover:border-purple-500/50 transition-colors"
                onClick={() => { setStatusFilter('on_notice'); setDeptFilter('all'); setProjectFilter('all'); setActiveTab('directory'); }}
              >
                <span className="text-muted-foreground">On Notice</span>
                <span className="font-bold text-purple-500">{dashboardData?.workforce?.onNotice ?? 0}</span>
              </div>
              <div
                className="p-3 rounded-lg border border-border bg-card flex items-center justify-between cursor-pointer hover:border-slate-500/50 transition-colors"
                onClick={() => { setStatusFilter('inactive'); setDeptFilter('all'); setProjectFilter('all'); setActiveTab('directory'); }}
              >
                <span className="text-muted-foreground">Inactive / Relieved</span>
                <span className="font-bold text-slate-500">{dashboardData?.workforce?.inactive ?? 0}</span>
              </div>
              <div
                className="p-3 rounded-lg border border-border bg-card flex items-center justify-between cursor-pointer hover:border-rose-500/50 transition-colors"
                onClick={() => { setStatusFilter('terminated'); setDeptFilter('all'); setProjectFilter('all'); setActiveTab('directory'); }}
              >
                <span className="text-muted-foreground">Terminated</span>
                <span className="font-bold text-rose-500">{dashboardData?.workforce?.terminated ?? 0}</span>
              </div>
              <div
                className="p-3 rounded-lg border border-border bg-card flex items-center justify-between cursor-pointer hover:border-amber-500/50 transition-colors"
                onClick={() => setActiveTab('onboarding_exit')}
              >
                <span className="text-muted-foreground">Onboarding Pending</span>
                <span className="font-bold text-amber-500">{dashboardData?.workforce?.onboardingPending ?? 0}</span>
              </div>
            </div>

            {/* Birthdays & Upcoming Holidays Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Cake className="w-4 h-4 text-pink-500" />
                    Upcoming Employee Birthdays (Next 30 Days)
                  </CardTitle>
                  <Badge variant="outline" className="text-[10px]">
                    {dashboardData?.upcomingBirthdays?.length ?? 0} Upcoming
                  </Badge>
                </CardHeader>
                <CardContent className="p-4">
                  {(!dashboardData?.upcomingBirthdays || dashboardData.upcomingBirthdays.length === 0) ? (
                    <p className="text-xs text-muted-foreground text-center py-3">
                      No upcoming birthdays in the next 30 days (add Date of Birth in Employee Directory).
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {dashboardData.upcomingBirthdays.map(b => (
                        <div key={b.employee_id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border text-xs">
                          <div>
                            <div className="font-bold text-foreground">{b.name}</div>
                            <div className="text-[11px] text-muted-foreground">{b.department} · {b.designation}</div>
                          </div>
                          <div className="text-right">
                            <Badge variant="outline" className={cn(
                              'text-[10px] font-bold',
                              b.is_today ? 'text-pink-500 border-pink-500/40 bg-pink-500/10' : 'text-foreground'
                            )}>
                              {b.is_today ? 'Today!' : `In ${b.days_away}d (${b.date_of_birth})`}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-500" />
                    Upcoming Company Holidays
                  </CardTitle>
                  <Button variant="ghost" size="sm" onClick={() => setActiveTab('holidays')} className="text-xs h-7">
                    Full Calendar &rarr;
                  </Button>
                </CardHeader>
                <CardContent className="p-4">
                  {(!dashboardData?.upcomingHolidays || dashboardData.upcomingHolidays.length === 0) ? (
                    <p className="text-xs text-muted-foreground text-center py-3">
                      No remaining holidays scheduled this year.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {dashboardData.upcomingHolidays.map(h => (
                        <div key={h.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border text-xs">
                          <div>
                            <div className="font-bold text-foreground">{h.title}</div>
                            <div className="text-[11px] text-muted-foreground capitalize">{h.type} · {h.location || 'All'}</div>
                          </div>
                          <span className="font-mono font-semibold text-primary">{h.date}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Quick Actions & Pinned Announcements */}
            {dashboardData?.recentAnnouncements && dashboardData.recentAnnouncements.length > 0 && (
              <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 flex items-start gap-3">
                <Bell className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-primary">Company Notice</span>
                    <span className="text-xs font-semibold text-foreground">{dashboardData.recentAnnouncements[0].title}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                    {dashboardData.recentAnnouncements[0].content}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setActiveTab('policies')} className="text-xs text-primary">
                  View All Notices
                </Button>
              </div>
            )}

            {/* Site & Department Deployment Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Site Breakdown */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 sm:p-5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <HardHat className="w-4 h-4 text-primary" />
                    Site-Wise Manpower Deployment
                  </CardTitle>
                  <Button variant="ghost" size="sm" onClick={() => setActiveTab('allocation')} className="text-xs">
                    Manage Allocation
                  </Button>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Project / Site</TableHead>
                        <TableHead className="text-xs text-right">Allocated</TableHead>
                        <TableHead className="text-xs text-right">Present Today</TableHead>
                        <TableHead className="text-xs text-right">Attendance %</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(!dashboardData?.siteBreakdown || dashboardData.siteBreakdown.length === 0) ? (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">
                            No site allocations found.
                          </TableCell>
                        </TableRow>
                      ) : (
                        dashboardData.siteBreakdown.map((s, idx) => {
                          const pct = s.allocated > 0 ? Math.round((s.present / s.allocated) * 100) : 0;
                          return (
                            <TableRow
                              key={idx}
                              className="cursor-pointer hover:bg-muted/40"
                              onClick={() => {
                                const todayStr = getISTDateStr();
                                setProjectFilter(s.project);
                                setAttendanceStartDate(todayStr);
                                setAttendanceEndDate(todayStr);
                                setAttendanceStatusFilter('all');
                                setActiveTab('attendance');
                              }}
                            >
                              <TableCell className="text-xs font-medium text-foreground">{s.project}</TableCell>
                              <TableCell className="text-xs text-right">{s.allocated}</TableCell>
                              <TableCell className="text-xs text-right text-emerald-500 font-semibold">{s.present}</TableCell>
                              <TableCell className="text-xs text-right">
                                <Badge variant="outline" className={cn(
                                  'text-[10px] font-bold',
                                  pct >= 80 ? 'text-emerald-500 border-emerald-500/30' : 'text-amber-500 border-amber-500/30'
                                )}>
                                  {pct}%
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* Department Breakdown */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 sm:p-5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-primary" />
                    Department Workforce Distribution
                  </CardTitle>
                  <Button variant="ghost" size="sm" onClick={() => setActiveTab('directory')} className="text-xs">
                    View Directory
                  </Button>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Department</TableHead>
                        <TableHead className="text-xs text-right">Headcount</TableHead>
                        <TableHead className="text-xs text-right">Share %</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(!dashboardData?.deptBreakdown || dashboardData.deptBreakdown.length === 0) ? (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center py-6 text-xs text-muted-foreground">
                            No department data found.
                          </TableCell>
                        </TableRow>
                      ) : (
                        dashboardData.deptBreakdown.map((d, idx) => {
                          const total = dashboardData.workforce?.active || 1;
                          const pct = Math.round((d.total_count / total) * 100);
                          return (
                            <TableRow
                              key={idx}
                              className="cursor-pointer hover:bg-muted/40"
                              onClick={() => {
                                setDeptFilter(d.department);
                                setStatusFilter('all');
                                setProjectFilter('all');
                                setActiveTab('directory');
                              }}
                            >
                              <TableCell className="text-xs font-medium text-foreground">{d.department}</TableCell>
                              <TableCell className="text-xs text-right font-semibold">{d.total_count}</TableCell>
                              <TableCell className="text-xs text-right text-muted-foreground">{pct}%</TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 2: EMPLOYEE DIRECTORY */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'directory' && (
          <div className="space-y-4">
            {/* Filter Bar */}
            <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2 flex-1 max-w-3xl">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    placeholder="Search by ID, name, email, designation..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9 text-xs"
                  />
                </div>

                <Select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="h-9 text-xs w-40">
                  <option value="all">All Departments</option>
                  {departmentsList.map(d => <option key={d} value={d}>{d}</option>)}
                </Select>

                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 text-xs w-36">
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="on_leave">On Leave</option>
                  <option value="on_notice">On Notice</option>
                  <option value="inactive">Inactive / Relieved</option>
                  <option value="terminated">Terminated</option>
                </Select>

                <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="h-9 text-xs w-36">
                  <option value="all">All Projects</option>
                  {projectList.map(p => <option key={p} value={p}>{p}</option>)}
                </Select>
              </div>

              <div className="flex items-center gap-2">
                {isHR && hideTabsBar && (
                  <Button size="sm" onClick={handleOpenAddEmployee} className="gap-1.5 text-xs h-9 shadow-xs">
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Employee
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const cols = [
                      { label: 'Employee ID', key: 'employee_id' },
                      { label: 'Name', key: 'name' },
                      { label: 'Department', key: 'department' },
                      { label: 'Designation', key: 'designation' },
                      { label: 'Primary Project', key: 'primary_project' },
                      { label: 'Phone', key: 'phone' },
                      { label: 'Email', key: 'email' },
                      { label: 'Status', key: 'status' },
                      { label: 'Joining Date', key: 'joining_date' }
                    ];
                    exportToCSV('PTS_Employees_Directory.csv', cols, filteredEmployees);
                  }}
                  className="gap-1.5 text-xs h-9"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </Button>
              </div>
            </div>

            {/* Employees Table */}
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Department & Designation</TableHead>
                      <TableHead className="text-xs">Primary Site</TableHead>
                      <TableHead className="text-xs">Contact</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEmployees.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-10 text-xs text-muted-foreground">
                          No employees match the selected criteria.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredEmployees.map(emp => (
                        <TableRow key={emp.employee_id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              {emp.photo_url ? (
                                <img
                                  src={emp.photo_url}
                                  alt={emp.name}
                                  className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-bold text-primary shrink-0">
                                  {emp.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div>
                                <div className="text-xs font-bold text-foreground">{emp.name}</div>
                                <div className="text-[11px] text-muted-foreground font-mono">{emp.employee_id}</div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-xs font-medium text-foreground">{emp.designation || 'Staff'}</div>
                            <div className="text-[11px] text-muted-foreground">{emp.department || 'Operations'}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px] font-semibold border-border">
                              {emp.primary_project || 'General'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="text-xs text-foreground">{emp.phone || '—'}</div>
                            <div className="text-[11px] text-muted-foreground">{emp.email || '—'}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={cn(
                              'text-[10px] font-bold capitalize',
                              emp.status === 'active' ? 'text-emerald-500 border-emerald-500/30' :
                              emp.status === 'on_leave' ? 'text-amber-500 border-amber-500/30' :
                              emp.status === 'on_notice' ? 'text-purple-500 border-purple-500/30' : 'text-slate-500 border-slate-500/30'
                            )}>
                              {emp.status || 'active'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isHR && (
                                <>
                                  <Button variant="ghost" size="icon" onClick={() => handleOpenEditEmployee(emp)} title="Edit Employee">
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon" onClick={() => handleOpenLifecycle(emp, 'confirm_probation')} title="Probation / Exit Lifecycle">
                                    <UserPlus className="w-3.5 h-3.5 text-primary" />
                                  </Button>
                                  <Button variant="ghost" size="icon" onClick={() => handleDeleteEmployee(emp)} title="Delete Employee">
                                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Expenses & Loans Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-primary" /> Pending Expense Claims ({(approvalsSummary.expenses || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review &amp; View Docs
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.expenses || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending expense claims.</div>
                  ) : (
                    (approvalsSummary.expenses || []).slice(0, 5).map(exp => (
                      <div key={exp.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{exp.employee_name} <span className="text-muted-foreground font-normal">({exp.category})</span></div>
                          <div className="text-[11px] text-muted-foreground">{exp.expense_date} · {exp.description}</div>
                        </div>
                        <div className="font-mono font-bold text-primary shrink-0">₹{Number(exp.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary" /> Pending Salary Advances &amp; Loans ({(approvalsSummary.loans || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review Loans
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.loans || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending advance or loan requests.</div>
                  ) : (
                    (approvalsSummary.loans || []).slice(0, 5).map(ln => (
                      <div key={ln.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{ln.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground">{ln.total_installments} EMIs · {ln.reason}</div>
                        </div>
                        <div className="font-mono font-bold text-amber-500 shrink-0">₹{Number(ln.principal_amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 3: SITE & PROJECT ALLOCATION */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'allocation' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {projectList.map(proj => {
                const count = employees.filter(e => e.primary_project === proj).length;
                return (
                  <Card key={proj} className="bg-card border-border shadow-xs">
                    <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                      <CardTitle className="text-xs font-bold flex items-center gap-2">
                        <HardHat className="w-4 h-4 text-primary" />
                        {proj}
                      </CardTitle>
                      <Badge variant="outline" className="text-[10px] font-bold">
                        {count} Staff
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-4 space-y-3">
                      <div className="text-xs text-muted-foreground flex items-center justify-between">
                        <span>Active Deployment</span>
                        <span className="font-semibold text-foreground">{count} Assigned</span>
                      </div>
                      <div className="pt-2 border-t border-border flex items-center justify-between">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setProjectFilter(proj);
                            setActiveTab('directory');
                          }}
                          className="text-xs text-primary"
                        >
                          View Personnel &rarr;
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 4: ATTENDANCE MANAGEMENT */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'attendance' && (
          <div className="space-y-4">
            {/* Filter Bar */}
            <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-primary" />
                  From:
                </span>
                <Input
                  type="date"
                  value={attendanceStartDate}
                  max={attendanceEndDate}
                  onChange={(e) => setAttendanceStartDate(e.target.value)}
                  className="h-9 text-xs w-[135px] sm:w-36"
                />
                <span className="text-xs font-semibold text-foreground">To:</span>
                <Input
                  type="date"
                  value={attendanceEndDate}
                  min={attendanceStartDate}
                  onChange={(e) => setAttendanceEndDate(e.target.value)}
                  className="h-9 text-xs w-[135px] sm:w-36"
                />

                <Select value={attendanceEmployeeFilter} onChange={(e) => setAttendanceEmployeeFilter(e.target.value)} className="h-9 text-xs w-full sm:w-48">
                  <option value="all">All Employees</option>
                  {employees.map(emp => (
                    <option key={emp.employee_id} value={emp.employee_id}>{emp.name} ({emp.employee_id})</option>
                  ))}
                </Select>

                <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="h-9 text-xs w-full sm:w-44">
                  <option value="all">All Projects</option>
                  {projectList.map(p => <option key={p} value={p}>{p}</option>)}
                </Select>

                <Select value={attendanceStatusFilter} onChange={(e) => setAttendanceStatusFilter(e.target.value)} className="h-9 text-xs w-full sm:w-44">
                  <option value="all">All Statuses</option>
                  <option value="present">Present</option>
                  <option value="half_day">Half Day</option>
                  <option value="missing_punch_out">Missing Punch-out</option>
                  <option value="flagged">Flagged</option>
                </Select>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const cols = [
                    { label: 'Date', key: 'date' },
                    { label: 'Employee ID', key: 'employee_id' },
                    { label: 'Employee Name', key: 'employee_name' },
                    { label: 'Project', key: 'project' },
                    { label: 'Punch In', key: 'punch_in_time' },
                    { label: 'Punch Out', key: 'punch_out_time' },
                    { label: 'Hours', key: 'total_hours' },
                    { label: 'Status', key: 'status' },
                    { label: 'Location', key: 'punch_in_address' }
                  ];
                  exportToCSV(`PTS_Attendance_${attendanceStartDate}_to_${attendanceEndDate}.csv`, cols, filteredAttendanceRecords);
                }}
                className="gap-1.5 text-xs h-9"
              >
                <Download className="w-3.5 h-3.5" />
                Export Attendance Log
              </Button>
            </div>

            {/* Attendance Register Table */}
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Date</TableHead>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Project</TableHead>
                      <TableHead className="text-xs">Punch In</TableHead>
                      <TableHead className="text-xs">Punch Out</TableHead>
                      <TableHead className="text-xs">Duration</TableHead>
                      <TableHead className="text-xs">Location &amp; Geofence</TableHead>
                      <TableHead className="text-xs">Selfie &amp; GPS</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAttendanceRecords.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center py-10 text-xs text-muted-foreground">
                          No attendance records found for {attendanceStartDate} to {attendanceEndDate}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredAttendanceRecords.map(rec => (
                        <TableRow key={rec.id}>
                          <TableCell className="text-xs font-mono whitespace-nowrap">{rec.date}</TableCell>
                          <TableCell>
                            <div className="text-xs font-bold text-foreground">{rec.employee_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">{rec.employee_id}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px] font-semibold border-border">
                              {rec.project}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="text-xs font-mono font-medium text-foreground">
                              {rec.punch_in_time ? new Date(rec.punch_in_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-xs font-mono font-medium text-foreground">
                              {rec.punch_out_time ? new Date(rec.punch_out_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-xs font-semibold text-foreground">
                              {rec.total_hours ? `${rec.total_hours} hrs` : '—'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-[11px] text-foreground max-w-xs truncate" title={rec.punch_in_address}>
                              {rec.punch_in_address || '—'}
                            </div>
                            <span className="text-[10px] text-emerald-500 font-medium">
                              {rec.punch_in_geo_status || 'Verified'}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {rec.punch_in_selfie && (
                                <button
                                  type="button"
                                  onClick={() => setHrSelfieModal({ title: `Punch In Selfie: ${rec.employee_name} (${rec.date})`, src: rec.punch_in_selfie })}
                                  className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                                  title="View Punch In Selfie"
                                >
                                  <Camera className="w-3.5 h-3.5 text-emerald-500" />
                                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">In</span>
                                </button>
                              )}
                              {rec.punch_out_selfie && (
                                <button
                                  type="button"
                                  onClick={() => setHrSelfieModal({ title: `Punch Out Selfie: ${rec.employee_name} (${rec.date})`, src: rec.punch_out_selfie })}
                                  className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                                  title="View Punch Out Selfie"
                                >
                                  <Camera className="w-3.5 h-3.5 text-indigo-500" />
                                  <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">Out</span>
                                </button>
                              )}
                              {rec.punch_in_latitude != null && (
                                <button
                                  type="button"
                                  onClick={() => setHrMapModal({
                                    lat: rec.punch_in_latitude,
                                    lng: rec.punch_in_longitude,
                                    address: rec.punch_in_address || rec.project,
                                    title: `Punch In Location: ${rec.employee_name} (${rec.date})`
                                  })}
                                  className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                                  title="View Punch In Location Map"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">In Map</span>
                                </button>
                              )}
                              {rec.punch_out_latitude != null && (
                                <button
                                  type="button"
                                  onClick={() => setHrMapModal({
                                    lat: rec.punch_out_latitude,
                                    lng: rec.punch_out_longitude,
                                    address: rec.punch_out_address || rec.project,
                                    title: `Punch Out Location: ${rec.employee_name} (${rec.date})`
                                  })}
                                  className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                                  title="View Punch Out Location Map"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                                  <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">Out Map</span>
                                </button>
                              )}
                              {!rec.punch_in_selfie && rec.punch_in_latitude == null && '—'}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={cn(
                              'text-[10px] font-bold capitalize',
                              rec.status === 'present' ? 'text-emerald-500 border-emerald-500/30' :
                              rec.status === 'half_day' ? 'text-amber-500 border-amber-500/30' : 'text-slate-500 border-slate-500/30'
                            )}>
                              {rec.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Expenses & Loans Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-primary" /> Pending Expense Claims ({(approvalsSummary.expenses || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review &amp; View Docs
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.expenses || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending expense claims.</div>
                  ) : (
                    (approvalsSummary.expenses || []).slice(0, 5).map(exp => (
                      <div key={exp.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{exp.employee_name} <span className="text-muted-foreground font-normal">({exp.category})</span></div>
                          <div className="text-[11px] text-muted-foreground">{exp.expense_date} · {exp.description}</div>
                        </div>
                        <div className="font-mono font-bold text-primary shrink-0">₹{Number(exp.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary" /> Pending Salary Advances &amp; Loans ({(approvalsSummary.loans || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review Loans
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.loans || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending advance or loan requests.</div>
                  ) : (
                    (approvalsSummary.loans || []).slice(0, 5).map(ln => (
                      <div key={ln.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{ln.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground">{ln.total_installments} EMIs · {ln.reason}</div>
                        </div>
                        <div className="font-mono font-bold text-amber-500 shrink-0">₹{Number(ln.principal_amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB: ABSENT EMPLOYEE REPORT */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'absent_report' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <UserX className="w-4 h-4 text-rose-500" />
                  From:
                </span>
                <Input
                  type="date"
                  value={absentStartDate}
                  max={absentEndDate}
                  onChange={(e) => setAbsentStartDate(e.target.value)}
                  className="h-9 text-xs w-[135px] sm:w-36"
                />
                <span className="text-xs font-semibold text-foreground">To:</span>
                <Input
                  type="date"
                  value={absentEndDate}
                  min={absentStartDate}
                  onChange={(e) => setAbsentEndDate(e.target.value)}
                  className="h-9 text-xs w-[135px] sm:w-36"
                />

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs"
                  onClick={() => {
                    const t = getISTDateStr();
                    setAbsentStartDate(t);
                    setAbsentEndDate(t);
                  }}
                >
                  Today
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs"
                  onClick={() => {
                    const end = getISTDateStr();
                    const d = new Date(`${end}T00:00:00Z`);
                    d.setUTCDate(d.getUTCDate() - 6);
                    setAbsentStartDate(d.toISOString().slice(0, 10));
                    setAbsentEndDate(end);
                  }}
                >
                  Last 7d
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs"
                  onClick={() => {
                    const end = getISTDateStr();
                    setAbsentStartDate(`${end.slice(0, 8)}01`);
                    setAbsentEndDate(end);
                  }}
                >
                  This Month
                </Button>

                <Select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="h-9 text-xs w-40">
                  <option value="all">All Departments</option>
                  {departmentsList.map(d => <option key={d} value={d}>{d}</option>)}
                </Select>

                <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="h-9 text-xs w-40">
                  <option value="all">All Projects</option>
                  {projectList.map(p => <option key={p} value={p}>{p}</option>)}
                </Select>

                <Select value={attendanceEmployeeFilter} onChange={(e) => setAttendanceEmployeeFilter(e.target.value)} className="h-9 text-xs w-44">
                  <option value="all">All Employees</option>
                  {employees.map(emp => (
                    <option key={emp.employee_id} value={emp.employee_id}>{emp.name} ({emp.employee_id})</option>
                  ))}
                </Select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={absentIncludeWeekOffs}
                    onChange={(e) => setAbsentIncludeWeekOffs(e.target.checked)}
                    className="rounded border-border"
                  />
                  Include Week-offs
                </label>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={absentIncludeHolidays}
                    onChange={(e) => setAbsentIncludeHolidays(e.target.checked)}
                    className="rounded border-border"
                  />
                  Include Holidays
                </label>
                <Button size="sm" onClick={loadAbsentReport} disabled={absentReportLoading} className="gap-1.5 text-xs h-9">
                  <RefreshCw className={cn('w-3.5 h-3.5', absentReportLoading && 'animate-spin')} />
                  Generate
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (absentViewMode === 'summary') {
                      exportToCSV(
                        `PTS_Absent_Summary_${absentStartDate}_to_${absentEndDate}.csv`,
                        [
                          { label: 'Employee ID', key: 'employee_id' },
                          { label: 'Name', key: 'name' },
                          { label: 'Department', key: 'department' },
                          { label: 'Designation', key: 'designation' },
                          { label: 'Primary Project', key: 'primary_project' },
                          { label: 'Absent Days', key: 'absent_days' },
                          { label: 'Present Days', key: 'present_days' },
                          { label: 'Approved Leave Days', key: 'leave_days' },
                          { label: 'Absent Dates', key: 'absent_dates_text' }
                        ],
                        (absentReportData?.employeesSummary || []).map(r => ({
                          ...r,
                          absent_dates_text: (r.absent_dates || []).join(', ')
                        }))
                      );
                    } else {
                      exportToCSV(
                        `PTS_Absent_Daily_Log_${absentStartDate}_to_${absentEndDate}.csv`,
                        [
                          { label: 'Date', key: 'date' },
                          { label: 'Employee ID', key: 'employee_id' },
                          { label: 'Name', key: 'name' },
                          { label: 'Department', key: 'department' },
                          { label: 'Designation', key: 'designation' },
                          { label: 'Primary Project', key: 'primary_project' },
                          { label: 'Reason', key: 'reason' }
                        ],
                        absentReportData?.absentRecords || []
                      );
                    }
                  }}
                  className="gap-1.5 text-xs h-9"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </Button>
              </div>
            </div>

            {/* Absent Report KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
              <Card className="bg-card border-border shadow-xs">
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Working Days Evaluated</span>
                  <div className="text-2xl font-bold mt-1 text-foreground">{absentReportData?.totalWorkingDays ?? 0}</div>
                  <p className="text-[11px] text-muted-foreground mt-1">{absentStartDate} to {absentEndDate}</p>
                </CardContent>
              </Card>
              <Card className="bg-card border-border shadow-xs">
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Absent Employees</span>
                  <div className="text-2xl font-bold mt-1 text-rose-500">{absentReportData?.totalAbsentEmployees ?? 0}</div>
                  <p className="text-[11px] text-muted-foreground mt-1">Out of {absentReportData?.totalEvaluatedEmployees ?? 0} active staff</p>
                </CardContent>
              </Card>
              <Card className="bg-card border-border shadow-xs">
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Absent Days</span>
                  <div className="text-2xl font-bold mt-1 text-amber-500">{absentReportData?.totalAbsentInstances ?? 0}</div>
                  <p className="text-[11px] text-muted-foreground mt-1">Unexcused man-days lost</p>
                </CardContent>
              </Card>
              <Card className="bg-card border-border shadow-xs">
                <CardContent className="p-4">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">View Mode</span>
                  <div className="flex items-center gap-1.5 mt-2">
                    <Button
                      size="sm"
                      variant={absentViewMode === 'summary' ? 'default' : 'outline'}
                      className="h-7 text-xs flex-1"
                      onClick={() => setAbsentViewMode('summary')}
                    >
                      By Employee
                    </Button>
                    <Button
                      size="sm"
                      variant={absentViewMode === 'daily' ? 'default' : 'outline'}
                      className="h-7 text-xs flex-1"
                      onClick={() => setAbsentViewMode('daily')}
                    >
                      Daily Log
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Absent Report Table */}
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-0 overflow-x-auto">
                {absentViewMode === 'summary' ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Employee</TableHead>
                        <TableHead className="text-xs">Department &amp; Role</TableHead>
                        <TableHead className="text-xs">Primary Project</TableHead>
                        <TableHead className="text-xs text-right">Absent Days</TableHead>
                        <TableHead className="text-xs text-right">Present Days</TableHead>
                        <TableHead className="text-xs text-right">Approved Leave</TableHead>
                        <TableHead className="text-xs">Absent Dates</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {absentReportLoading ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">
                            Calculating absent employees...
                          </TableCell>
                        </TableRow>
                      ) : (!absentReportData?.employeesSummary || absentReportData.employeesSummary.length === 0) ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">
                            No absent employees found for {absentStartDate} to {absentEndDate}.
                          </TableCell>
                        </TableRow>
                      ) : (
                        absentReportData.employeesSummary.map(row => (
                          <TableRow key={row.employee_id}>
                            <TableCell>
                              <div className="text-xs font-bold text-foreground">{row.name}</div>
                              <div className="text-[11px] text-muted-foreground font-mono">{row.employee_id}</div>
                            </TableCell>
                            <TableCell>
                              <div className="text-xs text-foreground">{row.department}</div>
                              <div className="text-[11px] text-muted-foreground">{row.designation}</div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-semibold border-border">
                                {row.primary_project}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Badge variant="outline" className="text-xs font-bold text-rose-500 border-rose-500/30 bg-rose-500/10">
                                {row.absent_days}d
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-right text-emerald-500 font-semibold">{row.present_days}d</TableCell>
                            <TableCell className="text-xs text-right text-amber-500 font-semibold">{row.leave_days}d</TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1 max-w-xs">
                                {(row.absent_dates || []).slice(0, 6).map(d => (
                                  <span key={d} className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono text-[10px]">
                                    {d}
                                  </span>
                                ))}
                                {(row.absent_dates || []).length > 6 && (
                                  <span className="text-[10px] text-muted-foreground">+{row.absent_dates.length - 6} more</span>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Date</TableHead>
                        <TableHead className="text-xs">Employee</TableHead>
                        <TableHead className="text-xs">Department</TableHead>
                        <TableHead className="text-xs">Primary Project</TableHead>
                        <TableHead className="text-xs">Reason / Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {absentReportLoading ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-10 text-xs text-muted-foreground">
                            Loading daily absent log...
                          </TableCell>
                        </TableRow>
                      ) : (!absentReportData?.absentRecords || absentReportData.absentRecords.length === 0) ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-10 text-xs text-muted-foreground">
                            No absent records found for {absentStartDate} to {absentEndDate}.
                          </TableCell>
                        </TableRow>
                      ) : (
                        absentReportData.absentRecords.map((rec, idx) => (
                          <TableRow key={`${rec.employee_id}-${rec.date}-${idx}`}>
                            <TableCell className="text-xs font-mono whitespace-nowrap">{rec.date}</TableCell>
                            <TableCell>
                              <div className="text-xs font-bold text-foreground">{rec.name}</div>
                              <div className="text-[11px] text-muted-foreground font-mono">{rec.employee_id}</div>
                            </TableCell>
                            <TableCell className="text-xs text-foreground">{rec.department}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-semibold border-border">
                                {rec.primary_project}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-rose-500">{rec.reason}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 5: LIVE ATTENDANCE & LOCATION TRACKING */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'live_tracking' && (
          <div className="space-y-6">
            <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div>
                <h3 className="text-sm font-bold text-foreground">Live Site Deployment & Punch Activity</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Real-time event capture upon employee check-in / check-out. Location collection is restricted to authorised attendance punches.
                </p>
              </div>
              <Badge variant="outline" className="text-xs font-bold text-emerald-500 border-emerald-500/30 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Live Monitoring
              </Badge>
            </div>

            {/* Live Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {attendanceRecords.filter(r => r.punch_in_time && !r.punch_out_time).map(live => (
                <Card key={live.id} className="bg-card border-border shadow-xs">
                  <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-foreground">{live.employee_name}</div>
                      <div className="text-[11px] text-muted-foreground">{live.project}</div>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-bold text-emerald-500 border-emerald-500/30">
                      ON SITE
                    </Badge>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Punched In:</span>
                      <span className="font-mono font-bold text-foreground">
                        {new Date(live.punch_in_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="flex items-start justify-between text-xs gap-2">
                      <span className="text-muted-foreground shrink-0">Location:</span>
                      <span className="text-right text-[11px] text-foreground font-medium truncate" title={live.punch_in_address}>
                        {live.punch_in_address || 'GPS Coordinates Recorded'}
                      </span>
                    </div>
                    {live.punch_in_latitude && (
                      <div className="pt-2 border-t border-border flex justify-end">
                        <a
                          href={`https://www.google.com/maps?q=${live.punch_in_latitude},${live.punch_in_longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-primary hover:underline flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          View on Map
                        </a>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 6: LEAVE MANAGEMENT */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'leave' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Leave Requests & Allocations</h3>
                <p className="text-xs text-muted-foreground">Manage employee leave applications, working-day calculations (excluding holidays/weekly-offs), and approvals</p>
              </div>
              <div className="flex items-center gap-2">
                <Select value={leaveStatusFilter} onChange={(e) => setLeaveStatusFilter(e.target.value)} className="h-8 text-xs w-36">
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending ({leaveRequests.filter(r => r.status === 'pending').length})</option>
                  <option value="approved">Approved ({leaveRequests.filter(r => r.status === 'approved').length})</option>
                  <option value="rejected">Rejected ({leaveRequests.filter(r => r.status === 'rejected').length})</option>
                  <option value="cancelled">Cancelled</option>
                </Select>
                {isHR && (
                  <Button variant="outline" size="sm" onClick={handleOpenLeaveTypeConfig} className="gap-1.5 text-xs">
                    <Settings className="w-3.5 h-3.5" />
                    Configure Leave Types
                  </Button>
                )}
                <Button size="sm" onClick={() => setApplyLeaveModalOpen(true)} className="gap-1.5 text-xs shadow-xs">
                  <Plus className="w-4 h-4" />
                  Apply Leave
                </Button>
              </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-border bg-card flex items-center justify-between">
                <span className="text-muted-foreground">Pending Approval</span>
                <span className="font-bold text-amber-500">{leaveRequests.filter(r => r.status === 'pending').length}</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card flex items-center justify-between">
                <span className="text-muted-foreground">Approved</span>
                <span className="font-bold text-emerald-500">{leaveRequests.filter(r => r.status === 'approved').length}</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card flex items-center justify-between">
                <span className="text-muted-foreground">Rejected</span>
                <span className="font-bold text-rose-500">{leaveRequests.filter(r => r.status === 'rejected').length}</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-card flex items-center justify-between">
                <span className="text-muted-foreground">Total Applications</span>
                <span className="font-bold text-foreground">{leaveRequests.length}</span>
              </div>
            </div>

            {/* Leave Requests Table */}
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Leave Type</TableHead>
                      <TableHead className="text-xs">Date Range</TableHead>
                      <TableHead className="text-xs">Working Days</TableHead>
                      <TableHead className="text-xs">Applied On</TableHead>
                      <TableHead className="text-xs">Reason</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leaveRequests.filter(r => leaveStatusFilter === 'all' || r.status === leaveStatusFilter).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-10 text-xs text-muted-foreground">
                          No leave requests match the selected filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      leaveRequests.filter(r => leaveStatusFilter === 'all' || r.status === leaveStatusFilter).map(req => {
                        const isReportingMgr = req.reporting_manager && user?.email && req.reporting_manager.trim().toLowerCase() === user.email.trim().toLowerCase();
                        return (
                          <TableRow key={req.id}>
                            <TableCell>
                              <div className="text-xs font-bold text-foreground">{req.employee_name}</div>
                              <div className="text-[11px] text-muted-foreground font-mono">{req.employee_id}</div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-semibold">
                                {req.leave_type_name || req.leave_type_code}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-foreground">
                              {req.start_date} to {req.end_date}
                            </TableCell>
                            <TableCell className="text-xs font-semibold text-foreground">
                              {req.total_days} {req.total_days === 1 ? 'day' : 'days'}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {req.created_at ? new Date(req.created_at).toLocaleDateString('en-IN') : '—'}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-xs truncate" title={req.reason}>
                              {req.reason}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn(
                                'text-[10px] font-bold capitalize',
                                req.status === 'approved' ? 'text-emerald-500 border-emerald-500/30' :
                                req.status === 'pending' ? 'text-amber-500 border-amber-500/30' : 'text-rose-500 border-rose-500/30'
                              )}>
                                {req.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {(isHR || isReportingMgr) && req.status === 'pending' && (
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    size="sm"
                                    disabled={busyApprovalKey === `leave-${req.id}`}
                                    onClick={() => handleQuickLeaveAction(req, 'approve')}
                                    className="text-xs h-7 px-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                                  >
                                    {busyApprovalKey === `leave-${req.id}` ? '...' : 'Approve'}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={busyApprovalKey === `leave-${req.id}`}
                                    onClick={() => handleQuickLeaveAction(req, 'reject')}
                                    className="text-xs h-7 px-2 text-rose-500 border-rose-500/30"
                                  >
                                    Reject
                                  </Button>
                                  <Button variant="ghost" size="sm" onClick={() => handleOpenReviewLeave(req)} className="text-xs h-7 px-2">
                                    Review
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Expenses & Loans Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-primary" /> Pending Expense Claims ({(approvalsSummary.expenses || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review &amp; View Docs
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.expenses || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending expense claims.</div>
                  ) : (
                    (approvalsSummary.expenses || []).slice(0, 5).map(exp => (
                      <div key={exp.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{exp.employee_name} <span className="text-muted-foreground font-normal">({exp.category})</span></div>
                          <div className="text-[11px] text-muted-foreground">{exp.expense_date} · {exp.description}</div>
                        </div>
                        <div className="font-mono font-bold text-primary shrink-0">₹{Number(exp.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary" /> Pending Salary Advances &amp; Loans ({(approvalsSummary.loans || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review Loans
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.loans || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending advance or loan requests.</div>
                  ) : (
                    (approvalsSummary.loans || []).slice(0, 5).map(ln => (
                      <div key={ln.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{ln.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground">{ln.total_installments} EMIs · {ln.reason}</div>
                        </div>
                        <div className="font-mono font-bold text-amber-500 shrink-0">₹{Number(ln.principal_amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 6B: COMPENSATORY OFF (COMP-OFF) */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'comp_off' && (
          <HrmsCompOffSection employees={employees} callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 7: SHIFTS & WORKING HOURS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'shifts' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">Shift Rosters & Standard Hours</h3>
                <p className="text-xs text-muted-foreground">Configure shifts, grace periods, overnight shift calculations and break timings</p>
              </div>
              {isHR && (
                <Button
                  size="sm"
                  onClick={() => {
                    setShiftFormData({
                      id: null, name: '', code: '', start_time: '09:30', end_time: '18:30',
                      grace_minutes: 15, half_day_hours: 4.5, full_day_hours: 8.5,
                      break_minutes: 60, is_overnight: false, is_default: false
                    });
                    setShiftModalOpen(true);
                  }}
                  className="gap-1.5 text-xs shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  Add Shift
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {shifts.map(s => (
                <Card key={s.id} className="bg-card border-border shadow-xs">
                  <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-foreground">{s.name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{s.code}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      {s.is_default ? (
                        <Badge variant="outline" className="text-[10px] font-bold text-primary border-primary/30">
                          DEFAULT
                        </Badge>
                      ) : null}
                      {isHR && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit Shift"
                            onClick={() => {
                              setShiftFormData({
                                id: s.id,
                                name: s.name || '',
                                code: s.code || '',
                                start_time: s.start_time || '09:30',
                                end_time: s.end_time || '18:30',
                                grace_minutes: s.grace_minutes ?? 15,
                                half_day_hours: s.half_day_hours ?? 4.5,
                                full_day_hours: s.full_day_hours ?? 8.5,
                                break_minutes: s.break_minutes ?? 60,
                                is_overnight: Boolean(s.is_overnight),
                                is_default: Boolean(s.is_default)
                              });
                              setShiftModalOpen(true);
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                          {!s.is_default && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Delete Shift"
                              onClick={async () => {
                                if (!window.confirm(`Delete shift "${s.name}"?`)) return;
                                try {
                                  await callRpc('deleteHrmsShift', { id: s.id });
                                  showToast('Shift deleted');
                                  loadShiftsAndHolidays();
                                } catch (err) {
                                  alert(err.message || 'Failed to delete shift');
                                }
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-destructive" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Timing:</span>
                      <span className="font-semibold text-foreground">{s.start_time} - {s.end_time}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Grace Period:</span>
                      <span className="font-medium text-foreground">{s.grace_minutes} mins</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Full Day Threshold:</span>
                      <span className="font-medium text-foreground">{s.full_day_hours} hrs</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Overnight Shift:</span>
                      <span className="font-medium text-foreground">{s.is_overnight ? 'Yes' : 'No'}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 8: HOLIDAY CALENDAR & WEEKLY OFFS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'holidays' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Annual Company Holiday Calendar ({holidayYear})</h3>
                <p className="text-xs text-muted-foreground">Official paid holidays integrated automatically with Leave deduction & Payroll attendance</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={holidayYear} onChange={(e) => setHolidayYear(Number(e.target.value))} className="h-8 text-xs w-24">
                  <option value={2025}>2025</option>
                  <option value={2026}>2026</option>
                  <option value={2027}>2027</option>
                </Select>
                <Select value={holidayCategoryFilter} onChange={(e) => setHolidayCategoryFilter(e.target.value)} className="h-8 text-xs w-36">
                  <option value="all">All Categories</option>
                  <option value="national">National Holiday</option>
                  <option value="gazetted">Gazetted / Festival</option>
                  <option value="restricted">Restricted / Optional</option>
                  <option value="company">Company Holiday</option>
                </Select>
                <Button
                  variant={holidayViewMode === 'table' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setHolidayViewMode('table')}
                  className="h-8 text-xs"
                >
                  List View
                </Button>
                <Button
                  variant={holidayViewMode === 'calendar' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setHolidayViewMode('calendar')}
                  className="h-8 text-xs"
                >
                  Annual Grid
                </Button>
                {isHR && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setHolidayFormData({
                        id: null,
                        title: '',
                        date: `${holidayYear}-01-26`,
                        type: 'national',
                        location: 'All',
                        description: ''
                      });
                      setHolidayModalOpen(true);
                    }}
                    className="gap-1.5 text-xs shadow-xs h-8"
                  >
                    <Plus className="w-4 h-4" />
                    Add Holiday
                  </Button>
                )}
              </div>
            </div>

            {holidayViewMode === 'calendar' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {Array.from({ length: 12 }, (_, mIdx) => {
                  const monthName = new Date(holidayYear, mIdx, 1).toLocaleString('en-US', { month: 'long' });
                  const mPrefix = `${holidayYear}-${String(mIdx + 1).padStart(2, '0')}`;
                  const monthHols = holidays.filter(h => String(h.date || '').startsWith(mPrefix));
                  return (
                    <Card key={mIdx} className="bg-card border-border shadow-xs">
                      <CardHeader className="p-3 border-b border-border flex flex-row items-center justify-between">
                        <span className="text-xs font-bold text-foreground">{monthName}</span>
                        <Badge variant="outline" className="text-[10px]">{monthHols.length}</Badge>
                      </CardHeader>
                      <CardContent className="p-3 space-y-2">
                        {monthHols.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground italic">No holidays</p>
                        ) : (
                          monthHols.map(h => (
                            <div key={h.id} className="p-2 rounded bg-muted/40 border border-border text-xs">
                              <div className="font-bold text-foreground">{h.title}</div>
                              <div className="flex items-center justify-between text-[10px] text-muted-foreground mt-0.5">
                                <span>{h.date} ({h.day_of_week || new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })})</span>
                                <span className="uppercase font-semibold text-primary">{h.type}</span>
                              </div>
                            </div>
                          ))
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Card className="bg-card border-border shadow-xs">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Holiday Name</TableHead>
                        <TableHead className="text-xs">Date</TableHead>
                        <TableHead className="text-xs">Day</TableHead>
                        <TableHead className="text-xs">Category</TableHead>
                        <TableHead className="text-xs">Location</TableHead>
                        <TableHead className="text-xs">Description</TableHead>
                        <TableHead className="text-xs text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {holidays.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">
                            No holidays configured for {holidayYear}.
                          </TableCell>
                        </TableRow>
                      ) : (
                        holidays.map(h => (
                          <TableRow key={h.id}>
                            <TableCell className="text-xs font-bold text-foreground">{h.title}</TableCell>
                            <TableCell className="text-xs font-mono text-foreground">{h.date}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {h.day_of_week || new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-semibold capitalize">
                                {h.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">{h.location || 'All'}</TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{h.description || '—'}</TableCell>
                            <TableCell className="text-right">
                              {isHR && (
                                <div className="flex items-center justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="Edit Holiday"
                                    onClick={() => {
                                      setHolidayFormData({
                                        id: h.id,
                                        title: h.title,
                                        date: h.date,
                                        type: h.type || 'national',
                                        location: h.location || 'All',
                                        description: h.description || ''
                                      });
                                      setHolidayModalOpen(true);
                                    }}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="Delete Holiday"
                                    onClick={async () => {
                                      if (!confirm(`Delete holiday ${h.title}?`)) return;
                                      try {
                                        await callRpc('deleteHrmsHoliday', { id: h.id });
                                        showToast('Holiday deleted');
                                        loadShiftsAndHolidays();
                                      } catch (err) {
                                        alert(err.message || 'Failed to delete holiday');
                                      }
                                    }}
                                  >
                                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                                  </Button>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 9: APPROVALS CENTER */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'approvals' && (
          <div className="space-y-6">
            <div className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div>
                <h3 className="text-sm font-bold text-foreground">Unified Approvals Center</h3>
                <p className="text-xs text-muted-foreground">
                  Consolidated queue for pending leave applications, Comp-Off requests, and attendance regularisations
                </p>
              </div>
              <Badge variant="outline" className="text-xs font-bold text-purple-500 border-purple-500/30">
                {approvalsSummary.totalPending} Pending
              </Badge>
            </div>

            {/* Pending Leaves */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary" />
                  Pending Leave Requests ({approvalsSummary.leaves.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Leave Type</TableHead>
                      <TableHead className="text-xs">Dates & Days</TableHead>
                      <TableHead className="text-xs">Applied On</TableHead>
                      <TableHead className="text-xs">Reason</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {approvalsSummary.leaves.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground">
                          No pending leave requests.
                        </TableCell>
                      </TableRow>
                    ) : (
                      approvalsSummary.leaves.map(req => (
                        <TableRow key={req.id}>
                          <TableCell>
                            <div className="text-xs font-bold text-foreground">{req.employee_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">{req.employee_id}</div>
                          </TableCell>
                          <TableCell className="text-xs font-medium">{req.leave_type_name}</TableCell>
                          <TableCell className="text-xs text-foreground">
                            {req.start_date} to {req.end_date} ({req.total_days}d)
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {req.created_at ? new Date(req.created_at).toLocaleDateString('en-IN') : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{req.reason}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px] font-bold text-amber-500 border-amber-500/30 capitalize">
                              {req.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                disabled={busyApprovalKey === `leave-${req.id}`}
                                onClick={() => handleQuickLeaveAction(req, 'approve')}
                                className="text-xs h-7 bg-emerald-600 hover:bg-emerald-700 text-white"
                              >
                                {busyApprovalKey === `leave-${req.id}` ? '...' : 'Approve'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyApprovalKey === `leave-${req.id}`}
                                onClick={() => handleQuickLeaveAction(req, 'reject')}
                                className="text-xs h-7 text-rose-500 border-rose-500/30"
                              >
                                Reject
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => handleOpenReviewLeave(req)} className="text-xs h-7">
                                Details
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Comp-Off Requests */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold flex items-center gap-2">
                  <Award className="w-4 h-4 text-primary" />
                  Pending Comp-Off Credit Requests ({(approvalsSummary.compOffs || []).length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Worked Date</TableHead>
                      <TableHead className="text-xs">Credit / Type</TableHead>
                      <TableHead className="text-xs">Reason</TableHead>
                      <TableHead className="text-xs text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(!approvalsSummary.compOffs || approvalsSummary.compOffs.length === 0) ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">
                          No pending Comp-Off requests.
                        </TableCell>
                      </TableRow>
                    ) : (
                      approvalsSummary.compOffs.map(co => (
                        <TableRow key={co.id}>
                          <TableCell>
                            <div className="text-xs font-bold text-foreground">{co.employee_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">{co.employee_id}</div>
                          </TableCell>
                          <TableCell className="text-xs font-mono">{co.worked_date}</TableCell>
                          <TableCell className="text-xs capitalize">{co.credit_days}d · {co.work_type?.replace('_', ' ')}</TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{co.reason}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                disabled={busyApprovalKey === `compoff-${co.id}`}
                                onClick={async () => {
                                  setBusyApprovalKey(`compoff-${co.id}`);
                                  try {
                                    await callRpc('reviewCompOffRequest', { request_id: co.id, action: 'approve' });
                                    showToast('Comp-Off approved');
                                    await Promise.all([loadApprovals(), loadDashboard()]);
                                    notifyApprovalsUpdated();
                                  } catch (err) {
                                    alert(err.message || 'Comp-Off approval failed');
                                  } finally {
                                    setBusyApprovalKey('');
                                  }
                                }}
                                className="text-xs h-7 bg-emerald-600 hover:bg-emerald-700 text-white"
                              >
                                {busyApprovalKey === `compoff-${co.id}` ? '...' : 'Approve'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyApprovalKey === `compoff-${co.id}`}
                                onClick={async () => {
                                  const remarks = window.prompt(`Optional reason to reject Comp-Off for ${co.employee_name || co.employee_id}:`);
                                  if (remarks === null) return;
                                  setBusyApprovalKey(`compoff-${co.id}`);
                                  try {
                                    await callRpc('reviewCompOffRequest', { request_id: co.id, action: 'reject', remarks });
                                    showToast('Comp-Off rejected');
                                    await Promise.all([loadApprovals(), loadDashboard()]);
                                    notifyApprovalsUpdated();
                                  } catch (err) {
                                    alert(err.message || 'Comp-Off rejection failed');
                                  } finally {
                                    setBusyApprovalKey('');
                                  }
                                }}
                                className="text-xs h-7 text-rose-500 border-rose-500/30"
                              >
                                Reject
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Attendance Regularisations */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold flex items-center gap-2">
                  <Clock className="w-4 h-4 text-primary" />
                  Pending Attendance Regularisations ({approvalsSummary.regularisations.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Date</TableHead>
                      <TableHead className="text-xs">Proposed In / Out</TableHead>
                      <TableHead className="text-xs">Reason</TableHead>
                      <TableHead className="text-xs text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {approvalsSummary.regularisations.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">
                          No pending regularisations.
                        </TableCell>
                      </TableRow>
                    ) : (
                      approvalsSummary.regularisations.map(reg => (
                        <TableRow key={reg.id}>
                          <TableCell>
                            <div className="text-xs font-bold text-foreground">{reg.employee_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">{reg.employee_id}</div>
                          </TableCell>
                          <TableCell className="text-xs font-mono">{reg.date}</TableCell>
                          <TableCell className="text-xs text-foreground">
                            {reg.proposed_punch_in} — {reg.proposed_punch_out}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{reg.reason}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                disabled={busyApprovalKey === `reg-${reg.id}`}
                                onClick={async () => {
                                  setBusyApprovalKey(`reg-${reg.id}`);
                                  try {
                                    await callRpc('reviewAttendanceRegularisation', {
                                      id: reg.id,
                                      decision: 'approved'
                                    });
                                    showToast('Regularisation approved');
                                    await Promise.all([loadApprovals(), loadDashboard()]);
                                    notifyApprovalsUpdated();
                                  } catch (err) {
                                    alert(err.message || 'Approval failed');
                                  } finally {
                                    setBusyApprovalKey('');
                                  }
                                }}
                                className="text-xs h-7 bg-emerald-600 hover:bg-emerald-700 text-white"
                              >
                                {busyApprovalKey === `reg-${reg.id}` ? '...' : 'Approve'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyApprovalKey === `reg-${reg.id}`}
                                onClick={async () => {
                                  const review_notes = window.prompt('Optional reason to reject regularisation:');
                                  if (review_notes === null) return;
                                  setBusyApprovalKey(`reg-${reg.id}`);
                                  try {
                                    await callRpc('reviewAttendanceRegularisation', {
                                      id: reg.id,
                                      decision: 'rejected',
                                      review_notes
                                    });
                                    showToast('Regularisation rejected');
                                    await Promise.all([loadApprovals(), loadDashboard()]);
                                    notifyApprovalsUpdated();
                                  } catch (err) {
                                    alert(err.message || 'Rejection failed');
                                  } finally {
                                    setBusyApprovalKey('');
                                  }
                                }}
                                className="text-xs h-7 text-rose-500 border-rose-500/30"
                              >
                                Reject
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Expenses & Loans Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-primary" /> Pending Expense Claims ({(approvalsSummary.expenses || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review &amp; View Docs
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.expenses || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending expense claims.</div>
                  ) : (
                    (approvalsSummary.expenses || []).slice(0, 5).map(exp => (
                      <div key={exp.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{exp.employee_name} <span className="text-muted-foreground font-normal">({exp.category})</span></div>
                          <div className="text-[11px] text-muted-foreground">{exp.expense_date} · {exp.description}</div>
                        </div>
                        <div className="font-mono font-bold text-primary shrink-0">₹{Number(exp.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary" /> Pending Salary Advances &amp; Loans ({(approvalsSummary.loans || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review Loans
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.loans || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending advance or loan requests.</div>
                  ) : (
                    (approvalsSummary.loans || []).slice(0, 5).map(ln => (
                      <div key={ln.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{ln.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground">{ln.total_installments} EMIs · {ln.reason}</div>
                        </div>
                        <div className="font-mono font-bold text-amber-500 shrink-0">₹{Number(ln.principal_amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 10: EMPLOYEE DOCUMENTS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'documents' && (
          <HrmsDocumentsSection employees={employees} callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 11: HR POLICIES & ANNOUNCEMENTS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'policies' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">HR Policies & Company Announcements</h3>
                <p className="text-xs text-muted-foreground">Broadcast official policy updates, notices and directives to the workforce</p>
              </div>
              {isHR && (
                <Button size="sm" onClick={() => setAnnouncementModalOpen(true)} className="gap-1.5 text-xs shadow-xs">
                  <Plus className="w-4 h-4" />
                  New Notice
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {announcements.map(ann => (
                <Card key={ann.id} className="bg-card border-border shadow-xs">
                  <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {ann.is_pinned ? <Bell className="w-4 h-4 text-primary" /> : null}
                      <span className="text-xs font-bold text-foreground">{ann.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] font-semibold uppercase">
                        {ann.category}
                      </Badge>
                      {isHR && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDialog({
                            title: 'Delete Notice / Announcement',
                            message: `Permanently delete "${ann.title}"? This notice will be removed from HR Policies and Dashboard.`,
                            confirmLabel: 'Delete Notice',
                            onConfirm: async () => {
                              try {
                                await callRpc('deleteHrmsAnnouncement', { id: ann.id });
                                showToast('Notice deleted.');
                                await Promise.all([loadAnnouncementsAndSettings(), loadDashboard()]);
                              } catch (err) {
                                showToast(err?.message || 'Failed to delete notice', 'error');
                              }
                            }
                          })}
                          className="h-7 w-7 p-0 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
                          title="Delete Notice"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2 text-xs">
                    <p className="text-foreground whitespace-pre-wrap">{ann.content}</p>
                    <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Audience: {ann.target_dept} / {ann.target_project}</span>
                      <span>{new Date(ann.created_at).toLocaleDateString()}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 12: ONBOARDING & EXIT MANAGEMENT */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'onboarding_exit' && (
          <div className="space-y-6">
            <HrmsOnboardingChecklistSection
              employees={employees}
              callRpc={callRpc}
              isHR={isHR}
              showToast={showToast}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Probation Tracker */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-primary" />
                    Probation Review & Confirmation Tracker
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Employee</TableHead>
                        <TableHead className="text-xs">Joined</TableHead>
                        <TableHead className="text-xs">Probation</TableHead>
                        <TableHead className="text-xs text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employees.filter(e => !e.confirmation_date && e.status === 'active').map(emp => (
                        <TableRow key={emp.employee_id}>
                          <TableCell>
                            <div className="text-xs font-bold text-foreground">{emp.name}</div>
                            <div className="text-[11px] text-muted-foreground">{emp.designation}</div>
                          </TableCell>
                          <TableCell className="text-xs font-mono">{emp.joining_date || '—'}</TableCell>
                          <TableCell className="text-xs">{emp.probation_months || 3} months</TableCell>
                          <TableCell className="text-right">
                            {isHR && (
                              <Button
                                size="sm"
                                onClick={() => handleOpenLifecycle(emp, 'confirm_probation')}
                                className="text-xs h-7"
                              >
                                Confirm
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* Exit & Notice Period Tracker */}
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <UserMinus className="w-4 h-4 text-destructive" />
                    Resignation & Exit Handover Queue
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Employee</TableHead>
                        <TableHead className="text-xs">Expected Exit</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                        <TableHead className="text-xs text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employees.filter(e => e.status === 'on_notice').length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">
                            No employees currently on notice period.
                          </TableCell>
                        </TableRow>
                      ) : (
                        employees.filter(e => e.status === 'on_notice').map(emp => (
                          <TableRow key={emp.employee_id}>
                            <TableCell>
                              <div className="text-xs font-bold text-foreground">{emp.name}</div>
                              <div className="text-[11px] text-muted-foreground">{emp.designation}</div>
                            </TableCell>
                            <TableCell className="text-xs font-mono text-purple-400">
                              {emp.expected_exit_date || '—'}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] font-bold text-purple-400 border-purple-400/30">
                                ON NOTICE
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {isHR && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleOpenLifecycle(emp, 'relieve')}
                                  className="text-xs h-7 text-destructive border-destructive/30"
                                >
                                  Relieve
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 12B: SALARY STRUCTURES & PAYSLIPS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'salary_payslips' && canAccessPayroll && (
          <HrmsSalaryPayslipsSection
            callRpc={callRpc}
            isHR={isHR}
            showToast={showToast}
            companyDetails={companySettings}
          />
        )}

        {activeTab === 'tax_compliance' && canAccessPayroll && (
          <HrmsComplianceFnfSection
            employees={employees}
            callRpc={callRpc}
            isHR={isHR}
            showToast={showToast}
            companyDetails={companySettings}
          />
        )}

        {activeTab === 'pms' && (
          <HrmsPmsSection employees={employees} callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {activeTab === 'expenses_loans' && (
          <HrmsExpensesLoansSection
            employees={employees}
            callRpc={callRpc}
            isHR={isHR}
            canAccessPayroll={canAccessPayroll}
            canApproveExpense={hasUserPermission(user, 'expense_approve') || isHR}
            canMarkExpensePaid={hasUserPermission(user, 'expense_mark_paid') || canAccessPayroll}
            showToast={showToast}
          />
        )}

        {activeTab === 'assets' && (
          <HrmsAssetsSection employees={employees} callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {activeTab === 'helpdesk' && (
          <HrmsHelpdeskSection callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {activeTab === 'hr_letters' && (
          <HrmsLettersSection
            employees={employees}
            callRpc={callRpc}
            isHR={isHR}
            showToast={showToast}
            companyDetails={companySettings}
          />
        )}

        {activeTab === 'org_chart' && (
          <HrmsOrgChartSection callRpc={callRpc} />
        )}

        {activeTab === 'leave_automation' && (
          <HrmsLeaveAutomationSection callRpc={callRpc} isHR={isHR} showToast={showToast} />
        )}

        {activeTab === 'users_access' && (
          <HrmsUsersAccessSection showToast={showToast} />
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 13: REPORTS & ANALYTICS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Workforce, Leave & Payroll Analytics</h3>
                <p className="text-xs text-muted-foreground">Live operational metrics across attendance compliance, leave utilization, and monthly payroll cost</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const deptRows = dashboardData?.deptBreakdown || [];
                  exportToCSV('HRMS_Workforce_Analytics.csv', [
                    { label: 'Department', key: 'department' },
                    { label: 'Active Headcount', key: 'total_count' }
                  ], deptRows);
                  showToast('HR Workforce Analytics exported.');
                }}
                className="text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export Department CSV
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold">Attendance Compliance</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <div className="text-3xl font-bold text-primary">{dashboardData?.workforce?.attendancePercentage ?? 0}%</div>
                  <p className="text-xs text-muted-foreground mt-1">Today&apos;s verified attendance across active workforce</p>
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold">Absenteeism Rate</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <div className="text-3xl font-bold text-rose-500">
                    {dashboardData?.workforce?.active > 0
                      ? Math.round((dashboardData.workforce.absentToday / dashboardData.workforce.active) * 100)
                      : 0}%
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Unexcused missing check-ins today ({dashboardData?.workforce?.absentToday ?? 0})</p>
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold">Annual Approved Leaves</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <div className="text-3xl font-bold text-amber-500">{dashboardData?.leaveStats?.approvedDays ?? 0}d</div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {dashboardData?.leaveStats?.approved ?? 0} approved · {dashboardData?.leaveStats?.pending ?? 0} pending
                  </p>
                </CardContent>
              </Card>

              {canAccessPayroll && (
                <Card className="bg-card border-border shadow-xs">
                  <CardHeader className="p-4 border-b border-border">
                    <CardTitle className="text-xs font-bold">Current Month Net Payroll</CardTitle>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="text-2xl font-bold text-emerald-500">
                      ₹{analyticsPayslips.reduce((s, p) => s + Number(p.net_salary || 0), 0).toLocaleString('en-IN')}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {analyticsPayslips.filter(p => p.status === 'published').length}/{analyticsPayslips.length} payslips published
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold">Department Headcount Breakdown</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Department</TableHead>
                        <TableHead className="text-xs text-right">Active Staff</TableHead>
                        <TableHead className="text-xs text-right">Share</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(dashboardData?.deptBreakdown || []).length === 0 ? (
                        <TableRow><TableCell colSpan={3} className="text-center py-6 text-xs text-muted-foreground">No department records.</TableCell></TableRow>
                      ) : (
                        dashboardData.deptBreakdown.map(d => {
                          const total = dashboardData?.workforce?.active || 1;
                          return (
                            <TableRow key={d.department}>
                              <TableCell className="text-xs font-semibold">{d.department}</TableCell>
                              <TableCell className="text-xs text-right font-bold">{d.total_count}</TableCell>
                              <TableCell className="text-xs text-right text-muted-foreground">{Math.round((d.total_count / total) * 100)}%</TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border">
                  <CardTitle className="text-xs font-bold">Leave Utilization by Type</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Leave Type</TableHead>
                        <TableHead className="text-xs text-right">Requests</TableHead>
                        <TableHead className="text-xs text-right">Approved Days</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leaveTypes.length === 0 ? (
                        <TableRow><TableCell colSpan={3} className="text-center py-6 text-xs text-muted-foreground">No leave data.</TableCell></TableRow>
                      ) : (
                        leaveTypes.map(lt => {
                          const ofType = leaveRequests.filter(r => r.leave_type_code === lt.code);
                          const appDays = ofType.filter(r => r.status === 'approved').reduce((s, r) => s + Number(r.total_days || 0), 0);
                          return (
                            <TableRow key={lt.code}>
                              <TableCell className="text-xs font-semibold">{lt.name} ({lt.code})</TableCell>
                              <TableCell className="text-xs text-right">{ofType.length}</TableCell>
                              <TableCell className="text-xs text-right font-bold text-primary">{appDays}</TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 14: PAYROLL ATTENDANCE EXPORT */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'payroll_export' && (
          <div className="space-y-4">
            {/* Header & Filter Controls */}
            <div className="p-5 rounded-xl border border-border bg-card shadow-xs flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Month:</span>
                  <Select value={payrollMonth} onChange={(e) => setPayrollMonth(Number(e.target.value))} className="h-9 text-xs w-36">
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        {new Date(2026, i).toLocaleString('default', { month: 'long' })}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Year:</span>
                  <Select value={payrollYear} onChange={(e) => setPayrollYear(Number(e.target.value))} className="h-9 text-xs w-28">
                    {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </Select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Cut-Off:</span>
                  <Select value={payrollCutoffType} onChange={(e) => setPayrollCutoffType(e.target.value)} className="h-9 text-xs w-44">
                    <option value="calendar">Calendar Month (1st - 31st)</option>
                    <option value="26th_to_25th">26th to 25th Cycle</option>
                  </Select>
                </div>
              </div>

              {/* Lock & Export Actions */}
              <div className="flex items-center gap-2.5">
                {isHR && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLockAction(payrollData?.isLocked ? 'unlock' : 'lock');
                      setLockReason('');
                      setLockConfirmOpen(true);
                    }}
                    className={cn(
                      'text-xs gap-1.5 h-9 font-semibold',
                      payrollData?.isLocked ? 'text-amber-500 border-amber-500/30' : 'text-emerald-500 border-emerald-500/30'
                    )}
                  >
                    {payrollData?.isLocked ? (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        Locked (Click to Unlock)
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" />
                        Lock Attendance
                      </>
                    )}
                  </Button>
                )}

                <Button variant="outline" size="sm" onClick={handleExportPayrollCSV} className="gap-1.5 text-xs h-9">
                  <Download className="w-3.5 h-3.5" />
                  CSV Summary
                </Button>

                <Button size="sm" onClick={handleExportPayrollExcel} className="gap-1.5 text-xs h-9 shadow-xs bg-emerald-600 hover:bg-emerald-700 text-white">
                  <FileSpreadsheet className="w-4 h-4" />
                  Export Multi-Sheet Excel (.xls)
                </Button>
              </div>
            </div>

            {/* Attendance Calculation Grid */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                <div>
                  <CardTitle className="text-xs font-bold">
                    Payroll Attendance Register: {new Date(payrollYear, payrollMonth - 1).toLocaleString('default', { month: 'long' })} {payrollYear}
                  </CardTitle>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Period: {payrollData?.startDate} to {payrollData?.endDate} ({payrollData?.calendarDays} calendar days)
                  </p>
                </div>
                {payrollData?.isLocked && (
                  <Badge variant="outline" className="text-[10px] font-bold text-amber-500 border-amber-500/30 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Locked by {payrollData?.lockInfo?.locked_by}
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee ID</TableHead>
                      <TableHead className="text-xs">Name</TableHead>
                      <TableHead className="text-xs">Department</TableHead>
                      <TableHead className="text-xs text-right">Eligible</TableHead>
                      <TableHead className="text-xs text-right">Present</TableHead>
                      <TableHead className="text-xs text-right">Half Day</TableHead>
                      <TableHead className="text-xs text-right">Paid Lv</TableHead>
                      <TableHead className="text-xs text-right">LOP</TableHead>
                      <TableHead className="text-xs text-right">W/O</TableHead>
                      <TableHead className="text-xs text-right">Holidays</TableHead>
                      <TableHead className="text-xs text-right">Absent</TableHead>
                      <TableHead className="text-xs text-right font-bold text-primary">PAYABLE DAYS</TableHead>
                      <TableHead className="text-xs text-right">OT (Hrs)</TableHead>
                      <TableHead className="text-xs text-center">Alerts</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(!payrollData?.summary || payrollData.summary.length === 0) ? (
                      <TableRow>
                        <TableCell colSpan={14} className="text-center py-10 text-xs text-muted-foreground">
                          No payroll calculation records found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      payrollData.summary.map(row => (
                        <TableRow key={row.employee_id}>
                          <TableCell className="font-mono text-xs">{row.employee_id}</TableCell>
                          <TableCell className="text-xs font-bold text-foreground">{row.name}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{row.department}</TableCell>
                          <TableCell className="text-xs text-right font-semibold">{row.eligible_days}</TableCell>
                          <TableCell className="text-xs text-right text-emerald-500 font-semibold">{row.present_days}</TableCell>
                          <TableCell className="text-xs text-right text-amber-500">{row.half_days}</TableCell>
                          <TableCell className="text-xs text-right text-blue-400">{row.paid_leave_days}</TableCell>
                          <TableCell className="text-xs text-right text-rose-500">{row.unpaid_leave_days}</TableCell>
                          <TableCell className="text-xs text-right text-muted-foreground">{row.weekly_off_days}</TableCell>
                          <TableCell className="text-xs text-right text-muted-foreground">{row.paid_holiday_days}</TableCell>
                          <TableCell className="text-xs text-right text-rose-400 font-medium">{row.absent_days}</TableCell>
                          <TableCell className="text-xs text-right font-extrabold text-primary text-sm bg-primary/5">
                            {row.payable_days}
                          </TableCell>
                          <TableCell className="text-xs text-right font-mono">{row.overtime_hours}</TableCell>
                          <TableCell className="text-center">
                            {row.exceptions_count > 0 ? (
                              <Badge variant="outline" className="text-[10px] font-bold text-amber-500 border-amber-500/30">
                                {row.exceptions_count} Missing
                              </Badge>
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 inline" />
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Pending Expenses & Loans Summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-primary" /> Pending Expense Claims ({(approvalsSummary.expenses || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review &amp; View Docs
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.expenses || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending expense claims.</div>
                  ) : (
                    (approvalsSummary.expenses || []).slice(0, 5).map(exp => (
                      <div key={exp.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{exp.employee_name} <span className="text-muted-foreground font-normal">({exp.category})</span></div>
                          <div className="text-[11px] text-muted-foreground">{exp.expense_date} · {exp.description}</div>
                        </div>
                        <div className="font-mono font-bold text-primary shrink-0">₹{Number(exp.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary" /> Pending Salary Advances &amp; Loans ({(approvalsSummary.loans || []).length})
                  </CardTitle>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('expenses_loans')} className="h-7 text-[11px]">
                    Review Loans
                  </Button>
                </CardHeader>
                <CardContent className="p-3 space-y-2">
                  {(approvalsSummary.loans || []).length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">No pending advance or loan requests.</div>
                  ) : (
                    (approvalsSummary.loans || []).slice(0, 5).map(ln => (
                      <div key={ln.id} className="p-2.5 rounded-lg border border-border flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{ln.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground">{ln.total_installments} EMIs · {ln.reason}</div>
                        </div>
                        <div className="font-mono font-bold text-amber-500 shrink-0">₹{Number(ln.principal_amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────── */}
        {/* TAB 15: HRMS SETTINGS */}
        {/* ───────────────────────────────────────────────────────── */}
        {activeTab === 'settings' && (
          <div className="space-y-6 max-w-4xl">
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-5 border-b border-border">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Settings className="w-4 h-4 text-primary" />
                  General HRMS & Attendance Calculation Policies
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="font-semibold text-foreground">Standard Daily Work Hours</label>
                    <Input
                      type="number"
                      step="0.5"
                      value={hrmsSettings.standard_hours_per_day || '8.5'}
                      onChange={(e) => setHrmsSettings({ ...hrmsSettings, standard_hours_per_day: e.target.value })}
                      className="mt-1 h-9 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground mt-0.5">Hours required to qualify for full-day attendance.</p>
                  </div>

                  <div>
                    <label className="font-semibold text-foreground">Half-Day Threshold Hours</label>
                    <Input
                      type="number"
                      step="0.5"
                      value={hrmsSettings.half_day_min_hours || '4.5'}
                      onChange={(e) => setHrmsSettings({ ...hrmsSettings, half_day_min_hours: e.target.value })}
                      className="mt-1 h-9 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground mt-0.5">Minimum hours to qualify for half-day credit.</p>
                  </div>

                  <div>
                    <label className="font-semibold text-foreground">Late Arrival Grace Minutes</label>
                    <Input
                      type="number"
                      value={hrmsSettings.late_grace_minutes || '15'}
                      onChange={(e) => setHrmsSettings({ ...hrmsSettings, late_grace_minutes: e.target.value })}
                      className="mt-1 h-9 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground mt-0.5">Minutes allowed after shift start before marking late.</p>
                  </div>

                  <div>
                    <label className="font-semibold text-foreground">Late Penalty Rule (Count)</label>
                    <Input
                      type="number"
                      value={hrmsSettings.late_penalty_count || '3'}
                      onChange={(e) => setHrmsSettings({ ...hrmsSettings, late_penalty_count: e.target.value })}
                      className="mt-1 h-9 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground mt-0.5">Every N late arrivals deducts 0.5 days LOP from payable days.</p>
                  </div>
                </div>

                {/* Custom Employee ID Series */}
                <div className="pt-4 border-t border-border space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <Users className="w-3.5 h-3.5" />
                    Employee ID Series
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="font-semibold text-foreground">Employee ID Prefix</label>
                      <Input
                        value={hrmsSettings.employee_id_prefix ?? 'EMP-'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, employee_id_prefix: e.target.value })}
                        placeholder="e.g. LAIPL- or EMP-"
                        className="mt-1 h-9 text-xs font-mono"
                      />
                      <p className="text-[11px] text-muted-foreground mt-0.5">Default prefix when adding new employees (still editable per employee).</p>
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Next Sequence Number</label>
                      <Input
                        type="number"
                        min="1"
                        value={hrmsSettings.employee_id_next_seq || ''}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, employee_id_next_seq: e.target.value })}
                        placeholder="Auto (max + 1)"
                        className="mt-1 h-9 text-xs font-mono"
                      />
                      <p className="text-[11px] text-muted-foreground mt-0.5">Minimum starting number for next employee ID.</p>
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Zero-Pad Digits</label>
                      <Input
                        type="number"
                        min="1"
                        max="6"
                        value={hrmsSettings.employee_id_padding || '3'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, employee_id_padding: e.target.value })}
                        className="mt-1 h-9 text-xs font-mono"
                      />
                      <p className="text-[11px] text-muted-foreground mt-0.5">e.g. 3 → {`${hrmsSettings.employee_id_prefix ?? 'EMP-'}001`}</p>
                    </div>
                  </div>
                </div>

                {/* Automated Reminders & Comp-Off Rules */}
                <div className="pt-4 border-t border-border space-y-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5" />
                    Automated Punch & Birthday Reminders
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="font-semibold text-foreground">Punch Reminders</label>
                      <Select
                        value={String(hrmsSettings.enable_punch_reminders ?? '1') === 'false' || hrmsSettings.enable_punch_reminders === '0' ? '0' : '1'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, enable_punch_reminders: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      >
                        <option value="1">Enabled</option>
                        <option value="0">Disabled</option>
                      </Select>
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Punch-In Grace Reminder (Mins)</label>
                      <Input
                        type="number"
                        value={hrmsSettings.punch_in_reminder_minutes || '30'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, punch_in_reminder_minutes: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Punch-Out Grace Reminder (Mins)</label>
                      <Input
                        type="number"
                        value={hrmsSettings.punch_out_reminder_minutes || '30'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, punch_out_reminder_minutes: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Birthday Email Reminders</label>
                      <Select
                        value={String(hrmsSettings.enable_birthday_reminders ?? '1') === 'false' || hrmsSettings.enable_birthday_reminders === '0' ? '0' : '1'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, enable_birthday_reminders: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      >
                        <option value="1">Enabled</option>
                        <option value="0">Disabled</option>
                      </Select>
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Notify HR Team on Birthdays</label>
                      <Select
                        value={String(hrmsSettings.birthday_notify_hr ?? '1') === 'false' || hrmsSettings.birthday_notify_hr === '0' ? '0' : '1'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, birthday_notify_hr: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      >
                        <option value="1">Yes</option>
                        <option value="0">No</option>
                      </Select>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-border space-y-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5" />
                    Compensatory Off (Comp-Off) Rules
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <label className="font-semibold text-foreground">Comp-Off Validity (Days)</label>
                      <Input
                        type="number"
                        value={hrmsSettings.comp_off_validity_days || '90'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, comp_off_validity_days: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Min Hours (Full-Day Credit)</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={hrmsSettings.comp_off_min_hours_full || '8'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, comp_off_min_hours_full: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-foreground">Min Hours (Half-Day Credit)</label>
                      <Input
                        type="number"
                        step="0.5"
                        value={hrmsSettings.comp_off_min_hours_half || '4'}
                        onChange={(e) => setHrmsSettings({ ...hrmsSettings, comp_off_min_hours_half: e.target.value })}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {isHR && (
                  <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={runningReminders}
                      onClick={async () => {
                        setRunningReminders(true);
                        try {
                          const res = await callRpc('runHrmsAutomatedReminders', {});
                          const sentList = Array.isArray(res?.sent) ? res.sent : [];
                          const inCnt = sentList.filter(s => s.type === 'missed_punch_in').length;
                          const outCnt = sentList.filter(s => s.type === 'missed_punch_out').length;
                          const bdayCnt = sentList.filter(s => s.type?.startsWith('birthday')).length;
                          showToast(
                            `Reminders executed — Punch-In: ${inCnt}, Punch-Out: ${outCnt}, Birthday: ${bdayCnt}`
                          );
                          await loadAnnouncementsAndSettings();
                        } catch (err) {
                          alert(err.message || 'Failed to trigger reminders');
                        } finally {
                          setRunningReminders(false);
                        }
                      }}
                      className="text-xs gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {runningReminders ? 'Running Reminders...' : 'Send Automated Reminders Now'}
                    </Button>
                    <Button
                      onClick={async () => {
                        try {
                          await callRpc('saveHrmsSettings', hrmsSettings);
                          showToast('HRMS Settings saved successfully.');
                        } catch (err) {
                          alert(err.message || 'Failed to save HRMS settings');
                        }
                      }}
                      className="text-xs shadow-xs"
                    >
                      Save Policy Settings
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {isHR && (
              <Card className="bg-card border-border shadow-xs">
                <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Bell className="w-4 h-4 text-primary" />
                    Automated Reminder Notification Logs ({notificationLogs.length})
                  </CardTitle>
                  <Button variant="ghost" size="sm" onClick={loadAnnouncementsAndSettings} className="h-7 px-2 text-xs">
                    <RefreshCw className="w-3.5 h-3.5" />
                  </Button>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto max-h-80 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Date / Sent At</TableHead>
                        <TableHead className="text-xs">Type</TableHead>
                        <TableHead className="text-xs">Employee</TableHead>
                        <TableHead className="text-xs">Recipient</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {notificationLogs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">
                            No automated reminder logs recorded yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        notificationLogs.map(log => (
                          <TableRow key={log.id}>
                            <TableCell className="text-xs font-mono">{log.target_date || log.created_at}</TableCell>
                            <TableCell className="text-xs capitalize">{String(log.reminder_type || '').replace(/_/g, ' ')}</TableCell>
                            <TableCell className="text-xs">{log.employee_name || log.employee_id || '—'}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">{log.recipient_email}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn(
                                'text-[10px] font-bold uppercase',
                                log.status === 'sent' ? 'text-emerald-500 border-emerald-500/30' : 'text-amber-500 border-amber-500/30'
                              )}>
                                {log.status}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
          </div>
        )}

      </div>

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: ADD / EDIT EMPLOYEE */}
      {/* ───────────────────────────────────────────────────────── */}
      {employeeModalOpen && (
        <Dialog open={employeeModalOpen} onClose={() => setEmployeeModalOpen(false)}>
          <form
            onSubmit={handleSaveEmployee}
            className="max-w-2xl w-full bg-card border border-border rounded-xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden text-xs"
          >
            {/* Sticky Modal Header & Tabs */}
            <div className="px-6 pt-5 pb-3 border-b border-border bg-card shrink-0 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    {editingEmployee ? `Edit Employee: ${editingEmployee.name || editingEmployee.employee_id}` : 'Add New Employee'}
                  </h2>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    {editingEmployee ? editingEmployee.employee_id : 'Complete profile, job, KYC & portal invite'}
                  </p>
                </div>
                {editingEmployee && (
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {employeeFormData.status || 'active'}
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                {[
                  { id: 'profile', label: '1. Profile & Photo' },
                  { id: 'job', label: '2. Job & Shift' },
                  { id: 'bank', label: '3. Bank & KYC' },
                  { id: 'portal', label: '4. Portal & Invite' }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEmployeeModalTab(t.id)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer',
                      employeeModalTab === t.id
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Tab Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {employeeModalTab === 'profile' && (
                <>
                  <div className="flex items-center gap-4 p-3 rounded-lg bg-muted/30 border border-border">
                    {employeeFormData.photo_url ? (
                      <img
                        src={employeeFormData.photo_url}
                        alt={employeeFormData.name || 'Employee'}
                        className="w-14 h-14 rounded-full object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-sm font-bold text-primary shrink-0">
                        {(employeeFormData.name || 'EM').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-foreground">Employee Photo</div>
                      <p className="text-[11px] text-muted-foreground mb-2">Upload a profile photo (JPG, PNG, WebP up to 5 MB).</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-border bg-background hover:bg-muted cursor-pointer text-[11px] font-medium text-foreground">
                          <Camera className="w-3.5 h-3.5" />
                          {employeeFormData.photo_url ? 'Change Photo' : 'Add Photo'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleEmployeePhotoChange}
                            className="hidden"
                          />
                        </label>
                        {employeeFormData.photo_url && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px] text-destructive hover:text-destructive"
                            onClick={() => setEmployeeFormData(prev => ({ ...prev, photo_url: '' }))}
                          >
                            Remove Photo
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="font-medium text-foreground">Employee ID *</label>
                      <Input
                        value={employeeFormData.employee_id}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, employee_id: e.target.value })}
                        placeholder="e.g. LAIPL-035 or EMP-001"
                        className="mt-1 h-8 text-xs font-mono"
                      />
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Enter any custom Employee ID/series. Default prefix can be set in HRMS Settings.
                      </p>
                    </div>
                    <div>
                      <label className="font-medium text-foreground">Full Name *</label>
                      <Input
                        value={employeeFormData.name}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, name: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-medium text-foreground">Email</label>
                      <Input
                        type="email"
                        value={employeeFormData.email}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, email: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-medium text-foreground">Phone</label>
                      <Input
                        value={employeeFormData.phone}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, phone: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-medium text-foreground">Date of Birth</label>
                      <Input
                        type="date"
                        value={employeeFormData.date_of_birth}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, date_of_birth: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-medium text-foreground">Employment Status</label>
                      <Select
                        value={employeeFormData.status}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, status: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      >
                        <option value="active">Active</option>
                        <option value="on_leave">On Leave</option>
                        <option value="on_notice">On Notice</option>
                        <option value="inactive">Inactive</option>
                      </Select>
                    </div>
                  </div>
                </>
              )}

              {employeeModalTab === 'job' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="font-medium text-foreground">Department *</label>
                      <button
                        type="button"
                        onClick={() => setAddingCustomDept(v => !v)}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        {addingCustomDept ? 'Cancel' : '+ Add Custom'}
                      </button>
                    </div>
                    {addingCustomDept ? (
                      <div className="mt-1 flex items-center gap-1.5">
                        <Input
                          value={customDeptInput}
                          onChange={(e) => setCustomDeptInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomDepartment(); } }}
                          placeholder="e.g. Interior Fit-Out"
                          className="h-8 text-xs flex-1"
                          autoFocus
                        />
                        <Button type="button" size="sm" onClick={handleAddCustomDepartment} className="h-8 px-2.5 text-xs">
                          Add
                        </Button>
                      </div>
                    ) : (
                      <Select
                        value={employeeFormData.department}
                        onChange={(e) => setEmployeeFormData({ ...employeeFormData, department: e.target.value })}
                        className="mt-1 h-8 text-xs"
                      >
                        {departmentsList.map(d => <option key={d} value={d}>{d}</option>)}
                      </Select>
                    )}
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Designation *</label>
                    <Input
                      value={employeeFormData.designation}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, designation: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Employment Type</label>
                    <Select
                      value={employeeFormData.employment_type}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, employment_type: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="full_time">Full-Time</option>
                      <option value="contract">Contract</option>
                      <option value="intern">Intern / Trainee</option>
                      <option value="consultant">Consultant</option>
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Assigned Shift</label>
                    <Select
                      value={employeeFormData.shift_id}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, shift_id: Number(e.target.value) })}
                      className="mt-1 h-8 text-xs"
                    >
                      {shifts.length === 0 ? (
                        <option value={1}>General Shift (Default)</option>
                      ) : (
                        shifts.map(s => (
                          <option key={s.id} value={s.id}>{s.name} ({s.start_time} - {s.end_time})</option>
                        ))
                      )}
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Primary Project / Site</label>
                    <Select
                      value={employeeFormData.primary_project}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, primary_project: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="">Unassigned</option>
                      {projectList.map(p => <option key={p} value={p}>{p}</option>)}
                    </Select>
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Joining Date</label>
                    <Input
                      type="date"
                      value={employeeFormData.joining_date}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, joining_date: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Probation Period (Months)</label>
                    <Input
                      type="number"
                      value={employeeFormData.probation_months}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, probation_months: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="font-medium text-foreground">Weekly Off Day</label>
                    <Select
                      value={employeeFormData.weekly_off}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, weekly_off: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="Sunday">Sunday</option>
                      <option value="Monday">Monday</option>
                      <option value="Tuesday">Tuesday</option>
                      <option value="Wednesday">Wednesday</option>
                      <option value="Thursday">Thursday</option>
                      <option value="Friday">Friday</option>
                      <option value="Saturday">Saturday</option>
                    </Select>
                  </div>

                  <div className="md:col-span-2">
                    <label className="font-medium text-foreground">Reporting Manager</label>
                    <Select
                      value={employeeFormData.reporting_manager || ''}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, reporting_manager: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    >
                      <option value="">-- Select Reporting Manager --</option>
                      {(() => {
                        const opts = [];
                        const seen = new Set();
                        if (user?.email) {
                          const ue = user.email.trim().toLowerCase();
                          seen.add(ue);
                          opts.push({ email: user.email, label: `${user.name || 'Current Admin'} (${user.email})` });
                        }
                        employees.forEach((emp) => {
                          if (editingEmployee?.employee_id && emp.employee_id === editingEmployee.employee_id) return;
                          const em = (emp.user_email || emp.email || '').trim();
                          if (!em || seen.has(em.toLowerCase())) return;
                          seen.add(em.toLowerCase());
                          opts.push({
                            email: em,
                            label: `${emp.name}${emp.designation ? ` · ${emp.designation}` : ''} (${em})`
                          });
                        });
                        const cur = (employeeFormData.reporting_manager || '').trim();
                        if (cur && !seen.has(cur.toLowerCase())) {
                          opts.unshift({ email: cur, label: cur });
                        }
                        return opts.map((o) => (
                          <option key={o.email} value={o.email}>{o.label}</option>
                        ));
                      })()}
                    </Select>
                  </div>
                </div>
              )}

              {employeeModalTab === 'bank' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-medium text-foreground">Bank Name</label>
                    <Input
                      value={employeeFormData.bank_name}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, bank_name: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-foreground">Account Number</label>
                    <Input
                      value={employeeFormData.bank_account_no}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, bank_account_no: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-foreground">Bank IFSC</label>
                    <Input
                      value={employeeFormData.bank_ifsc}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, bank_ifsc: e.target.value })}
                      className="mt-1 h-8 text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-foreground">PAN Number</label>
                    <Input
                      value={employeeFormData.pan_no}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, pan_no: e.target.value })}
                      className="mt-1 h-8 text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-foreground">Aadhaar Number</label>
                    <Input
                      value={employeeFormData.aadhaar_no}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, aadhaar_no: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-foreground">UAN / PF Number</label>
                    <Input
                      value={employeeFormData.uan_no}
                      onChange={(e) => setEmployeeFormData({ ...employeeFormData, uan_no: e.target.value })}
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              {employeeModalTab === 'portal' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-muted/30 border border-border">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="createHrmsLogin"
                        checked={Boolean(employeeFormData.create_login || employeeFormData.send_invite)}
                        onChange={(e) => setEmployeeFormData({
                          ...employeeFormData,
                          create_login: e.target.checked,
                          send_invite: e.target.checked
                        })}
                      />
                      <label htmlFor="createHrmsLogin" className="font-medium text-foreground">
                        {editingEmployee
                          ? 'Create / update LWA portal login & send invite'
                          : 'Create LWA portal user login'}
                      </label>
                    </div>
                    {editingEmployee && (
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px] font-semibold',
                            editingEmployee.portal_status === 'active'
                              ? 'text-emerald-500 border-emerald-500/30'
                              : editingEmployee.portal_status === 'invited'
                                ? 'text-amber-500 border-amber-500/30'
                                : 'text-muted-foreground border-border'
                          )}
                        >
                          {editingEmployee.portal_status === 'active'
                            ? 'Portal Active'
                            : editingEmployee.portal_status === 'invited'
                              ? 'Invite Sent'
                              : 'No Portal Login'}
                        </Badge>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={sendingInvite || !employeeFormData.email?.trim()}
                          onClick={handleSendEmployeeInvite}
                          className="h-7 px-2.5 text-[11px] gap-1"
                        >
                          <Send className="w-3 h-3" />
                          {sendingInvite
                            ? 'Sending...'
                            : (editingEmployee.portal_status === 'active' || editingEmployee.portal_status === 'invited')
                              ? 'Resend Invite'
                              : 'Send Invite'}
                        </Button>
                      </div>
                    )}
                  </div>

                  {!employeeFormData.email?.trim() && (
                    <p className="text-[11px] text-amber-500">
                      Add the employee&apos;s email in Profile &amp; Photo tab to send a portal invitation.
                    </p>
                  )}

                  {(employeeFormData.create_login || employeeFormData.send_invite) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="font-medium text-foreground">Initial Login Password (Optional)</label>
                        <Input
                          type="text"
                          value={employeeFormData.login_password}
                          onChange={(e) => setEmployeeFormData({ ...employeeFormData, login_password: e.target.value })}
                          placeholder="Min 8 chars (or set via invite link)"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <label className="font-medium text-foreground">Portal Role</label>
                        <Select
                          value={(employeeFormData.login_roles && employeeFormData.login_roles[0]) || 'employee'}
                          onChange={(e) => setEmployeeFormData({ ...employeeFormData, login_roles: [e.target.value] })}
                          className="mt-1 h-8 text-xs"
                        >
                          <option value="employee">Employee (Self-Service)</option>
                          <option value="site_supervisor">Site Supervisor</option>
                          <option value="pm">Project Manager</option>
                          <option value="hr">HR / Admin</option>
                        </Select>
                      </div>
                      <div className="md:col-span-2 flex items-center gap-2">
                        <input
                          type="checkbox"
                          id="sendHrmsInvite"
                          checked={employeeFormData.send_invite !== false}
                          onChange={(e) => setEmployeeFormData({ ...employeeFormData, send_invite: e.target.checked })}
                        />
                        <label htmlFor="sendHrmsInvite" className="text-xs text-muted-foreground">
                          Send portal invitation &amp; onboarding link to employee&apos;s email automatically
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Modal Footer */}
            <div className="px-6 py-3.5 border-t border-border bg-muted/20 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-muted-foreground">
                {employeeFormData.name ? `${employeeFormData.name} (${employeeFormData.employee_id || 'New'})` : 'New Employee'}
              </span>
              <div className="flex items-center gap-2">
                {isHR && hideTabsBar && (
                  <Button size="sm" onClick={handleOpenAddEmployee} className="gap-1.5 text-xs h-9 shadow-xs">
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Employee
                  </Button>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setEmployeeModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Employee
                </Button>
              </div>
            </div>
          </form>
        </Dialog>
      )}

      {/* IN-APP CONFIRM DIALOG */}
      {confirmDialog && (
        <Dialog open={!!confirmDialog} onClose={() => setConfirmDialog(null)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">{confirmDialog.title}</h3>
                <p className="text-xs text-muted-foreground mt-1">{confirmDialog.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDialog(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={async () => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  if (fn) await fn();
                }}
              >
                {confirmDialog.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: REVIEW LEAVE */}
      {/* ───────────────────────────────────────────────────────── */}
      {leaveReviewModalOpen && selectedLeaveReq && (
        <Dialog open={leaveReviewModalOpen} onClose={() => setLeaveReviewModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Review Leave Application</h2>

            <div className="text-xs space-y-1.5 p-3 rounded-lg bg-muted/30 border border-border">
              <div><span className="text-muted-foreground">Employee:</span> <span className="font-bold text-foreground">{selectedLeaveReq.employee_name} ({selectedLeaveReq.employee_id})</span></div>
              <div><span className="text-muted-foreground">Leave Type:</span> <span className="font-semibold text-foreground">{selectedLeaveReq.leave_type_name}</span></div>
              <div><span className="text-muted-foreground">Dates:</span> <span className="font-mono text-foreground">{selectedLeaveReq.start_date} to {selectedLeaveReq.end_date} ({selectedLeaveReq.total_days} days)</span></div>
              <div><span className="text-muted-foreground">Reason:</span> <span className="text-foreground">{selectedLeaveReq.reason}</span></div>
            </div>

            <div>
              <label className="text-xs font-medium text-foreground">Approver Remarks</label>
              <Textarea
                placeholder="Optional remarks..."
                value={leaveReviewRemarks}
                onChange={(e) => setLeaveReviewRemarks(e.target.value)}
                className="mt-1 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button variant="outline" size="sm" disabled={reviewingLeave} onClick={() => setLeaveReviewModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={reviewingLeave}
                onClick={() => handleSubmitLeaveReview('reject')}
                className="text-xs text-rose-500 border-rose-500/30"
              >
                {reviewingLeave ? 'Submitting...' : 'Reject Leave'}
              </Button>
              <Button
                size="sm"
                disabled={reviewingLeave}
                onClick={() => handleSubmitLeaveReview('approve')}
                className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {reviewingLeave ? 'Approving...' : 'Approve Leave'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: APPLY LEAVE */}
      {/* ───────────────────────────────────────────────────────── */}
      {applyLeaveModalOpen && (
        <Dialog open={applyLeaveModalOpen} onClose={() => setApplyLeaveModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Apply for Leave</h2>

            <form onSubmit={handleApplyLeave} className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-foreground">Employee</label>
                <Select
                  value={leaveFormData.employee_id}
                  onChange={(e) => setLeaveFormData({ ...leaveFormData, employee_id: e.target.value })}
                  className="mt-1 h-8 text-xs"
                >
                  <option value="">Select Employee...</option>
                  {employees.map(e => (
                    <option key={e.employee_id} value={e.employee_id}>
                      {e.name} ({e.employee_id})
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="font-medium text-foreground">Leave Type</label>
                <Select
                  value={leaveFormData.leave_type_code}
                  onChange={(e) => setLeaveFormData({ ...leaveFormData, leave_type_code: e.target.value })}
                  className="mt-1 h-8 text-xs"
                >
                  {leaveTypes.map(t => (
                    <option key={t.code} value={t.code}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Start Date</label>
                  <Input
                    type="date"
                    required
                    value={leaveFormData.start_date}
                    onChange={(e) => setLeaveFormData({ ...leaveFormData, start_date: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">End Date</label>
                  <Input
                    type="date"
                    required
                    value={leaveFormData.end_date}
                    onChange={(e) => setLeaveFormData({ ...leaveFormData, end_date: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium text-foreground">Reason for Leave *</label>
                <Textarea
                  required
                  placeholder="Reason..."
                  value={leaveFormData.reason}
                  onChange={(e) => setLeaveFormData({ ...leaveFormData, reason: e.target.value })}
                  className="mt-1 text-xs"
                />
              </div>

              <div className="pt-2 border-t border-border flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setApplyLeaveModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Submit Request
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: LOCK / UNLOCK ATTENDANCE CONFIRMATION */}
      {/* ───────────────────────────────────────────────────────── */}
      {lockConfirmOpen && (
        <Dialog open={lockConfirmOpen} onClose={() => setLockConfirmOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">
              {lockAction === 'lock' ? 'Lock Monthly Attendance' : 'Unlock Monthly Attendance'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {lockAction === 'lock'
                ? `Locking attendance for ${payrollMonth}/${payrollYear} prevents further modifications to punch and leave records for this period.`
                : `Unlocking attendance allows HR administrators to make retroactive adjustments. An audit record will be logged.`}
            </p>

            <div>
              <label className="text-xs font-medium text-foreground">Reason / Audit Notes *</label>
              <Textarea
                required
                placeholder="Enter justification..."
                value={lockReason}
                onChange={(e) => setLockReason(e.target.value)}
                className="mt-1 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button variant="outline" size="sm" onClick={() => setLockConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleTogglePayrollLock}
                disabled={!lockReason.trim()}
                className={lockAction === 'lock' ? 'bg-primary' : 'bg-amber-600 hover:bg-amber-700 text-white'}
              >
                Confirm {lockAction === 'lock' ? 'Lock' : 'Unlock'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: LIFECYCLE (PROBATION / EXIT) */}
      {/* ───────────────────────────────────────────────────────── */}
      {lifecycleModalOpen && lifecycleTarget && (
        <Dialog open={lifecycleModalOpen} onClose={() => setLifecycleModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">
              Employee Lifecycle: {lifecycleTarget.name}
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-foreground">Lifecycle Action</label>
                <Select
                  value={lifecycleAction}
                  onChange={(e) => setLifecycleAction(e.target.value)}
                  className="mt-1 h-8 text-xs"
                >
                  <option value="confirm_probation">Confirm Probation (Full-Time)</option>
                  <option value="extend_probation">Extend Probation</option>
                  <option value="resignation">Log Resignation & Start Notice Period</option>
                  <option value="relieve">Relieve Employee & Complete Clearance</option>
                  <option value="terminate">Terminate Employment (Mark Inactive)</option>
                  <option value="reactivate">Reactivate Employee Profile</option>
                </Select>
              </div>

              <div>
                <label className="font-medium text-foreground">Effective Date</label>
                <Input
                  type="date"
                  value={lifecycleDate}
                  onChange={(e) => setLifecycleDate(e.target.value)}
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-foreground">Notes / Handover Remarks</label>
                <Textarea
                  placeholder="Notes..."
                  value={lifecycleNotes}
                  onChange={(e) => setLifecycleNotes(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button variant="outline" size="sm" onClick={() => setLifecycleModalOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={handleSubmitLifecycle}>
                  Update Status
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: ADD SHIFT */}
      {/* ───────────────────────────────────────────────────────── */}
      {shiftModalOpen && (
        <Dialog open={shiftModalOpen} onClose={() => setShiftModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">{shiftFormData.id ? 'Edit Work Shift' : 'Add Work Shift'}</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await callRpc('saveHrmsShift', shiftFormData);
                  showToast(shiftFormData.id ? 'Shift updated' : 'Shift created');
                  setShiftModalOpen(false);
                  setShiftFormData({
                    id: null, name: '', code: '', start_time: '09:30', end_time: '18:30',
                    grace_minutes: 15, half_day_hours: 4.5, full_day_hours: 8.5,
                    break_minutes: 60, is_overnight: false, is_default: false
                  });
                  loadShiftsAndHolidays();
                } catch (err) {
                  alert(err.message || 'Failed to save shift');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="font-medium text-foreground">Shift Name *</label>
                <Input
                  required
                  placeholder="e.g. Morning Shift"
                  value={shiftFormData.name}
                  onChange={(e) => setShiftFormData({ ...shiftFormData, name: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Start Time</label>
                  <Input
                    type="time"
                    required
                    value={shiftFormData.start_time}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, start_time: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">End Time</label>
                  <Input
                    type="time"
                    required
                    value={shiftFormData.end_time}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, end_time: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Grace (Mins)</label>
                  <Input
                    type="number"
                    value={shiftFormData.grace_minutes}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, grace_minutes: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Full Day (Hrs)</label>
                  <Input
                    type="number"
                    step="0.5"
                    value={shiftFormData.full_day_hours}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, full_day_hours: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(shiftFormData.is_overnight)}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, is_overnight: e.target.checked })}
                  />
                  <span className="font-medium text-foreground">Overnight Shift</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(shiftFormData.is_default)}
                    onChange={(e) => setShiftFormData({ ...shiftFormData, is_default: e.target.checked })}
                  />
                  <span className="font-medium text-foreground">Set as Default</span>
                </label>
              </div>
              <div className="pt-2 border-t border-border flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShiftModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Shift
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: ADD HOLIDAY */}
      {/* ───────────────────────────────────────────────────────── */}
      {holidayModalOpen && (
        <Dialog open={holidayModalOpen} onClose={() => setHolidayModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">
              {holidayFormData.id ? 'Edit Company Holiday' : 'Add Company Holiday'}
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await callRpc('saveHrmsHoliday', holidayFormData);
                  showToast(holidayFormData.id ? 'Holiday updated' : 'Holiday added');
                  setHolidayModalOpen(false);
                  loadShiftsAndHolidays();
                } catch (err) {
                  alert(err.message || 'Failed to save holiday');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="font-medium text-foreground">Title *</label>
                <Input
                  required
                  placeholder="e.g. Diwali"
                  value={holidayFormData.title}
                  onChange={(e) => setHolidayFormData({ ...holidayFormData, title: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-foreground">Date *</label>
                <Input
                  type="date"
                  required
                  value={holidayFormData.date}
                  onChange={(e) => setHolidayFormData({ ...holidayFormData, date: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Category</label>
                  <Select
                    value={holidayFormData.type}
                    onChange={(e) => setHolidayFormData({ ...holidayFormData, type: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="national">National Holiday</option>
                    <option value="gazetted">Gazetted / Festival</option>
                    <option value="restricted">Restricted / Optional</option>
                    <option value="company">Company Specific</option>
                  </Select>
                </div>
                <div>
                  <label className="font-medium text-foreground">Location / Applicability</label>
                  <Input
                    value={holidayFormData.location || 'All'}
                    onChange={(e) => setHolidayFormData({ ...holidayFormData, location: e.target.value })}
                    placeholder="All Sites / HQ"
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="font-medium text-foreground">Description (Optional)</label>
                <Textarea
                  value={holidayFormData.description || ''}
                  onChange={(e) => setHolidayFormData({ ...holidayFormData, description: e.target.value })}
                  placeholder="Optional details or applicability notes..."
                  className="mt-1 text-xs"
                />
              </div>
              <div className="pt-2 border-t border-border flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setHolidayModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  {holidayFormData.id ? 'Update Holiday' : 'Add Holiday'}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: NEW ANNOUNCEMENT */}
      {/* ───────────────────────────────────────────────────────── */}
      {announcementModalOpen && (
        <Dialog open={announcementModalOpen} onClose={() => setAnnouncementModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">New Notice / Policy Announcement</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await callRpc('saveHrmsAnnouncement', announcementFormData);
                  showToast('Notice published');
                  setAnnouncementModalOpen(false);
                  setAnnouncementFormData({ title: '', content: '', category: 'policy', is_pinned: false });
                  loadAnnouncementsAndSettings();
                } catch (err) {
                  alert(err.message || 'Failed to publish announcement');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="font-medium text-foreground">Title *</label>
                <Input
                  required
                  placeholder="Notice Headline"
                  value={announcementFormData.title}
                  onChange={(e) => setAnnouncementFormData({ ...announcementFormData, title: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-medium text-foreground">Content *</label>
                <Textarea
                  required
                  placeholder="Notice details..."
                  value={announcementFormData.content}
                  onChange={(e) => setAnnouncementFormData({ ...announcementFormData, content: e.target.value })}
                  className="mt-1 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="pinNotice"
                  checked={announcementFormData.is_pinned}
                  onChange={(e) => setAnnouncementFormData({ ...announcementFormData, is_pinned: e.target.checked })}
                />
                <label htmlFor="pinNotice" className="font-medium text-foreground">Pin Notice to Dashboard</label>
              </div>
              <div className="pt-2 border-t border-border flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAnnouncementModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Publish Notice
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* ───────────────────────────────────────────────────────── */}
      {/* MODAL: CONFIGURE LEAVE TYPES & APPLY TO EMPLOYEES */}
      {/* ───────────────────────────────────────────────────────── */}
      {leaveTypeModalOpen && (
        <Dialog open={leaveTypeModalOpen} onClose={() => setLeaveTypeModalOpen(false)}>
          <div className="p-6 max-w-2xl w-full max-h-[85vh] overflow-y-auto bg-card border border-border rounded-xl shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-bold text-foreground">Configure Leave Types &amp; Quotas</h2>
                <p className="text-[11px] text-muted-foreground">Define leave categories and apply annual quotas across all active employees</p>
              </div>
            </div>

            <div className="border border-border rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Code</TableHead>
                    <TableHead className="text-xs">Name</TableHead>
                    <TableHead className="text-xs text-right">Annual Quota</TableHead>
                    <TableHead className="text-xs text-right">Carry Fwd</TableHead>
                    <TableHead className="text-xs">Type</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs text-right">Edit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allLeaveTypes.map(lt => (
                    <TableRow key={lt.code}>
                      <TableCell className="text-xs font-mono font-bold">{lt.code}</TableCell>
                      <TableCell className="text-xs font-medium">{lt.name}</TableCell>
                      <TableCell className="text-xs text-right">{lt.default_quota_annual}d</TableCell>
                      <TableCell className="text-xs text-right">{lt.carry_forward_max || 0}d</TableCell>
                      <TableCell className="text-xs">{lt.is_paid ? 'Paid' : 'Unpaid (LOP)'}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-[10px]', lt.is_active ? 'text-emerald-500 border-emerald-500/30' : 'text-slate-500')}>
                          {lt.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setLeaveTypeForm({
                            code: lt.code,
                            name: lt.name,
                            default_quota_annual: lt.default_quota_annual ?? 0,
                            carry_forward_max: lt.carry_forward_max ?? 0,
                            is_paid: Boolean(lt.is_paid),
                            requires_doc: Boolean(lt.requires_doc),
                            is_active: Boolean(lt.is_active),
                            apply_to_employees: true,
                            sync_existing_quota: false,
                            isEditing: true
                          })}
                          className="h-7 px-2 text-xs"
                        >
                          Edit
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <form onSubmit={handleSaveLeaveType} className="space-y-3 text-xs pt-2 border-t border-border">
              <div className="font-bold text-foreground">{leaveTypeForm.isEditing ? `Edit Leave Type (${leaveTypeForm.code})` : 'Add New Leave Type'}</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div>
                  <label className="font-medium text-foreground">Code *</label>
                  <Input
                    required
                    disabled={leaveTypeForm.isEditing}
                    placeholder="e.g. ML / PL"
                    value={leaveTypeForm.code}
                    onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, code: e.target.value.toUpperCase() })}
                    className="mt-1 h-8 text-xs font-mono uppercase"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="font-medium text-foreground">Leave Name *</label>
                  <Input
                    required
                    placeholder="e.g. Maternity / Paternity Leave"
                    value={leaveTypeForm.name}
                    onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, name: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <div>
                  <label className="font-medium text-foreground">Annual Quota (Days)</label>
                  <Input
                    type="number"
                    step="0.5"
                    min="0"
                    value={leaveTypeForm.default_quota_annual}
                    onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, default_quota_annual: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-center">
                <div>
                  <label className="font-medium text-foreground">Carry Forward Max</label>
                  <Input
                    type="number"
                    min="0"
                    value={leaveTypeForm.carry_forward_max}
                    onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, carry_forward_max: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input type="checkbox" checked={leaveTypeForm.is_paid} onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, is_paid: e.target.checked })} />
                  <span>Paid Leave</span>
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input type="checkbox" checked={leaveTypeForm.requires_doc} onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, requires_doc: e.target.checked })} />
                  <span>Requires Document</span>
                </label>
                <label className="flex items-center gap-2 pt-4 cursor-pointer">
                  <input type="checkbox" checked={leaveTypeForm.is_active} onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, is_active: e.target.checked })} />
                  <span>Active</span>
                </label>
              </div>

              <div className="p-3 rounded-lg bg-muted/40 border border-border space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-foreground">
                  <input type="checkbox" checked={leaveTypeForm.apply_to_employees} onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, apply_to_employees: e.target.checked })} />
                  <span>Apply &amp; initialize this leave type for all active employees ({new Date().getUTCFullYear()})</span>
                </label>
                {leaveTypeForm.apply_to_employees && (
                  <label className="flex items-center gap-2 pl-5 cursor-pointer text-muted-foreground">
                    <input type="checkbox" checked={leaveTypeForm.sync_existing_quota} onChange={(e) => setLeaveTypeForm({ ...leaveTypeForm, sync_existing_quota: e.target.checked })} />
                    <span>Also overwrite existing employee annual quota for this year (recalculates remaining balance)</span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setLeaveTypeModalOpen(false)}>
                  Close
                </Button>
                <Button type="submit" size="sm" disabled={savingLeaveType}>
                  {savingLeaveType ? 'Saving & Applying...' : (leaveTypeForm.isEditing ? 'Update & Apply' : 'Save & Apply Leave Type')}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* Selfie & GPS Verification Modals */}
      <Dialog
        open={!!hrSelfieModal}
        onClose={() => setHrSelfieModal(null)}
        title={hrSelfieModal?.title || 'Attendance Selfie'}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="aspect-4/3 rounded-2xl overflow-hidden bg-black flex items-center justify-center border border-border">
            {hrSelfieModal?.src && (
              <img src={hrSelfieModal.src} alt="Attendance Selfie" className="w-full h-full object-contain" />
            )}
          </div>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setHrSelfieModal(null)}>Close</Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={!!hrMapModal}
        onClose={() => setHrMapModal(null)}
        title={hrMapModal?.title || 'GPS Verification Map'}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          {hrMapModal && (() => {
            const numLat = Number(hrMapModal.lat) || 0;
            const numLng = Number(hrMapModal.lng) || 0;
            const minLng = (numLng - 0.005).toFixed(6);
            const minLat = (numLat - 0.005).toFixed(6);
            const maxLng = (numLng + 0.005).toFixed(6);
            const maxLat = (numLat + 0.005).toFixed(6);
            return (
              <>
                <div className="h-72 rounded-2xl overflow-hidden border border-border bg-muted">
                  <iframe
                    title="Location Map"
                    width="100%"
                    height="100%"
                    frameBorder="0"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${minLng},${minLat},${maxLng},${maxLat}&layer=mapnik&marker=${numLat.toFixed(6)},${numLng.toFixed(6)}`}
                  />
                </div>
                <div className="p-3 bg-muted/40 rounded-xl border border-border text-xs space-y-1">
                  <div className="font-semibold text-foreground">{hrMapModal.address}</div>
                  <div className="text-muted-foreground font-mono text-[11px]">
                    Coordinates: {numLat.toFixed(6)}, {numLng.toFixed(6)}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${numLat},${numLng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-primary hover:underline flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in Google Maps
                  </a>
                  <Button variant="outline" size="sm" onClick={() => setHrMapModal(null)}>Close</Button>
                </div>
              </>
            );
          })()}
        </div>
      </Dialog>

    </div>
  );
}

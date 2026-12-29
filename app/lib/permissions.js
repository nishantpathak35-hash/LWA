// Centralized User-Wise Permissions & Approval Authority Definitions
// Used by both server APIs (hrms, hrms-enterprise, auth) and client UI (Settings, Sidebar, HrmsView).

import { isSuperAdmin } from './config.js';

export const APPROVAL_PERMISSIONS = [
  { key: 'leave_approve', label: 'Leave Approve / Reject', group: 'HRMS Approvals', desc: 'Approve or reject employee leave requests' },
  { key: 'attendance_approve', label: 'Attendance & Comp-Off Approve', group: 'HRMS Approvals', desc: 'Approve punch regularisations and comp-off requests' },
  { key: 'expense_approve', label: 'Expense / Reimbursement Approve', group: 'HRMS Approvals', desc: 'Approve or reject employee expense claims' },
  { key: 'expense_mark_paid', label: 'Expense Mark as Paid (Finance)', group: 'Finance Approvals', desc: 'Mark approved expense claims as paid/reimbursed' },
  { key: 'loan_approve', label: 'Loans & Advances Approve', group: 'Finance Approvals', desc: 'Approve or reject employee salary advances & loans' },
  { key: 'payroll_manage', label: 'Payroll Run, Lock & Publish', group: 'Finance Approvals', desc: 'Generate payslips, lock attendance & publish payroll' },
  { key: 'fnf_approve', label: 'F&F Settlement Finalize & Pay', group: 'Finance Approvals', desc: 'Calculate, finalize & mark F&F settlements paid' },
  { key: 'pms_approve', label: 'PMS Appraisal & Increment Apply', group: 'HRMS Approvals', desc: 'Final HR review & apply salary hike to structure' },
  { key: 'pts_payment_approve', label: 'PTS Payment Request Approve', group: 'PTS Approvals', desc: 'Approve vendor payment requests in PTS' },
  { key: 'pts_payment_remit', label: 'PTS Payment Remittance', group: 'PTS Approvals', desc: 'Remit / mark vendor payments as disbursed' },
  { key: 'pts_po_approve', label: 'PTS Purchase Order Approve', group: 'PTS Approvals', desc: 'Approve Purchase Orders & revisions' }
];

export const FINANCE_FEATURE_PERMISSIONS = [
  { key: 'view_payroll', label: 'View Payroll, Salary & Payslips', desc: 'Access Salary Structures, Payslips & Payroll Export' },
  { key: 'view_tax_compliance', label: 'View Tax, PF/ESIC & F&F', desc: 'Access TDS Regime, Form 16, PF ECR & F&F module' },
  { key: 'view_pts_finance', label: 'View PTS Finance & Reports', desc: 'Access Invoices, Payments & Financial Reports' },
  { key: 'manage_assets', label: 'Manage Company Assets', desc: 'Add, allocate, and return company equipment' }
];

export const PTS_MODULE_KEYS = [
  { key: 'dashboard', label: 'PTS Dashboard' },
  { key: 'projects', label: 'Projects / Clients / BOQ' },
  { key: 'vendors', label: 'Vendors' },
  { key: 'purchase_orders', label: 'Purchase Orders' },
  { key: 'grn', label: 'Site GRN Portal' },
  { key: 'payments', label: 'Invoices & Payments' },
  { key: 'reports', label: 'Financial Reports' },
  { key: 'hrms', label: 'HRMS Portal' },
  { key: 'settings', label: 'Admin Settings' }
];

export const HRMS_SUBMODULE_KEYS = [
  { key: 'dashboard', label: 'HRMS Dashboard' },
  { key: 'directory', label: 'Employee Directory' },
  { key: 'allocation', label: 'Site & Project Allocation' },
  { key: 'documents', label: 'Employee Documents' },
  { key: 'onboarding_exit', label: 'Onboarding & Exit' },
  { key: 'hr_letters', label: 'HR Letters' },
  { key: 'attendance', label: 'Daily Attendance' },
  { key: 'live_tracking', label: 'Live Site Tracking' },
  { key: 'leave', label: 'Leave Management' },
  { key: 'leave_automation', label: 'Accrual & Workflows' },
  { key: 'comp_off', label: 'Compensatory Off' },
  { key: 'shifts', label: 'Shifts & Roster' },
  { key: 'holidays', label: 'Holiday Calendar' },
  { key: 'approvals', label: 'Approvals Center' },
  { key: 'salary_payslips', label: 'Salary & Payslips' },
  { key: 'tax_compliance', label: 'Tax, PF ECR & F&F' },
  { key: 'expenses_loans', label: 'Expenses & Advances' },
  { key: 'payroll_export', label: 'Payroll Export' },
  { key: 'pms', label: 'Performance & OKRs' },
  { key: 'assets', label: 'Company Assets' },
  { key: 'helpdesk', label: 'HR Helpdesk' },
  { key: 'org_chart', label: 'Org Chart' },
  { key: 'policies', label: 'Notices & Policies' },
  { key: 'analytics', label: 'Reports & Analytics' },
  { key: 'settings', label: 'HRMS Settings' }
];

const HRMS_TAB_ALIASES = {
  directory: 'employees',
  employees: 'directory',
  leave: 'leaves',
  leaves: 'leave'
};

export function parseUserPermissions(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function getRoleDefaultPermission(roles = [], key) {
  const normRoles = roles.map(r => String(r).toLowerCase().trim());
  const isAdminOrDirector = normRoles.some(r => ['admin', 'director'].includes(r));
  if (isAdminOrDirector) return true;

  const isHR = normRoles.some(r => ['hr', 'hr_admin', 'operations'].includes(r));
  const isFinance = normRoles.some(r => ['finance', 'accountant'].includes(r));
  const isProc = normRoles.some(r => ['proc', 'procurement', 'maker'].includes(r));
  const isManager = normRoles.some(r => ['pm', 'manager', 'site_supervisor'].includes(r));

  switch (key) {
    case 'leave_approve':
    case 'attendance_approve':
    case 'pms_approve':
    case 'manage_assets':
      return isHR;
    case 'expense_approve':
      return isHR || isFinance;
    case 'expense_mark_paid':
    case 'loan_approve':
    case 'payroll_manage':
    case 'fnf_approve':
    case 'view_payroll':
    case 'view_tax_compliance':
      return isHR || isFinance;
    case 'pts_payment_approve':
      return isFinance || isProc;
    case 'pts_payment_remit':
    case 'view_pts_finance':
      return isFinance;
    case 'pts_po_approve':
      return isFinance;
    case 'hrms':
      return isHR || isFinance || isManager;
    default:
      return false;
  }
}

/**
 * Evaluate a user-wise permission key with SuperAdmin & role-default fallback.
 * Explicit boolean in user.permissions[key] always overrides role defaults (except SuperAdmin).
 */
export function hasUserPermission(user, key, activeRole = null) {
  if (!user) return false;
  const email = user.email || (typeof user === 'string' ? user : '');
  if (!activeRole && isSuperAdmin(email)) return true;

  const perms = parseUserPermissions(user.permissions);
  if (typeof perms[key] === 'boolean' && !activeRole) {
    return perms[key];
  }
  if (perms.pts_tabs && typeof perms.pts_tabs[key] === 'boolean' && !activeRole) {
    return perms.pts_tabs[key];
  }

  const roles = activeRole ? [activeRole] : (user.roles || []);
  return getRoleDefaultPermission(roles, key);
}

/**
 * Check if a user can view a specific HRMS submodule tab.
 * Explicit user.permissions.hrms_tabs[tabId] === true/false overrides role defaults.
 */
export function canViewHrmsSubmodule(user, tabId, activeRole = null) {
  if (!user) return false;
  const email = user.email || (typeof user === 'string' ? user : '');
  const isSuper = !activeRole && isSuperAdmin(email);
  if (tabId === 'users_access') return isSuper;
  if (isSuper) return true;

  const perms = parseUserPermissions(user.permissions);
  if (perms.hrms_tabs && !activeRole) {
    if (typeof perms.hrms_tabs[tabId] === 'boolean') {
      return perms.hrms_tabs[tabId];
    }
    const alias = HRMS_TAB_ALIASES[tabId];
    if (alias && typeof perms.hrms_tabs[alias] === 'boolean') {
      return perms.hrms_tabs[alias];
    }
  }

  const normRoles = (activeRole ? [activeRole] : (user.roles || [])).map(r => String(r).toLowerCase().trim());
  const isHrSuiteRole = normRoles.some(r => ['admin', 'director', 'hr', 'hr_admin', 'operations'].includes(r));

  if (tabId === 'salary_payslips' || tabId === 'tax_compliance' || tabId === 'payroll_export') {
    if (hasUserPermission(user, 'view_payroll', activeRole) || hasUserPermission(user, 'payroll_manage', activeRole)) {
      return true;
    }
    if (isHrSuiteRole && typeof perms.view_payroll !== 'boolean' && typeof perms.payroll_manage !== 'boolean') {
      return true;
    }
    return false;
  }
  if (tabId === 'settings') {
    return isHrSuiteRole;
  }
  if (isHrSuiteRole) return true;
  return hasUserPermission(user, 'hrms', activeRole);
}

/**
 * Returns true when a user should be strictly confined to the standalone /grn portal
 * (zero access to PTS Dashboard, PO financials, Invoices, Payments, Reports, or Settings).
 */
export function isGrnOnlyUser(user) {
  if (!user) return false;
  const email = user.email || (typeof user === 'string' ? user : '');
  if (email && isSuperAdmin(email)) return false;

  const roles = (user.roles || []).map(r => String(r || '').toLowerCase().trim());
  if (roles.some(r => ['admin', 'director', 'finance', 'accountant', 'procurement', 'proc'].includes(r))) {
    return false;
  }

  if (roles.some(r => ['grn', 'site_grn', 'grn_only'].includes(r))) {
    return true;
  }

  const perms = parseUserPermissions(user.permissions);
  const ptsTabs = perms.pts_tabs;
  if (ptsTabs && ptsTabs.grn === true) {
    const otherKeys = PTS_MODULE_KEYS.map(m => m.key).filter(k => k !== 'grn' && k !== 'hrms');
    return otherKeys.every(k => ptsTabs[k] === false);
  }
  return false;
}

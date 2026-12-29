// Domain: HRMS (Human Resource Management System) & Workforce Management
// Enterprise-grade employee lifecycle, leave, shifts, holidays, approvals, documents, comp-off, salary & payroll export.

import { queryAll, queryGet, queryRun, withWriteTransaction } from '../db.js';
import { isSuperAdmin } from '../config.js';
import { hasUserPermission, parseUserPermissions } from '../permissions.js';
import { initSiteAttendanceTables, getLocalDateString, getISTParts, uploadImageToCloud } from './attendance.js';
import { uploadAttachment } from './attachments.js';
import { sendPunchReminderEmail, sendBirthdayReminderEmail, sendInviteEmail, sendAnnouncementEmail } from '../email.js';
import { createNotification } from './notifications.js';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

let _hrmsTablesInitialized = false;

const DEFAULT_ONBOARDING_TASKS = [
  { task_key: 'personal_profile', title: 'Personal & Emergency Contact Details Completed', category: 'profile', required_doc_type: null, is_mandatory: 1 },
  { task_key: 'pan_kyc', title: 'PAN Card Uploaded & Verified', category: 'statutory', required_doc_type: 'pan', is_mandatory: 1 },
  { task_key: 'aadhaar_kyc', title: 'Aadhaar Card Uploaded & Verified', category: 'statutory', required_doc_type: 'aadhaar', is_mandatory: 1 },
  { task_key: 'address_proof', title: 'Current Address Proof Submitted', category: 'documentation', required_doc_type: 'address_proof', is_mandatory: 1 },
  { task_key: 'bank_details', title: 'Bank Account & IFSC Details Verified', category: 'payroll', required_doc_type: 'bank_proof', is_mandatory: 1 },
  { task_key: 'education_certs', title: 'Educational Certificates Uploaded', category: 'documentation', required_doc_type: 'education', is_mandatory: 0 },
  { task_key: 'experience_letters', title: 'Previous Experience / Relieving Letter', category: 'documentation', required_doc_type: 'experience', is_mandatory: 0 },
  { task_key: 'appointment_letter', title: 'Signed Appointment Letter Filed', category: 'hr', required_doc_type: 'appointment_letter', is_mandatory: 1 },
  { task_key: 'site_shift_assign', title: 'Shift Roster & Primary Site Allocated', category: 'operations', required_doc_type: null, is_mandatory: 1 },
  { task_key: 'portal_induction', title: 'PTS Portal Access & Safety Induction Complete', category: 'induction', required_doc_type: null, is_mandatory: 1 }
];

export function unwrap(val) {
  if (Array.isArray(val)) return val[0] || {};
  return val || {};
}

function getISTToday() {
  try {
    return typeof getLocalDateString === 'function' ? getLocalDateString() : new Date().toISOString().split('T')[0];
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split('T')[0];
}

export function requireAuth(session) {
  if (!session) {
    throw new Error('AUTH: Authentication required');
  }
  if (session.active === false || session.user?.active === false) {
    throw new Error('AUTH: Account is deactivated');
  }
  const userType = session.user_type || session.user?.user_type;
  if (userType === 'vendor') {
    throw new Error('AUTH: Vendor accounts cannot access internal HRMS endpoints');
  }
  const email = session.email || session.user?.email;
  if (!email) {
    throw new Error('AUTH: Authentication required');
  }
  if (!session.user) {
    session.user = {
      email,
      name: session.name || email,
      roles: session.roles || []
    };
  }
  return session.user;
}

export function isHRAuthorized(user) {
  if (!user) return false;
  const email = user.email || (typeof user === 'string' ? user : null);
  if (!email) return false;
  if (isSuperAdmin(email)) return true;
  const roles = (user.roles || []).map(r => String(r).toLowerCase().trim());
  return roles.some(r => ['admin', 'director', 'hr', 'hr_admin', 'operations'].includes(r));
}

export function isPayrollAuthorized(user) {
  if (!user) return false;
  const email = user.email || (typeof user === 'string' ? user : null);
  if (email && isSuperAdmin(email)) return true;
  const perms = parseUserPermissions(user.permissions);
  if (perms.view_payroll === false && perms.payroll_manage !== true) return false;
  if (hasUserPermission(user, 'view_payroll') || hasUserPermission(user, 'payroll_manage')) return true;
  if (isHRAuthorized(user)) return true;
  const roles = (user?.roles || []).map(r => String(r).toLowerCase().trim());
  return roles.some(r => ['finance', 'accountant'].includes(r));
}

export function requireHrmsTabNotDenied(user, tabId) {
  if (!user) return;
  const email = user.email || (typeof user === 'string' ? user : '');
  if (email && isSuperAdmin(email)) return;
  const perms = parseUserPermissions(user.permissions);
  if (!perms.hrms_tabs) return;
  const aliases = { directory: 'employees', employees: 'directory', leave: 'leaves', leaves: 'leave' };
  const alias = aliases[tabId];
  if (perms.hrms_tabs[tabId] === false || (alias && perms.hrms_tabs[alias] === false)) {
    throw new Error(`AUTH: HRMS module "${tabId}" is restricted for your account.`);
  }
}

export function requireHRAuthorized(session) {
  const user = requireAuth(session);
  if (!isHRAuthorized(user)) {
    throw new Error('AUTH: Access denied. HR or Administrator privileges required.');
  }
  return user;
}

export function requirePayrollAuthorized(session) {
  const user = requireAuth(session);
  if (!isPayrollAuthorized(user)) {
    throw new Error('AUTH: Payroll access required');
  }
  return user;
}

export async function requireApproverAccess(employeeId, user, permKey = null) {
  if (permKey) {
    if (user?.permissions && user.permissions[permKey] === false && !isSuperAdmin(user.email)) {
      throw new Error(`AUTH: Permission "${permKey}" is disabled for your account.`);
    }
    if (hasUserPermission(user, permKey)) return true;
  } else if (isHRAuthorized(user)) {
    return true;
  }
  const emp = await queryGet(
    `SELECT employee_id, reporting_manager FROM site_employees WHERE employee_id = ?`,
    [employeeId]
  );
  if (emp?.reporting_manager && emp.reporting_manager.trim().toLowerCase() === user.email.trim().toLowerCase()) {
    return true;
  }
  throw new Error('AUTH: Access denied. HR, Administrator, or Reporting Manager privileges required.');
}

export async function requireOwnLeaveRecord(employeeId, user) {
  if (isHRAuthorized(user)) return;
  const owner = await queryGet(
    `SELECT employee_id FROM site_employees WHERE employee_id = ?
     AND (LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?))
          OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))
          OR LOWER(TRIM(COALESCE(reporting_manager, ''))) = LOWER(TRIM(?)))`,
    [employeeId, user.email, user.email, user.email]
  );
  if (!owner) throw new Error('AUTH: Leave record belongs to another employee');
}

export async function recordAuditLog(user, actionType, details, department = 'HRMS') {
  try {
    const email = (typeof user === 'object' ? user?.email : user) || 'System';
    await queryRun(
      `INSERT INTO audit_logs (timestamp, user, action_type, details, department) VALUES (?, ?, ?, ?, ?)`,
      [new Date().toISOString(), email, actionType, details, department]
    );
  } catch (err) {
    // Non-fatal audit log fallback
  }
}

/**
 * Initialize all HRMS database tables, constraints, indices and default seeds.
 */
let _hrmsInitPromise = null;

export async function initHrmsTables() {
  if (_hrmsTablesInitialized) return;
  if (_hrmsInitPromise) return _hrmsInitPromise;

  _hrmsInitPromise = (async () => {
    await initSiteAttendanceTables();

  const tables = [
    // 1. Shifts Master
    `CREATE TABLE IF NOT EXISTS hrms_shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      grace_minutes INTEGER DEFAULT 15,
      half_day_hours REAL DEFAULT 4.5,
      full_day_hours REAL DEFAULT 8.5,
      break_minutes INTEGER DEFAULT 60,
      is_overnight INTEGER DEFAULT 0,
      is_default INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 2. Holidays Master
    `CREATE TABLE IF NOT EXISTS hrms_holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      date TEXT NOT NULL,
      year INTEGER NOT NULL,
      type TEXT DEFAULT 'national',
      location TEXT DEFAULT 'All',
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 3. Leave Types Master
    `CREATE TABLE IF NOT EXISTS hrms_leave_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      default_quota_annual REAL DEFAULT 12,
      is_paid INTEGER DEFAULT 1,
      carry_forward_max REAL DEFAULT 0,
      requires_doc INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 4. Leave Balances per Employee
    `CREATE TABLE IF NOT EXISTS hrms_leave_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      leave_type_code TEXT NOT NULL,
      year INTEGER NOT NULL,
      total_allocated REAL DEFAULT 0,
      used REAL DEFAULT 0,
      pending REAL DEFAULT 0,
      balance REAL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, leave_type_code, year)
    )`,

    // 5. Leave Requests
    `CREATE TABLE IF NOT EXISTS hrms_leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      leave_type_code TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_days REAL NOT NULL,
      is_half_day INTEGER DEFAULT 0,
      half_day_type TEXT,
      reason TEXT NOT NULL,
      doc_url TEXT,
      status TEXT DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_remarks TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 6. Shift Requests / Swaps
    `CREATE TABLE IF NOT EXISTS hrms_shift_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      current_shift_id INTEGER,
      requested_shift_id INTEGER NOT NULL,
      effective_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_remarks TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 7. Employee Documents Master
    `CREATE TABLE IF NOT EXISTS hrms_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      title TEXT NOT NULL,
      file_url TEXT NOT NULL,
      verification_status TEXT DEFAULT 'pending',
      expiry_date TEXT,
      notes TEXT,
      uploaded_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 8. HR Policies & Announcements
    `CREATE TABLE IF NOT EXISTS hrms_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'announcement',
      content TEXT NOT NULL,
      doc_url TEXT,
      target_dept TEXT DEFAULT 'All',
      target_project TEXT DEFAULT 'All',
      is_pinned INTEGER DEFAULT 0,
      published_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 9. Monthly Payroll Attendance Locks & Audit
    `CREATE TABLE IF NOT EXISTS hrms_payroll_locks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      cut_off_start TEXT NOT NULL,
      cut_off_end TEXT NOT NULL,
      is_locked INTEGER DEFAULT 1,
      locked_by TEXT,
      locked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      unlocked_by TEXT,
      unlocked_at DATETIME,
      unlock_reason TEXT,
      notes TEXT,
      version INTEGER DEFAULT 1,
      UNIQUE(month, year)
    )`,

    // 10. HRMS Configurable Policies Settings
    `CREATE TABLE IF NOT EXISTS hrms_policies_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 11. Employee Onboarding Checklist Items
    `CREATE TABLE IF NOT EXISTS hrms_onboarding_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      task_key TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'documentation',
      required_doc_type TEXT,
      is_mandatory INTEGER DEFAULT 1,
      status TEXT DEFAULT 'pending',
      completed_by TEXT,
      completed_at TEXT,
      remarks TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, task_key)
    )`,

    // 12. Compensatory Off (Comp-Off) Requests & Credits Ledger
    `CREATE TABLE IF NOT EXISTS hrms_comp_off_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      worked_date TEXT NOT NULL,
      work_type TEXT DEFAULT 'holiday',
      hours_worked REAL DEFAULT 8.5,
      credit_days REAL DEFAULT 1,
      reason TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_remarks TEXT,
      expires_at TEXT,
      used_days REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 13. Salary Structures & Revision History
    `CREATE TABLE IF NOT EXISTS hrms_salary_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      effective_from TEXT NOT NULL,
      effective_to TEXT,
      is_current INTEGER DEFAULT 1,
      basic_salary REAL DEFAULT 0,
      hra REAL DEFAULT 0,
      conveyance REAL DEFAULT 0,
      special_allowance REAL DEFAULT 0,
      medical_allowance REAL DEFAULT 0,
      other_allowances REAL DEFAULT 0,
      pf_employee REAL DEFAULT 0,
      esic_employee REAL DEFAULT 0,
      professional_tax REAL DEFAULT 0,
      tds_deduction REAL DEFAULT 0,
      other_deductions REAL DEFAULT 0,
      gross_salary REAL DEFAULT 0,
      total_deductions REAL DEFAULT 0,
      net_salary REAL DEFAULT 0,
      ctc_monthly REAL DEFAULT 0,
      revision_reason TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 14. Monthly Payslips
    `CREATE TABLE IF NOT EXISTS hrms_payslips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      salary_structure_id INTEGER,
      pay_period_start TEXT,
      pay_period_end TEXT,
      calendar_days REAL DEFAULT 30,
      eligible_days REAL DEFAULT 30,
      payable_days REAL DEFAULT 30,
      present_days REAL DEFAULT 0,
      half_days REAL DEFAULT 0,
      paid_leave_days REAL DEFAULT 0,
      lop_days REAL DEFAULT 0,
      weekly_off_days REAL DEFAULT 0,
      paid_holiday_days REAL DEFAULT 0,
      overtime_hours REAL DEFAULT 0,
      basic_earned REAL DEFAULT 0,
      hra_earned REAL DEFAULT 0,
      conveyance_earned REAL DEFAULT 0,
      special_allowance_earned REAL DEFAULT 0,
      medical_earned REAL DEFAULT 0,
      other_allowances_earned REAL DEFAULT 0,
      bonus_or_overtime REAL DEFAULT 0,
      gross_earnings REAL DEFAULT 0,
      pf_deduction REAL DEFAULT 0,
      esic_deduction REAL DEFAULT 0,
      pt_deduction REAL DEFAULT 0,
      tds_deduction REAL DEFAULT 0,
      other_deductions REAL DEFAULT 0,
      total_deductions REAL DEFAULT 0,
      net_salary REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      published_at TEXT,
      generated_by TEXT,
      remarks TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, month, year)
    )`,

    // 15. Reminder & Notification Logs (Deduplicated)
    `CREATE TABLE IF NOT EXISTS hrms_notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT,
      recipient_email TEXT,
      reminder_type TEXT NOT NULL,
      target_date TEXT NOT NULL,
      channel TEXT DEFAULT 'email',
      status TEXT DEFAULT 'sent',
      subject TEXT,
      details TEXT,
      error_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, reminder_type, target_date)
    )`,

    // 16. IT Tax Declarations (Old vs New Regime)
    `CREATE TABLE IF NOT EXISTS hrms_tax_declarations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      fiscal_year TEXT NOT NULL,
      regime TEXT DEFAULT 'new',
      sec_80c REAL DEFAULT 0,
      sec_80d REAL DEFAULT 0,
      sec_80ccd_nps REAL DEFAULT 0,
      hra_annual_rent REAL DEFAULT 0,
      landlord_pan TEXT,
      home_loan_interest REAL DEFAULT 0,
      other_exemptions REAL DEFAULT 0,
      prev_employer_income REAL DEFAULT 0,
      prev_employer_tds REAL DEFAULT 0,
      proof_url TEXT,
      remarks TEXT,
      status TEXT DEFAULT 'draft',
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_remarks TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, fiscal_year)
    )`,

    // 17. Full & Final (F&F) Settlements
    `CREATE TABLE IF NOT EXISTS hrms_fnf_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL UNIQUE,
      resignation_date TEXT,
      last_working_date TEXT,
      unpaid_days REAL DEFAULT 0,
      unpaid_salary_amount REAL DEFAULT 0,
      leave_encashment_days REAL DEFAULT 0,
      leave_encashment_amount REAL DEFAULT 0,
      gratuity_years REAL DEFAULT 0,
      gratuity_amount REAL DEFAULT 0,
      bonus_or_other_earnings REAL DEFAULT 0,
      approved_expense_reimbursement REAL DEFAULT 0,
      notice_shortfall_days REAL DEFAULT 0,
      notice_recovery_amount REAL DEFAULT 0,
      loan_recovery_amount REAL DEFAULT 0,
      tds_on_fnf REAL DEFAULT 0,
      other_deductions REAL DEFAULT 0,
      gross_payable REAL DEFAULT 0,
      total_recoveries REAL DEFAULT 0,
      net_settlement_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      remarks TEXT,
      processed_by TEXT,
      approved_by TEXT,
      paid_date TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 18. PMS: Appraisal Cycles
    `CREATE TABLE IF NOT EXISTS hrms_appraisal_cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      fiscal_year TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 19. PMS: Employee Goals / OKRs
    `CREATE TABLE IF NOT EXISTS hrms_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cycle_id INTEGER,
      employee_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      metric_target TEXT,
      weightage REAL DEFAULT 25,
      progress_pct REAL DEFAULT 0,
      self_rating REAL,
      manager_rating REAL,
      status TEXT DEFAULT 'in_progress',
      due_date TEXT,
      assigned_by TEXT,
      created_by TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 20. PMS: Appraisal Reviews
    `CREATE TABLE IF NOT EXISTS hrms_appraisals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cycle_id INTEGER NOT NULL,
      employee_id TEXT NOT NULL,
      self_summary TEXT,
      self_rating REAL,
      self_submitted_at TEXT,
      manager_feedback TEXT,
      manager_rating REAL,
      manager_reviewed_by TEXT,
      manager_reviewed_at TEXT,
      recommended_hike_pct REAL DEFAULT 0,
      final_rating REAL,
      final_hike_pct REAL DEFAULT 0,
      hr_remarks TEXT,
      status TEXT DEFAULT 'pending_self',
      increment_applied INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(cycle_id, employee_id)
    )`,

    // 21. Employee Expense Claims & Reimbursements
    `CREATE TABLE IF NOT EXISTS hrms_expense_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      project TEXT,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT NOT NULL,
      receipt_url TEXT,
      receipt_name TEXT,
      status TEXT DEFAULT 'pending',
      current_level INTEGER DEFAULT 1,
      max_level INTEGER DEFAULT 1,
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_remarks TEXT,
      reimbursed_payslip_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 22. Salary Loans & Advances
    `CREATE TABLE IF NOT EXISTS hrms_loans_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      loan_type TEXT DEFAULT 'salary_advance',
      principal_amount REAL NOT NULL,
      total_installments INTEGER DEFAULT 1,
      emi_amount REAL NOT NULL,
      paid_installments INTEGER DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      remaining_amount REAL NOT NULL,
      start_month INTEGER NOT NULL,
      start_year INTEGER NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'pending',
      approved_by TEXT,
      approved_at TEXT,
      review_remarks TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 23. Loan Repayment Ledger
    `CREATE TABLE IF NOT EXISTS hrms_loan_repayments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      employee_id TEXT NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      payslip_id INTEGER,
      amount REAL NOT NULL,
      paid_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(loan_id, month, year)
    )`,

    // 24. Company Assets Inventory
    `CREATE TABLE IF NOT EXISTS hrms_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      serial_no TEXT,
      brand_model TEXT,
      purchase_date TEXT,
      asset_value REAL DEFAULT 0,
      assigned_to_employee_id TEXT,
      assigned_date TEXT,
      returned_date TEXT,
      condition_status TEXT DEFAULT 'good',
      status TEXT DEFAULT 'available',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 25. HR Helpdesk & Grievance Tickets
    `CREATE TABLE IF NOT EXISTS hrms_helpdesk_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no TEXT UNIQUE NOT NULL,
      employee_id TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT DEFAULT 'medium',
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT DEFAULT 'open',
      assigned_to TEXT,
      resolution_notes TEXT,
      resolved_by TEXT,
      resolved_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 26. Issued HR Letters Ledger
    `CREATE TABLE IF NOT EXISTS hrms_generated_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      letter_type TEXT NOT NULL,
      reference_no TEXT NOT NULL,
      title TEXT NOT NULL,
      effective_date TEXT,
      payload_json TEXT,
      issued_by TEXT,
      issued_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 27. Leave Accrual Audit Logs (Monthly Credit & Carry Forward)
    `CREATE TABLE IF NOT EXISTS hrms_leave_accrual_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      leave_type_code TEXT NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      accrual_type TEXT DEFAULT 'monthly',
      days_credited REAL DEFAULT 0,
      executed_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, leave_type_code, month, year, accrual_type)
    )`,

    // 28. Multi-Level Approval Workflow Rules
    `CREATE TABLE IF NOT EXISTS hrms_approval_chains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT UNIQUE NOT NULL,
      requires_l2 INTEGER DEFAULT 0,
      l1_role TEXT DEFAULT 'reporting_manager',
      l2_role TEXT DEFAULT 'hr_admin',
      min_days_for_l2 REAL DEFAULT 0,
      min_amount_for_l2 REAL DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      updated_by TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 29. Monthly Payroll Adjustments (Additions & Recoveries)
    `CREATE TABLE IF NOT EXISTS hrms_payroll_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      adjustment_type TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      remarks TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 30. Shared Department Master
    `CREATE TABLE IF NOT EXISTS hrms_departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 31. Expense Categories & Policy Rules
    `CREATE TABLE IF NOT EXISTS hrms_expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      daily_limit REAL DEFAULT 0,
      monthly_limit REAL DEFAULT 0,
      receipt_required_above REAL DEFAULT 500,
      is_mileage INTEGER DEFAULT 0,
      mileage_rate REAL DEFAULT 0,
      require_project INTEGER DEFAULT 0,
      tally_ledger TEXT,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 32. Multi-Item Expense Reports (Trip / Monthly Batches)
    `CREATE TABLE IF NOT EXISTS hrms_expense_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_no TEXT UNIQUE NOT NULL,
      employee_id TEXT NOT NULL,
      title TEXT NOT NULL,
      project TEXT,
      period_from TEXT,
      period_to TEXT,
      total_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      submitted_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // 33. Expense Claim Immutable Audit Timeline
    `CREATE TABLE IF NOT EXISTS hrms_expense_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      claim_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      actor_email TEXT,
      actor_name TEXT,
      remarks TEXT,
      meta_json TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,

    // Performance Indices
    `CREATE INDEX IF NOT EXISTS idx_hrms_leave_bal ON hrms_leave_balances(employee_id, year)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_leave_req ON hrms_leave_requests(employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_docs_emp ON hrms_documents(employee_id)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_holidays_yr ON hrms_holidays(year, date)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_onboard_emp ON hrms_onboarding_tasks(employee_id)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_compoff_emp ON hrms_comp_off_requests(employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_salary_emp ON hrms_salary_structures(employee_id, is_current)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_payslip_emp ON hrms_payslips(employee_id, year, month)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_notif_date ON hrms_notification_logs(target_date, reminder_type)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_emp ON hrms_expense_claims(employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_status_date ON hrms_expense_claims(status, expense_date DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_dup ON hrms_expense_claims(employee_id, expense_date, amount, category)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_report ON hrms_expense_claims(report_id)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_audit_claim ON hrms_expense_audit_log(claim_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_exp_rep_emp ON hrms_expense_reports(employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_loans_emp ON hrms_loans_advances(employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_assets_emp ON hrms_assets(assigned_to_employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_hrms_tickets_emp ON hrms_helpdesk_tickets(employee_id, status)`
  ];

  await Promise.all(tables.map(sql => queryRun(sql).catch(() => {})));

  // Safe ALTER TABLE additions for site_employees lifecycle, DOB, onboarding, and document fields
  const alterColumns = [
    `ALTER TABLE hrms_payroll_locks ADD COLUMN snapshot TEXT`,
    `ALTER TABLE site_employees ADD COLUMN joining_date TEXT`,
    `ALTER TABLE site_employees ADD COLUMN probation_months INTEGER DEFAULT 3`,
    `ALTER TABLE site_employees ADD COLUMN confirmation_date TEXT`,
    `ALTER TABLE site_employees ADD COLUMN employment_type TEXT DEFAULT 'full_time'`,
    `ALTER TABLE site_employees ADD COLUMN blood_group TEXT`,
    `ALTER TABLE site_employees ADD COLUMN emergency_contact_name TEXT`,
    `ALTER TABLE site_employees ADD COLUMN emergency_contact_phone TEXT`,
    `ALTER TABLE site_employees ADD COLUMN bank_name TEXT`,
    `ALTER TABLE site_employees ADD COLUMN bank_account_no TEXT`,
    `ALTER TABLE site_employees ADD COLUMN bank_ifsc TEXT`,
    `ALTER TABLE site_employees ADD COLUMN pan_no TEXT`,
    `ALTER TABLE site_employees ADD COLUMN aadhaar_no TEXT`,
    `ALTER TABLE site_employees ADD COLUMN uan_no TEXT`,
    `ALTER TABLE site_employees ADD COLUMN shift_id INTEGER DEFAULT 1`,
    `ALTER TABLE site_employees ADD COLUMN weekly_off TEXT DEFAULT 'Sunday'`,
    `ALTER TABLE site_employees ADD COLUMN notice_period_days INTEGER DEFAULT 30`,
    `ALTER TABLE site_employees ADD COLUMN resignation_date TEXT`,
    `ALTER TABLE site_employees ADD COLUMN expected_exit_date TEXT`,
    `ALTER TABLE site_employees ADD COLUMN exit_date TEXT`,
    `ALTER TABLE site_employees ADD COLUMN exit_status TEXT DEFAULT 'active'`,
    `ALTER TABLE site_employees ADD COLUMN exit_reason TEXT`,
    `ALTER TABLE site_employees ADD COLUMN exit_handover_notes TEXT`,
    `ALTER TABLE site_employees ADD COLUMN date_of_birth TEXT`,
    `ALTER TABLE site_employees ADD COLUMN onboarding_status TEXT DEFAULT 'pending'`,
    `ALTER TABLE hrms_documents ADD COLUMN category TEXT DEFAULT 'kyc'`,
    `ALTER TABLE hrms_documents ADD COLUMN file_name TEXT`,
    `ALTER TABLE hrms_documents ADD COLUMN file_type TEXT`,
    `ALTER TABLE hrms_documents ADD COLUMN file_size INTEGER DEFAULT 0`,
    `ALTER TABLE hrms_documents ADD COLUMN attachment_id INTEGER`,
    `ALTER TABLE hrms_documents ADD COLUMN verified_by TEXT`,
    `ALTER TABLE hrms_documents ADD COLUMN verified_at TEXT`,
    `ALTER TABLE hrms_leave_requests ADD COLUMN current_level INTEGER DEFAULT 1`,
    `ALTER TABLE hrms_leave_requests ADD COLUMN max_level INTEGER DEFAULT 1`,
    `ALTER TABLE hrms_leave_requests ADD COLUMN approval_stage TEXT DEFAULT 'pending_final'`,
    `ALTER TABLE hrms_leave_requests ADD COLUMN l1_reviewed_by TEXT`,
    `ALTER TABLE hrms_leave_requests ADD COLUMN l1_reviewed_at TEXT`,
    `ALTER TABLE hrms_leave_balances ADD COLUMN carried_forward REAL DEFAULT 0`,
    `ALTER TABLE hrms_salary_structures ADD COLUMN pf_employer REAL DEFAULT 0`,
    `ALTER TABLE hrms_salary_structures ADD COLUMN esic_employer REAL DEFAULT 0`,
    `ALTER TABLE hrms_salary_structures ADD COLUMN gratuity_monthly REAL DEFAULT 0`,
    `ALTER TABLE hrms_salary_structures ADD COLUMN custom_deduction_label TEXT`,
    `ALTER TABLE hrms_salary_structures ADD COLUMN ctc_annual REAL DEFAULT 0`,
    `ALTER TABLE hrms_payslips ADD COLUMN reimbursements REAL DEFAULT 0`,
    `ALTER TABLE hrms_payslips ADD COLUMN loan_emi_deduction REAL DEFAULT 0`,
    `ALTER TABLE hrms_goals ADD COLUMN due_date TEXT`,
    `ALTER TABLE hrms_goals ADD COLUMN assigned_by TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN brand_model TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN purchase_date TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN asset_value REAL DEFAULT 0`,
    `ALTER TABLE hrms_assets ADD COLUMN assigned_to_employee_id TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN assigned_date TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN returned_date TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN condition_status TEXT DEFAULT 'good'`,
    `ALTER TABLE hrms_assets ADD COLUMN status TEXT DEFAULT 'available'`,
    `ALTER TABLE hrms_assets ADD COLUMN notes TEXT`,
    `ALTER TABLE hrms_assets ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN claim_no TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN report_id INTEGER`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN bill_number TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN vendor_name TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN gst_amount REAL DEFAULT 0`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN mileage_km REAL DEFAULT 0`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN mileage_rate REAL DEFAULT 0`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l1_approved_by TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l1_approved_at TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l1_remarks TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l2_approved_by TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l2_approved_at TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN l2_remarks TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN payout_channel TEXT DEFAULT 'direct_bank'`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN payment_mode TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN utr_ref TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN paid_by TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN paid_at TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN payout_batch_id TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN policy_flag TEXT`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN is_duplicate_flag INTEGER DEFAULT 0`,
    `ALTER TABLE hrms_expense_claims ADD COLUMN updated_at TEXT`
  ];

  await Promise.all(alterColumns.map(alterSql => queryRun(alterSql).catch(() => {})));

  const [shiftCount, ltCount, hCount, expCatCount] = await Promise.all([
    queryGet(`SELECT COUNT(*) as count FROM hrms_shifts`).catch(() => null),
    queryGet(`SELECT COUNT(*) as count FROM hrms_leave_types`).catch(() => null),
    queryGet(`SELECT COUNT(*) as count FROM hrms_holidays WHERE year = 2026`).catch(() => null),
    queryGet(`SELECT COUNT(*) as count FROM hrms_expense_categories`).catch(() => null)
  ]);

  const seedRuns = [];
  if (!expCatCount || expCatCount.count === 0) {
    seedRuns.push(queryRun(`
      INSERT OR IGNORE INTO hrms_expense_categories (code, name, daily_limit, monthly_limit, receipt_required_above, is_mileage, mileage_rate, require_project, tally_ledger, is_active)
      VALUES
      ('SITE_TRAVEL', 'Site Travel & Fuel', 2000, 15000, 300, 0, 0, 1, 'Conveyance & Fuel Expenses', 1),
      ('MILEAGE', 'Vehicle Mileage (Per KM)', 1500, 12000, 0, 1, 10, 1, 'Mileage Reimbursement', 1),
      ('LODGING', 'Lodging & Boarding', 4500, 30000, 500, 0, 0, 1, 'Travelling & Lodging Expenses', 1),
      ('MEALS', 'Client / Site Meals', 1000, 10000, 300, 0, 0, 1, 'Staff Welfare & Site Meals', 1),
      ('PETTY_SITE', 'Petty Site Material', 5000, 25000, 200, 0, 0, 1, 'Site Petty Purchases', 1),
      ('COURIER', 'Courier & Admin', 1000, 5000, 200, 0, 0, 0, 'Postage & Courier', 1),
      ('OTHER', 'Other', 2000, 10000, 500, 0, 0, 0, 'Miscellaneous Expenses', 1)
    `).catch(() => {}));
  }
  if (!shiftCount || shiftCount.count === 0) {
    seedRuns.push(queryRun(`
      INSERT INTO hrms_shifts (name, code, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, break_minutes, is_overnight, is_default, is_active)
      VALUES 
      ('General Shift', 'GEN', '09:30', '18:30', 15, 4.5, 8.5, 60, 0, 1, 1),
      ('Morning Shift', 'MORN', '08:00', '17:00', 15, 4.5, 8.5, 60, 0, 0, 1),
      ('Night Shift', 'NIGHT', '20:00', '05:00', 15, 4.5, 8.5, 60, 1, 0, 1)
    `).catch(() => {}));
  }
  if (!ltCount || ltCount.count === 0) {
    seedRuns.push(queryRun(`
      INSERT INTO hrms_leave_types (code, name, default_quota_annual, is_paid, carry_forward_max, requires_doc, is_active)
      VALUES
      ('CL', 'Casual Leave', 12, 1, 0, 0, 1),
      ('SL', 'Sick Leave', 12, 1, 5, 1, 1),
      ('EL', 'Earned Leave', 15, 1, 15, 0, 1),
      ('COMP_OFF', 'Compensatory Off', 0, 1, 0, 0, 1),
      ('LOP', 'Loss of Pay / Unpaid Leave', 0, 0, 0, 0, 1)
    `).catch(() => {}));
  }
  if (!hCount || hCount.count === 0) {
    seedRuns.push(queryRun(`
      INSERT INTO hrms_holidays (title, date, year, type, location, description)
      VALUES
      ('Republic Day', '2026-01-26', 2026, 'national', 'All', 'National Holiday'),
      ('Maha Shivratri', '2026-02-17', 2026, 'gazetted', 'All', 'Festival Holiday'),
      ('Holi', '2026-03-04', 2026, 'gazetted', 'All', 'Festival of Colors'),
      ('Good Friday', '2026-04-03', 2026, 'gazetted', 'All', 'Religious Holiday'),
      ('Eid-ul-Fitr', '2026-03-21', 2026, 'gazetted', 'All', 'Festival Holiday'),
      ('Independence Day', '2026-08-15', 2026, 'national', 'All', 'National Holiday'),
      ('Mahatma Gandhi Jayanti', '2026-10-02', 2026, 'national', 'All', 'National Holiday'),
      ('Dussehra', '2026-10-20', 2026, 'gazetted', 'All', 'Vijayadashami'),
      ('Diwali', '2026-11-08', 2026, 'gazetted', 'All', 'Deepavali Festival'),
      ('Christmas', '2026-12-25', 2026, 'gazetted', 'All', 'Christmas Day')
    `).catch(() => {}));
  }

  const defaultSettings = [
    ['standard_hours_per_day', '8.5'],
    ['half_day_min_hours', '4.5'],
    ['late_grace_minutes', '15'],
    ['late_penalty_count', '3'],
    ['default_cutoff_type', 'calendar'],
    ['geofence_enforce_strict', '0'],
    ['require_selfie', '1'],
    ['enable_punch_reminders', '1'],
    ['punch_in_reminder_minutes', '30'],
    ['punch_out_reminder_minutes', '30'],
    ['enable_birthday_reminders', '1'],
    ['birthday_notify_hr', '1'],
    ['comp_off_validity_days', '90'],
    ['comp_off_min_hours_full', '8'],
    ['comp_off_min_hours_half', '4']
  ];
  seedRuns.push(
    queryRun(
      `INSERT OR IGNORE INTO hrms_policies_settings (key, value) VALUES ${defaultSettings.map(() => '(?, ?)').join(', ')}`,
      defaultSettings.flat()
    ).catch(() => {})
  );
  await Promise.all(seedRuns);

  _hrmsTablesInitialized = true;
  })().finally(() => {
    if (!_hrmsTablesInitialized) _hrmsInitPromise = null;
  });

  return _hrmsInitPromise;
}

// ---------------------------------------------------------------------------
// 1. HR Dashboard & Analytics KPIs
// ---------------------------------------------------------------------------
export async function getHrmsDashboardKPIs(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'dashboard');
  const roles = (session.user?.roles || []).map(r => String(r).toLowerCase().trim());
  const isHR = isHRAuthorized(session.user);
  const hasHrmsDashAccess = isHR
    || hasUserPermission(session.user, 'hrms')
    || roles.some(r => ['pm', 'manager', 'site_supervisor', 'finance', 'accountant'].includes(r));
  if (!hasHrmsDashAccess) {
    throw new Error('AUTH: HRMS dashboard access required');
  }
  await initHrmsTables();

  const today = getISTToday();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const mgrEmail = session.user.email;

  // Run all 14 independent dashboard queries in parallel while preserving exact queryAll/queryGet invocation order
  const [
    allEmployees,
    todayAtt,
    onLeaveRow,
    leaveSummaryRows,
    holidayToday,
    siteAllocation,
    siteAttendance,
    deptBreakdown,
    pendingLeaves,
    pendingRegs,
    pendingShifts,
    pendingCompOffs,
    upcomingHolidays,
    recentAnnouncements
  ] = await Promise.all([
    queryAll(`
      SELECT employee_id, name, department, designation, status, exit_status, confirmation_date, date_of_birth, onboarding_status
      FROM site_employees
    `),
    queryAll(
      `SELECT employee_id, status, punch_in_time, punch_out_time, is_flagged FROM site_attendance_records WHERE date = ?`,
      [today]
    ),
    queryGet(
      `SELECT COUNT(DISTINCT employee_id) as count FROM hrms_leave_requests 
       WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [today, today]
    ),
    queryAll(
      `SELECT status, COUNT(*) as count, COALESCE(SUM(total_days), 0) as total_days
       FROM hrms_leave_requests
       WHERE substr(start_date, 1, 4) = ? OR status = 'pending'
       GROUP BY status`,
      [String(currentYear)]
    ),
    queryGet(
      `SELECT id, title FROM hrms_holidays WHERE date = ? LIMIT 1`,
      [today]
    ),
    queryAll(`
      SELECT a.project, COUNT(DISTINCT a.employee_id) as allocated_count
      FROM site_project_allocations a
      JOIN site_employees e ON e.employee_id = a.employee_id
      WHERE a.status = 'active' AND e.status IN ('active', 'on_leave', 'on_notice')
      GROUP BY a.project
    `),
    queryAll(`
      SELECT project, COUNT(DISTINCT employee_id) as present_count
      FROM site_attendance_records
      WHERE date = ? AND status IN ('present', 'half_day')
      GROUP BY project
    `, [today]),
    queryAll(`
      SELECT COALESCE(NULLIF(department, ''), 'Site Operations') as department, COUNT(*) as total_count
      FROM site_employees
      WHERE status IN ('active', 'on_leave', 'on_notice')
      GROUP BY COALESCE(NULLIF(department, ''), 'Site Operations')
    `),
    isHR
      ? queryGet(`SELECT COUNT(*) as count FROM hrms_leave_requests WHERE status = 'pending'`)
      : queryGet(
          `SELECT COUNT(*) as count FROM hrms_leave_requests r JOIN site_employees e ON e.employee_id = r.employee_id WHERE r.status = 'pending' AND LOWER(e.reporting_manager) = LOWER(?)`,
          [mgrEmail]
        ),
    isHR
      ? queryGet(`SELECT COUNT(*) as count FROM site_attendance_regularisations WHERE status = 'pending'`)
      : queryGet(
          `SELECT COUNT(*) as count FROM site_attendance_regularisations r JOIN site_employees e ON e.employee_id = r.employee_id WHERE r.status = 'pending' AND LOWER(e.reporting_manager) = LOWER(?)`,
          [mgrEmail]
        ),
    queryGet(`SELECT COUNT(*) as count FROM hrms_shift_requests WHERE status = 'pending'`),
    isHR
      ? queryGet(`SELECT COUNT(*) as count FROM hrms_comp_off_requests WHERE status = 'pending'`)
      : queryGet(
          `SELECT COUNT(*) as count FROM hrms_comp_off_requests c JOIN site_employees e ON e.employee_id = c.employee_id WHERE c.status = 'pending' AND LOWER(e.reporting_manager) = LOWER(?)`,
          [mgrEmail]
        ),
    queryAll(
      `SELECT * FROM hrms_holidays WHERE date >= ? ORDER BY date ASC LIMIT 5`,
      [today]
    ),
    queryAll(`
      SELECT * FROM hrms_announcements ORDER BY is_pinned DESC, created_at DESC LIMIT 3
    `)
  ]);

  let totalEmployees = 0;
  let activeEmployees = 0;
  let strictlyActive = 0;
  let onNoticeCount = 0;
  let inactiveEmployees = 0;
  let terminatedEmployees = 0;
  let probationCount = 0;
  let onboardingPendingCount = 0;

  const activeEmpIds = new Set();
  const upcomingBirthdays = [];

  allEmployees.forEach(emp => {
    totalEmployees++;
    const st = String(emp.status || 'active').toLowerCase();
    const exitSt = String(emp.exit_status || 'active').toLowerCase();

    if (st === 'terminated' || exitSt === 'terminated') {
      terminatedEmployees++;
    } else if (st === 'inactive' || exitSt === 'relieved') {
      inactiveEmployees++;
    } else {
      activeEmployees++;
      activeEmpIds.add(emp.employee_id);
      if (st === 'active') strictlyActive++;
      if (st === 'on_notice' || exitSt === 'on_notice') onNoticeCount++;
      if (!emp.confirmation_date) probationCount++;
      if (emp.onboarding_status && emp.onboarding_status !== 'completed') onboardingPendingCount++;

      // Birthday calculation (upcoming within next 30 days)
      if (emp.date_of_birth && /^\d{4}-\d{2}-\d{2}/.test(emp.date_of_birth)) {
        const mmdd = emp.date_of_birth.slice(5, 10);
        const todayMmDd = today.slice(5, 10);
        const [ty, tm, td] = today.split('-').map(Number);
        const [bm, bd] = mmdd.split('-').map(Number);
        let nextBday = new Date(Date.UTC(ty, bm - 1, bd));
        const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
        if (nextBday < todayUtc) {
          nextBday = new Date(Date.UTC(ty + 1, bm - 1, bd));
        }
        const daysAway = Math.round((nextBday.getTime() - todayUtc.getTime()) / 86400000);
        if (daysAway >= 0 && daysAway <= 30) {
          upcomingBirthdays.push({
            employee_id: emp.employee_id,
            name: emp.name,
            department: emp.department || 'Operations',
            designation: emp.designation || 'Staff',
            date_of_birth: emp.date_of_birth,
            birthday_mmdd: mmdd,
            is_today: mmdd === todayMmDd,
            days_away: daysAway
          });
        }
      }
    }
  });

  upcomingBirthdays.sort((a, b) => a.days_away - b.days_away || a.name.localeCompare(b.name));

  // Today's attendance counts (only counting distinct active employees)
  const presentEmpSet = new Set();
  const halfDayEmpSet = new Set();
  let missingPunchOutToday = 0;
  let flaggedCount = 0;

  todayAtt.forEach(att => {
    if (att.status === 'present' || (att.punch_in_time && !['half_day', 'on_leave'].includes(att.status))) {
      presentEmpSet.add(att.employee_id);
    } else if (att.status === 'half_day') {
      halfDayEmpSet.add(att.employee_id);
    }
    if (att.punch_in_time && !att.punch_out_time) {
      missingPunchOutToday++;
    }
    if (att.is_flagged) flaggedCount++;
  });

  const presentToday = presentEmpSet.size;
  const halfDayToday = halfDayEmpSet.size;
  const onLeaveToday = onLeaveRow?.count || 0;

  const leaveStats = { pending: 0, approved: 0, rejected: 0, cancelled: 0, approvedDays: 0, pendingDays: 0 };
  leaveSummaryRows.forEach(row => {
    const st = String(row.status || '').toLowerCase();
    if (st === 'pending') { leaveStats.pending = row.count || 0; leaveStats.pendingDays = row.total_days || 0; }
    else if (st === 'approved') { leaveStats.approved = row.count || 0; leaveStats.approvedDays = row.total_days || 0; }
    else if (st === 'rejected') { leaveStats.rejected = row.count || 0; }
    else if (st === 'cancelled') { leaveStats.cancelled = row.count || 0; }
  });

  const absentToday = holidayToday
    ? 0
    : Math.max(0, activeEmployees - (presentToday + halfDayToday + onLeaveToday));
  const attendancePercentage = activeEmployees > 0
    ? Math.round(((presentToday + halfDayToday * 0.5) / activeEmployees) * 100)
    : 0;

  const siteMap = {};
  siteAllocation.forEach(s => {
    siteMap[s.project] = { project: s.project, allocated: s.allocated_count, present: 0 };
  });
  siteAttendance.forEach(s => {
    if (!siteMap[s.project]) siteMap[s.project] = { project: s.project, allocated: s.present_count, present: s.present_count };
    else siteMap[s.project].present = s.present_count;
  });

  const siteBreakdown = Object.values(siteMap);

  const leavePend = pendingLeaves?.count || 0;
  const regPend = pendingRegs?.count || 0;
  const shiftPend = pendingShifts?.count || 0;
  const compOffPend = pendingCompOffs?.count || 0;

  return {
    today,
    holidayToday: holidayToday || null,
    workforce: {
      total: totalEmployees,
      active: activeEmployees,
      strictlyActive,
      onNotice: onNoticeCount,
      inactive: inactiveEmployees,
      terminated: terminatedEmployees,
      probation: probationCount,
      onboardingPending: onboardingPendingCount,
      presentToday,
      halfDayToday,
      absentToday,
      onLeaveToday,
      missingPunchOutToday,
      attendancePercentage,
      flaggedCount
    },
    leaveStats,
    siteBreakdown,
    deptBreakdown,
    upcomingBirthdays,
    upcomingHolidays,
    pendingApprovals: {
      leave: leavePend,
      regularisation: regPend,
      shift: shiftPend,
      compOff: compOffPend,
      total: leavePend + regPend + shiftPend + compOffPend
    },
    recentAnnouncements
  };
}

// ---------------------------------------------------------------------------
// 2. Employee Directory & Lifecycle Master
// ---------------------------------------------------------------------------
export async function listHrmsEmployees(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'directory');
  await initHrmsTables();
  const filter = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  let query = `
    SELECT e.*, 
      (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project,
      (SELECT s.name FROM hrms_shifts s WHERE s.id = e.shift_id) as shift_name,
      (SELECT CASE WHEN u.password_hash IS NOT NULL AND u.password_hash != '' THEN 'active' WHEN u.invite_token IS NOT NULL AND u.invite_token != '' THEN 'invited' ELSE 'pending' END FROM users u WHERE LOWER(u.email) = LOWER(COALESCE(NULLIF(e.user_email, ''), e.email)) LIMIT 1) as portal_status,
      (SELECT u.roles FROM users u WHERE LOWER(u.email) = LOWER(COALESCE(NULLIF(e.user_email, ''), e.email)) LIMIT 1) as portal_roles
    FROM site_employees e
    WHERE 1=1
  `;
  const args = [];

  if (filter.search && filter.search.trim()) {
    const s = `%${filter.search.trim()}%`;
    query += ` AND (e.employee_id LIKE ? OR e.name LIKE ? OR e.email LIKE ? OR e.phone LIKE ? OR e.designation LIKE ?)`;
    args.push(s, s, s, s, s);
  }

  if (filter.department && filter.department !== 'all') {
    query += ` AND e.department = ?`;
    args.push(filter.department);
  }

  if (filter.status && filter.status !== 'all') {
    if (filter.status === 'on_notice') {
      query += ` AND (e.status = 'on_notice' OR e.exit_status = 'on_notice')`;
    } else if (filter.status === 'inactive') {
      query += ` AND (e.status = 'inactive' OR e.exit_status = 'relieved')`;
    } else if (filter.status === 'terminated') {
      query += ` AND (e.status = 'terminated' OR e.exit_status = 'terminated')`;
    } else {
      query += ` AND e.status = ?`;
      args.push(filter.status);
    }
  }

  if (filter.project && filter.project !== 'all') {
    query += ` AND e.employee_id IN (SELECT employee_id FROM site_project_allocations WHERE project = ? AND status = 'active')`;
    args.push(filter.project);
  }

  query += ` ORDER BY e.name ASC`;
  const rows = await queryAll(query, args);

  // Mask sensitive statutory, bank, and portal account details for non-HR / general users
  return rows.map(r => {
    if (!isHR) {
      return {
        ...r,
        bank_account_no: r.bank_account_no ? `••••${r.bank_account_no.slice(-4)}` : '',
        bank_ifsc: '••••••••',
        pan_no: r.pan_no ? `••••••${r.pan_no.slice(-4)}` : '',
        aadhaar_no: r.aadhaar_no ? `••••••••${r.aadhaar_no.slice(-4)}` : '',
        uan_no: r.uan_no ? '••••••••' : '',
        date_of_birth: null,
        portal_status: null,
        portal_roles: null
      };
    }
    return r;
  });
}

export async function getHrmsEmployee(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { employee_id } = unwrap(params);
  if (!employee_id) throw new Error('employee_id is required');

  const emp = await queryGet(`
    SELECT e.*, 
      (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project,
      (SELECT s.name FROM hrms_shifts s WHERE s.id = e.shift_id) as shift_name,
      (SELECT CASE WHEN u.password_hash IS NOT NULL AND u.password_hash != '' THEN 'active' WHEN u.invite_token IS NOT NULL AND u.invite_token != '' THEN 'invited' ELSE 'pending' END FROM users u WHERE LOWER(u.email) = LOWER(COALESCE(NULLIF(e.user_email, ''), e.email)) LIMIT 1) as portal_status,
      (SELECT u.roles FROM users u WHERE LOWER(u.email) = LOWER(COALESCE(NULLIF(e.user_email, ''), e.email)) LIMIT 1) as portal_roles
    FROM site_employees e
    WHERE e.employee_id = ?
  `, [employee_id]);

  if (!emp) throw new Error('Employee not found');

  const isHR = isHRAuthorized(session.user);
  const selfMatch = [emp.email, emp.user_email].some(em => em && em.toLowerCase() === session.user.email.toLowerCase());
  if (!isHR && !selfMatch) {
    throw new Error('AUTH: Access denied to employee profile');
  }

  // Get project allocations
  const allocations = await queryAll(
    `SELECT * FROM site_project_allocations WHERE employee_id = ? ORDER BY is_primary DESC, created_at DESC`,
    [employee_id]
  );

  // Get current year leave balances
  const year = new Date().getFullYear();
  const leaveBalances = await queryAll(`
    SELECT b.*, t.name as leave_type_name, t.is_paid 
    FROM hrms_leave_balances b
    JOIN hrms_leave_types t ON t.code = b.leave_type_code
    WHERE b.employee_id = ? AND b.year = ?
  `, [employee_id, year]);

  // Get documents
  const documents = await queryAll(
    `SELECT * FROM hrms_documents WHERE employee_id = ? ORDER BY created_at DESC`,
    [employee_id]
  );

  // Get onboarding tasks
  const onboardingTasks = await queryAll(
    `SELECT * FROM hrms_onboarding_tasks WHERE employee_id = ? ORDER BY is_mandatory DESC, id ASC`,
    [employee_id]
  );

  return {
    employee: emp,
    allocations,
    leaveBalances,
    documents,
    onboardingTasks
  };
}

async function ensureOnboardingChecklistForEmployee(employeeId) {
  await Promise.all(DEFAULT_ONBOARDING_TASKS.map(t =>
    queryRun(`
      INSERT OR IGNORE INTO hrms_onboarding_tasks (employee_id, task_key, title, category, required_doc_type, is_mandatory, status)
      VALUES (?, ?, ?, ?, ?, ?, 'pending')
    `, [employeeId, t.task_key, t.title, t.category, t.required_doc_type, t.is_mandatory])
  ));
}

export async function saveHrmsEmployee(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);

  const empId = String(data.employee_id || '').trim();
  const prevEmpId = String(data.previous_employee_id || '').trim();
  const empName = String(data.name || '').trim();
  if (!empName || !empId) {
    throw new Error('Employee ID and Name are required');
  }

  const isRenamingId = Boolean(prevEmpId && prevEmpId !== empId);
  if (isRenamingId) {
    const conflict = await queryGet(`SELECT id FROM site_employees WHERE employee_id = ? LIMIT 1`, [empId]);
    if (conflict) {
      throw new Error(`Duplicate employee prevented: Employee ID "${empId}" is already assigned.`);
    }
  }

  const lookupId = isRenamingId ? prevEmpId : empId;
  const cleanEmail = data.email ? String(data.email).trim().toLowerCase() : '';
  const existing = await queryGet(
    `SELECT id, employee_id, email, user_email, photo_url FROM site_employees
     WHERE employee_id = ? OR (? <> '' AND (LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)))
     ORDER BY CASE WHEN employee_id <> ? THEN 0 ELSE 1 END
     LIMIT 1`,
    [lookupId, cleanEmail, cleanEmail, cleanEmail, lookupId]
  );

  if (existing && existing.employee_id !== lookupId) {
    throw new Error(`Duplicate employee prevented: Email "${cleanEmail}" is already assigned to ${existing.employee_id}.`);
  }

  if (data.send_invite === true && !cleanEmail) {
    throw new Error('Employee email is required to send an invitation.');
  }

  let finalPhotoUrl = data.photo_url !== undefined ? (data.photo_url || '') : (existing?.photo_url || '');
  if (finalPhotoUrl && typeof finalPhotoUrl === 'string' && finalPhotoUrl.startsWith('data:image/')) {
    finalPhotoUrl = await uploadImageToCloud(finalPhotoUrl, 'employee_photos', `emp_${empId}_${Date.now()}`);
  }

  const probMonths = data.probation_months != null && data.probation_months !== '' ? Number(data.probation_months) : 3;
  const shiftId = data.shift_id != null && data.shift_id !== '' ? Number(data.shift_id) : 1;
  const noticeDays = data.notice_period_days != null && data.notice_period_days !== '' ? Number(data.notice_period_days) : 30;
  const normalizedStatus = data.status || 'active';
  const normalizedExitStatus = normalizedStatus === 'terminated' ? 'terminated' : (normalizedStatus === 'inactive' ? 'relieved' : (normalizedStatus === 'on_notice' ? 'on_notice' : 'active'));

  if (existing) {
    // If Employee ID was customized/renamed, cascade the new ID across child tables first
    if (isRenamingId) {
      await withWriteTransaction(async () => {
        await queryRun(`UPDATE site_employees SET employee_id = ? WHERE employee_id = ?`, [empId, prevEmpId]);
        const childTables = [
          'site_project_allocations',
          'site_attendance_records',
          'site_attendance_regularisations',
          'hrms_leave_balances',
          'hrms_leave_requests',
          'hrms_comp_off_requests',
          'hrms_shift_requests',
          'hrms_documents',
          'hrms_onboarding_tasks',
          'hrms_salary_structures',
          'hrms_payslips',
          'hrms_payroll_adjustments',
          'hrms_tax_declarations',
          'hrms_fnf_settlements',
          'hrms_goals',
          'hrms_appraisals',
          'hrms_expense_claims',
          'hrms_loans_advances',
          'hrms_assets',
          'hrms_helpdesk_tickets',
          'hrms_generated_letters',
          'users'
        ];
        for (const tbl of childTables) {
          try {
            await queryRun(`UPDATE ${tbl} SET employee_id = ? WHERE employee_id = ?`, [empId, prevEmpId]);
          } catch {}
        }
        try {
          await queryRun(
            `UPDATE attachments SET entity_id = ? WHERE entity_id = ? AND entity_type IN ('hrms_document', 'hrms_expense')`,
            [empId, prevEmpId]
          );
        } catch {}
      });
    }

    // Update existing employee
    await queryRun(`
      UPDATE site_employees SET
        name = ?,
        designation = ?,
        department = ?,
        phone = ?,
        email = ?,
        user_email = COALESCE(NULLIF(?, ''), user_email),
        photo_url = ?,
        reporting_manager = ?,
        status = ?,
        exit_status = ?,
        joining_date = ?,
        probation_months = ?,
        confirmation_date = ?,
        employment_type = ?,
        blood_group = ?,
        emergency_contact_name = ?,
        emergency_contact_phone = ?,
        bank_name = ?,
        bank_account_no = ?,
        bank_ifsc = ?,
        pan_no = ?,
        aadhaar_no = ?,
        uan_no = ?,
        shift_id = ?,
        weekly_off = ?,
        notice_period_days = ?,
        date_of_birth = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [
      empName,
      data.designation || 'Staff',
      data.department || 'Operations',
      data.phone || '',
      cleanEmail || null,
      cleanEmail || null,
      finalPhotoUrl,
      data.reporting_manager ? String(data.reporting_manager).trim() : '',
      normalizedStatus,
      normalizedExitStatus,
      data.joining_date || null,
      probMonths,
      data.confirmation_date || null,
      data.employment_type || 'full_time',
      data.blood_group || '',
      data.emergency_contact_name || '',
      data.emergency_contact_phone || '',
      data.bank_name || '',
      data.bank_account_no || '',
      data.bank_ifsc || '',
      data.pan_no || '',
      data.aadhaar_no || '',
      data.uan_no || '',
      shiftId,
      data.weekly_off || 'Sunday',
      noticeDays,
      data.date_of_birth || null,
      empId
    ]);

    await recordAuditLog(session.user, 'UPDATE_HRMS_EMPLOYEE', `Updated employee profile ${empId} (${empName})`);
  } else {
    // Insert new employee
    await queryRun(`
      INSERT INTO site_employees (
        employee_id, user_email, name, designation, department, phone, email, photo_url,
        reporting_manager, status, exit_status, joining_date, probation_months, confirmation_date,
        employment_type, blood_group, emergency_contact_name, emergency_contact_phone,
        bank_name, bank_account_no, bank_ifsc, pan_no, aadhaar_no, uan_no, shift_id,
        weekly_off, notice_period_days, date_of_birth, onboarding_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_progress')
    `, [
      empId,
      cleanEmail || null,
      empName,
      data.designation || 'Staff',
      data.department || 'Operations',
      data.phone || '',
      cleanEmail || null,
      finalPhotoUrl,
      data.reporting_manager ? String(data.reporting_manager).trim() : '',
      normalizedStatus,
      normalizedExitStatus,
      data.joining_date || getISTToday(),
      probMonths,
      data.confirmation_date || null,
      data.employment_type || 'full_time',
      data.blood_group || '',
      data.emergency_contact_name || '',
      data.emergency_contact_phone || '',
      data.bank_name || '',
      data.bank_account_no || '',
      data.bank_ifsc || '',
      data.pan_no || '',
      data.aadhaar_no || '',
      data.uan_no || '',
      shiftId,
      data.weekly_off || 'Sunday',
      noticeDays,
      data.date_of_birth || null
    ]);

    // Automatically allocate annual leave balance for current year
    const currentYear = new Date().getFullYear();
    const leaveTypes = await queryAll(`SELECT code, default_quota_annual FROM hrms_leave_types WHERE is_active = 1`);
    for (const lt of leaveTypes) {
      await queryRun(`
        INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance)
        VALUES (?, ?, ?, ?, ?)
      `, [empId, lt.code, currentYear, lt.default_quota_annual, lt.default_quota_annual]);
    }

    // Seed default onboarding checklist items for new employee
    await ensureOnboardingChecklistForEmployee(empId);

    await recordAuditLog(session.user, 'CREATE_HRMS_EMPLOYEE', `Created new employee ${empId} (${empName})`);
  }

  // Optional PTS Portal user login & invitation email (works for both Create and Edit Employee)
  let inviteEmailSent = false;
  let inviteError = null;
  if ((data.create_login || data.send_invite) && cleanEmail) {
    const inviteToken = crypto.randomBytes(32).toString('hex');
    const callerRoles = (session?.roles || []).map(r => String(r).toLowerCase().trim());
    const callerIsPrivileged = isSuperAdmin(session?.email) || callerRoles.includes('admin') || callerRoles.includes('director');
    const requestedRoles = Array.isArray(data.login_roles) && data.login_roles.length
      ? data.login_roles.map(r => String(r).toLowerCase().trim())
      : null;
    if (requestedRoles && requestedRoles.some(r => r === 'admin' || r === 'director' || r === 'super_admin') && !callerIsPrivileged) {
      throw new Error('AUTH:Only Admin or Director may assign admin or director roles.');
    }
    const explicitRoles = requestedRoles;
    let effectiveRoles = explicitRoles || ['employee'];
    try {
      const tempPass = data.login_password && String(data.login_password).length >= 8
        ? String(data.login_password)
        : null;
      const hash = tempPass ? bcrypt.hashSync(tempPass, bcrypt.genSaltSync(10)) : null;
      if (existing) {
        try {
          await queryRun(
            `UPDATE users SET active = 0 WHERE employee_id = ? AND LOWER(email) != ?`,
            [empId, cleanEmail]
          );
        } catch (e) {}
      }
      const existingUser = await queryGet(`SELECT email, roles FROM users WHERE LOWER(email) = ?`, [cleanEmail]);
      if (existingUser) {
        let existingParsedRoles = [];
        if (existingUser.roles) {
          try {
            const parsed = JSON.parse(existingUser.roles);
            if (Array.isArray(parsed) && parsed.length) existingParsedRoles = parsed.map(r => String(r).toLowerCase().trim());
          } catch {}
        }
        if (existingParsedRoles.some(r => r === 'admin' || r === 'director' || r === 'super_admin') && !callerIsPrivileged) {
          throw new Error('AUTH:Only Admin or Director may modify an admin or director account.');
        }
        if (!explicitRoles && existingParsedRoles.length) {
          effectiveRoles = existingParsedRoles;
        }
        const setClauses = [
          'name = ?',
          'invite_token = ?',
          'department = ?',
          'designation = ?',
          'employee_id = ?',
          'mobile_number = ?',
          'active = 1'
        ];
        const updateArgs = [
          empName,
          inviteToken,
          data.department || 'Operations',
          data.designation || 'Staff',
          empId,
          data.phone || ''
        ];
        if (explicitRoles) {
          setClauses.push('roles = ?');
          updateArgs.push(JSON.stringify(effectiveRoles));
        }
        if (hash) {
          setClauses.push('password_hash = ?');
          updateArgs.push(hash);
        }
        updateArgs.push(cleanEmail);
        await queryRun(
          `UPDATE users SET ${setClauses.join(', ')} WHERE LOWER(email) = ?`,
          updateArgs
        );
      } else {
        await queryRun(
          `INSERT INTO users (email, name, roles, invite_token, password_hash, active, department, designation, employee_id, mobile_number)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          [cleanEmail, empName, JSON.stringify(effectiveRoles), inviteToken, hash, data.department || 'Operations', data.designation || 'Staff', empId, data.phone || '']
        );
      }
    } catch (e) {}

    if (data.send_invite !== false) {
      try {
        const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://lwa-iota.vercel.app').replace(/\/$/, '');
        await sendInviteEmail({
          toEmail: cleanEmail,
          toName: empName,
          inviteUrl: `${baseUrl}/?invite=${inviteToken}`,
          roles: effectiveRoles
        });
        inviteEmailSent = true;
      } catch (emailErr) {
        inviteError = emailErr.message;
        console.error('HRMS employee invite email failed:', emailErr.message);
      }
    }
  }

  // Keep linked users row metadata synced if present
  if (cleanEmail) {
    try {
      await queryRun(
        `UPDATE users SET name = ?, department = ?, designation = ?, employee_id = ?, mobile_number = COALESCE(NULLIF(?, ''), mobile_number), active = ? WHERE LOWER(email) = ?`,
        [empName, data.department || 'Operations', data.designation || 'Staff', empId, data.phone || '', ['inactive', 'terminated'].includes(normalizedStatus) ? 0 : 1, cleanEmail]
      );
    } catch (e) {}
  }

  // Handle primary project allocation if provided
  if (data.primary_project) {
    await queryRun(
      `UPDATE site_project_allocations SET is_primary = 0 WHERE employee_id = ?`,
      [empId]
    );
    const existingAlloc = await queryGet(
      `SELECT id FROM site_project_allocations WHERE employee_id = ? AND project = ?`,
      [empId, data.primary_project]
    );
    if (existingAlloc) {
      await queryRun(
        `UPDATE site_project_allocations SET is_primary = 1, status = 'active' WHERE id = ?`,
        [existingAlloc.id]
      );
    } else {
      await queryRun(`
        INSERT INTO site_project_allocations (employee_id, project, role_at_site, is_primary, status, start_date, allocated_by)
        VALUES (?, ?, ?, 1, 'active', ?, ?)
      `, [empId, data.primary_project, data.designation || 'Staff', getISTToday(), session.user.email]);
    }
  }

  return {
    success: true,
    employee_id: empId,
    inviteEmailSent: typeof inviteEmailSent !== 'undefined' ? inviteEmailSent : false,
    inviteError: typeof inviteError !== 'undefined' ? inviteError : null
  };
}

export async function deleteHrmsEmployee(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { employee_id } = unwrap(params);
  if (!employee_id) throw new Error('employee_id is required');

  return withWriteTransaction(async () => {
    const emp = await queryGet(`SELECT employee_id, name, email, user_email FROM site_employees WHERE employee_id = ?`, [employee_id]);
    if (!emp) throw new Error('Employee not found');

    const cleanupTables = [
      'site_project_allocations',
      'hrms_leave_balances',
      'hrms_leave_requests',
      'hrms_comp_off_requests',
      'hrms_onboarding_tasks',
      'hrms_documents',
      'hrms_salary_structures',
      'hrms_payslips',
      'site_attendance_regularisations',
      'site_attendance_records',
      'hrms_notification_logs',
      'hrms_tax_declarations',
      'hrms_fnf_settlements',
      'hrms_goals',
      'hrms_appraisals',
      'hrms_expense_claims',
      'hrms_loans_advances',
      'hrms_loan_repayments',
      'hrms_helpdesk_tickets',
      'hrms_generated_letters',
      'hrms_leave_accrual_logs'
    ];
    for (const tbl of cleanupTables) {
      await queryRun(`DELETE FROM ${tbl} WHERE employee_id = ?`, [employee_id]).catch(() => {});
    }
    await queryRun(
      `UPDATE hrms_assets SET assigned_to_employee_id = NULL, assigned_date = NULL, status = 'available' WHERE assigned_to_employee_id = ?`,
      [employee_id]
    ).catch(() => {});
    await queryRun(`DELETE FROM site_employees WHERE employee_id = ?`, [employee_id]);

    const emailToDeactivate = emp.user_email || emp.email;
    if (emailToDeactivate) {
      await queryRun(`UPDATE users SET active = 0 WHERE LOWER(email) = LOWER(?)`, [emailToDeactivate]).catch(() => {});
    }

    await recordAuditLog(session.user, 'DELETE_HRMS_EMPLOYEE', `Deleted employee ${employee_id} (${emp.name})`);
    return { success: true, employee_id };
  });
}

export async function updateEmployeeLifecycle(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { employee_id, action, date, reason, notes, confirmation_date, probation_months } = unwrap(params);

  if (!employee_id || !action) {
    throw new Error('employee_id and action are required');
  }

  const emp = await queryGet(`SELECT * FROM site_employees WHERE employee_id = ?`, [employee_id]);
  if (!emp) throw new Error('Employee not found');

  if (action === 'confirm_probation') {
    const confDate = confirmation_date || getISTToday();
    await queryRun(`
      UPDATE site_employees SET confirmation_date = ?, employment_type = 'full_time', updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [confDate, employee_id]);
    await recordAuditLog(session.user, 'CONFIRM_PROBATION', `Confirmed probation for ${employee_id} on ${confDate}`);
  } else if (action === 'extend_probation') {
    const extMonths = probation_months ? Number(probation_months) : 3;
    await queryRun(`
      UPDATE site_employees SET probation_months = probation_months + ?, updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [extMonths, employee_id]);
    await recordAuditLog(session.user, 'EXTEND_PROBATION', `Extended probation for ${employee_id} by ${extMonths} months`);
  } else if (action === 'resignation') {
    const resDate = date || getISTToday();
    const noticeDays = emp.notice_period_days || 30;
    const expExit = new Date(new Date(resDate).getTime() + noticeDays * 86400000).toISOString().split('T')[0];
    await queryRun(`
      UPDATE site_employees SET 
        status = 'on_notice',
        exit_status = 'on_notice',
        resignation_date = ?,
        expected_exit_date = ?,
        exit_reason = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [resDate, expExit, reason || '', employee_id]);
    await recordAuditLog(session.user, 'RESIGNATION_LOGGED', `Logged resignation for ${employee_id}, last working day: ${expExit}`);
  } else if (action === 'relieve' || action === 'terminate') {
    const exitDate = date || getISTToday();
    const nextStatus = action === 'terminate' ? 'terminated' : 'inactive';
    const nextExitStatus = action === 'terminate' ? 'terminated' : 'relieved';
    await queryRun(`
      UPDATE site_employees SET 
        status = ?,
        exit_status = ?,
        exit_date = ?,
        exit_reason = COALESCE(NULLIF(?, ''), exit_reason),
        exit_handover_notes = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [nextStatus, nextExitStatus, exitDate, reason || '', notes || '', employee_id]);
    const exitEmail = emp.user_email || emp.email;
    if (exitEmail) {
      await queryRun(`UPDATE users SET active = 0 WHERE LOWER(email) = LOWER(?)`, [exitEmail]).catch(() => {});
    }
    await recordAuditLog(session.user, action === 'terminate' ? 'EMPLOYEE_TERMINATED' : 'EMPLOYEE_RELIEVED', `${nextExitStatus} employee ${employee_id} on ${exitDate}`);
  } else if (action === 'reactivate') {
    await queryRun(`
      UPDATE site_employees SET status = 'active', exit_status = 'active', exit_date = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = ?
    `, [employee_id]);
    const reactEmail = emp.user_email || emp.email;
    if (reactEmail) {
      await queryRun(`UPDATE users SET active = 1 WHERE LOWER(email) = LOWER(?)`, [reactEmail]).catch(() => {});
    }
    await recordAuditLog(session.user, 'EMPLOYEE_REACTIVATED', `Reactivated employee ${employee_id}`);
  }

  return { success: true };
}

// ---------------------------------------------------------------------------
// 3. Leave Management & Policy Master
// ---------------------------------------------------------------------------
export async function getLeaveTypes(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const filter = unwrap(params);
  if (filter.includeInactive) {
    return await queryAll(`SELECT * FROM hrms_leave_types ORDER BY id ASC`);
  }
  return await queryAll(`SELECT * FROM hrms_leave_types WHERE is_active = 1 ORDER BY id ASC`);
}

export async function saveLeaveType(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);
  if (!data.code || !data.name) throw new Error('Code and Name are required');
  const code = String(data.code).trim().toUpperCase();
  const quota = Number(data.default_quota_annual || 0);
  const isPaid = data.is_paid ? 1 : 0;
  const carryMax = Number(data.carry_forward_max || 0);
  const reqDoc = data.requires_doc ? 1 : 0;
  const isActive = data.is_active != null ? (data.is_active ? 1 : 0) : 1;

  const existing = await queryGet(`SELECT id FROM hrms_leave_types WHERE code = ?`, [code]);
  if (existing) {
    await queryRun(`
      UPDATE hrms_leave_types SET 
        name = ?, default_quota_annual = ?, is_paid = ?, carry_forward_max = ?, requires_doc = ?, is_active = ?
      WHERE code = ?
    `, [data.name.trim(), quota, isPaid, carryMax, reqDoc, isActive, code]);
  } else {
    await queryRun(`
      INSERT INTO hrms_leave_types (code, name, default_quota_annual, is_paid, carry_forward_max, requires_doc, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [code, data.name.trim(), quota, isPaid, carryMax, reqDoc, isActive]);
  }

  let appliedCount = 0;
  if (isActive && (data.apply_to_employees || !existing)) {
    const year = Number(data.year || new Date().getUTCFullYear());
    const emps = (await queryAll(`SELECT employee_id FROM site_employees WHERE status IN ('active', 'on_leave', 'on_notice')`)) || [];
    for (const emp of emps) {
      await queryRun(
        `INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance)
         VALUES (?, ?, ?, ?, ?)`,
        [emp.employee_id, code, year, quota, quota]
      );
      if (data.sync_existing_quota) {
        await queryRun(
          `UPDATE hrms_leave_balances
           SET total_allocated = ?, balance = MAX(0, ? - COALESCE(used, 0)), updated_at = CURRENT_TIMESTAMP
           WHERE employee_id = ? AND leave_type_code = ? AND year = ?`,
          [quota, quota, emp.employee_id, code, year]
        );
      }
      appliedCount++;
    }
  }

  await recordAuditLog(session.user, 'SAVE_LEAVE_TYPE', `Saved leave type ${code} (${data.name.trim()}, quota ${quota}d)${appliedCount ? `, applied to ${appliedCount} employees` : ''}`);
  return { success: true, code, appliedCount };
}

async function syncEmployeeOnboardingStatus(employeeId) {
  try {
    const tasks = await queryAll(
      `SELECT is_mandatory, status FROM hrms_onboarding_tasks WHERE employee_id = ?`,
      [employeeId]
    );
    if (!tasks || !tasks.length) return;
    const mandatory = tasks.filter(t => Number(t.is_mandatory) === 1);
    const allMandDone = mandatory.length > 0 && mandatory.every(t => t.status === 'completed');
    const anyDone = tasks.some(t => t.status === 'completed' || t.status === 'in_review');
    const nextStatus = allMandDone ? 'completed' : (anyDone ? 'in_progress' : 'pending');
    await queryRun(`UPDATE site_employees SET onboarding_status = ? WHERE employee_id = ?`, [nextStatus, employeeId]);
  } catch (e) {}
}

async function expireCompOffCreditsForEmployee(employeeId) {
  try {
    const today = getISTToday();
    const expiredRows = await queryAll(
      `SELECT id, credit_days, COALESCE(used_days, 0) as used_days, worked_date
       FROM hrms_comp_off_requests
       WHERE employee_id = ? AND status = 'approved' AND expires_at IS NOT NULL AND expires_at < ?
         AND credit_days > COALESCE(used_days, 0)`,
      [employeeId, today]
    );
    if (!expiredRows || expiredRows.length === 0) return;

    for (const row of expiredRows) {
      const remaining = Math.max(0, Number(row.credit_days || 0) - Number(row.used_days || 0));
      await queryRun(
        `UPDATE hrms_comp_off_requests SET status = 'expired', review_remarks = COALESCE(review_remarks, '') || ' [Expired on ' || expires_at || ']' WHERE id = ?`,
        [row.id]
      );
      if (remaining > 0) {
        const year = Number((row.worked_date || today).slice(0, 4)) || new Date().getFullYear();
        await queryRun(
          `UPDATE hrms_leave_balances SET balance = MAX(0, balance - ?) WHERE employee_id = ? AND leave_type_code = 'COMP_OFF' AND year = ?`,
          [remaining, employeeId, year]
        );
      }
    }
  } catch (e) {}
}

export async function getEmployeeLeaveBalances(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { employee_id, year } = unwrap(params);
  if (!employee_id) throw new Error('employee_id is required');
  await requireOwnLeaveRecord(employee_id, session.user);
  const targetYear = year ? Number(year) : new Date().getFullYear();

  await expireCompOffCreditsForEmployee(employee_id);

  // Ensure all active leave types exist for this employee & year
  const leaveTypes = (await queryAll(`SELECT code, default_quota_annual FROM hrms_leave_types WHERE is_active = 1`)) || [];
  if (leaveTypes.length > 0) {
    await Promise.all(leaveTypes.map(lt =>
      queryRun(`
        INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance)
        VALUES (?, ?, ?, ?, ?)
      `, [employee_id, lt.code, targetYear, lt.default_quota_annual, lt.default_quota_annual])
    ));
  }

  const balances = await queryAll(`
    SELECT b.*, t.name as leave_type_name, t.is_paid, t.requires_doc
    FROM hrms_leave_balances b
    JOIN hrms_leave_types t ON t.code = b.leave_type_code
    WHERE b.employee_id = ? AND b.year = ?
    ORDER BY t.id ASC
  `, [employee_id, targetYear]);

  return balances || [];
}

export async function applyLeave(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const data = unwrap(params);

  return withWriteTransaction(async () => {
    let employee_id = data.employee_id;
    if (!employee_id) {
      const emp = await queryGet(
        `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
        [session.user.email, session.user.email]
      );
      if (!emp) throw new Error('Employee profile not found for current user');
      employee_id = emp.employee_id;
    }

    if (!data.leave_type_code || !data.start_date || !data.end_date) {
      throw new Error('Leave type, start date and end date are required');
    }

    // Parse dates consistently in UTC YYYY-MM-DD
    const sDate = new Date(`${data.start_date}T00:00:00Z`);
    const eDate = new Date(`${data.end_date}T00:00:00Z`);
    if (!Number.isFinite(+sDate) || !Number.isFinite(+eDate)) throw new Error('Invalid leave dates');
    if (data.is_half_day && +sDate !== +eDate) throw new Error('Half-day leave requires one date');
    if (eDate < sDate) throw new Error('End date cannot be earlier than start date');

    await requireOwnLeaveRecord(employee_id, session.user);
    // Check overlapping leave requests
    const overlap = await queryGet(`
      SELECT id FROM hrms_leave_requests
      WHERE employee_id = ? AND status IN ('pending', 'approved')
        AND start_date <= ? AND end_date >= ?
    `, [employee_id, data.end_date, data.start_date]);

    if (overlap) {
      throw new Error('You already have a pending or approved leave request overlapping these dates.');
    }

    // Fetch holidays and employee weekly off to exclude non-working days from leave deduction
    const holidayRows = (await queryAll(
      `SELECT date, location, title FROM hrms_holidays WHERE date >= ? AND date <= ?`,
      [data.start_date, data.end_date]
    )) || [];
    const empMeta = (await queryGet(
      `SELECT e.weekly_off, e.name, e.reporting_manager,
              (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project,
              (SELECT requires_l2 FROM hrms_approval_chains WHERE entity_type = 'leave' AND is_active = 1 LIMIT 1) as chain_l2,
              (SELECT min_days_for_l2 FROM hrms_approval_chains WHERE entity_type = 'leave' AND is_active = 1 LIMIT 1) as chain_min_days
       FROM site_employees e WHERE e.employee_id = ?`,
      [employee_id]
    )) || {};
    const weeklyOffName = String(empMeta.weekly_off || 'Sunday').toLowerCase();
    const empSite = String(empMeta.primary_project || '').trim().toLowerCase();

    const isNonWorkingDay = (dateStr) => {
      const d = new Date(`${dateStr}T00:00:00Z`);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
      if (dayName === weeklyOffName) return true;
      return holidayRows.some(h => h.date === dateStr && (!h.location || h.location.toLowerCase() === 'all' || h.location.trim().toLowerCase() === empSite));
    };

    let total_days = 0;
    let excludedDaysCount = 0;
    if (data.is_half_day) {
      if (isNonWorkingDay(data.start_date)) {
        throw new Error('Selected date is a company holiday or weekly off; leave cannot be applied.');
      }
      total_days = 0.5;
    } else {
      const cur = new Date(sDate.getTime());
      while (cur <= eDate) {
        const ds = cur.toISOString().split('T')[0];
        if (isNonWorkingDay(ds)) excludedDaysCount++;
        else total_days += 1;
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      if (total_days <= 0) {
        throw new Error('Selected dates fall only on company holidays or weekly offs; no leave deduction required.');
      }
    }

    // Check balance if leave type is paid (auto-seeding balances first if missing)
    const year = sDate.getUTCFullYear();
    const lt = await queryGet(`SELECT is_paid FROM hrms_leave_types WHERE code = ?`, [data.leave_type_code]);
    if (data.leave_type_code === 'COMP_OFF') {
      await expireCompOffCreditsForEmployee(employee_id);
    }
    if (lt && lt.is_paid) {
      // Ensure balance row exists before checking/updating pending
      const ltInfo = await queryGet(`SELECT default_quota_annual FROM hrms_leave_types WHERE code = ?`, [data.leave_type_code]);
      await queryRun(
        `INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance) VALUES (?, ?, ?, ?, ?)`,
        [employee_id, data.leave_type_code, year, ltInfo?.default_quota_annual || 0, ltInfo?.default_quota_annual || 0]
      );

      const bal = await queryGet(
        `SELECT balance - COALESCE(pending, 0) AS balance FROM hrms_leave_balances WHERE employee_id = ? AND leave_type_code = ? AND year = ?`,
        [employee_id, data.leave_type_code, year]
      );
      if (!bal || bal.balance < total_days) {
        throw new Error(`Insufficient leave balance. Available: ${bal?.balance || 0} days, requested: ${total_days} days.`);
      }
    }

    const needsL2 = Boolean(empMeta.chain_l2) && Boolean(empMeta.reporting_manager) && total_days >= Number(empMeta.chain_min_days || 0);
    const maxLevel = needsL2 ? 2 : 1;
    const approvalStage = needsL2 ? 'pending_l1' : 'pending_final';

    // Insert request
    await queryRun(`
      INSERT INTO hrms_leave_requests (
        employee_id, leave_type_code, start_date, end_date, total_days,
        is_half_day, half_day_type, reason, doc_url, status, current_level, max_level, approval_stage
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)
    `, [
      employee_id,
      data.leave_type_code,
      data.start_date,
      data.end_date,
      total_days,
      data.is_half_day ? 1 : 0,
      data.half_day_type || null,
      data.reason || '',
      data.doc_url || null,
      maxLevel,
      approvalStage
    ]);

    // Update pending balance
    await queryRun(`
      UPDATE hrms_leave_balances
      SET pending = pending + ?
      WHERE employee_id = ? AND leave_type_code = ? AND year = ?
    `, [total_days, employee_id, data.leave_type_code, year]);

    // Notify Reporting Manager + HR / Admin / Director approvers
    await createNotification({
      recipientEmail: empMeta.reporting_manager || '',
      recipientRole: 'hr,hr_admin,admin,director',
      type: 'approval_needed',
      title: `Leave Approval Needed: ${empMeta.name || employee_id}`,
      body: `${total_days}d ${data.leave_type_code} (${data.start_date} to ${data.end_date})`,
      recordType: 'Leave Request',
      recordId: employee_id,
      actorName: empMeta.name || session.user.name,
      actorEmail: session.user.email
    });

    return { success: true, total_days, excludedDaysCount };
  });
}

export async function listLeaveRequests(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'leave');
  await initHrmsTables();
  const filter = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  let query = `
    SELECT r.*, e.name as employee_name, e.department, e.designation, e.reporting_manager,
           t.name as leave_type_name, t.is_paid
    FROM hrms_leave_requests r
    JOIN site_employees e ON e.employee_id = r.employee_id
    JOIN hrms_leave_types t ON t.code = r.leave_type_code
    WHERE 1=1
  `;
  const args = [];

  if (!isHR) {
    // Non-HR users see their own leaves AND leaves of employees reporting to them (case-insensitive)
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    query += ` AND (r.employee_id = ? OR LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?)))`;
    args.push(emp?.employee_id ?? '', session.user.email);
  }

  if (filter.employee_id) {
    query += ` AND r.employee_id = ?`;
    args.push(filter.employee_id);
  }

  if (filter.status && filter.status !== 'all') {
    query += ` AND r.status = ?`;
    args.push(filter.status);
  }

  if (filter.department && filter.department !== 'all') {
    query += ` AND e.department = ?`;
    args.push(filter.department);
  }

  query += ` ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC`;
  return (await queryAll(query, args)) || [];
}

export async function reviewLeaveRequest(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const { request_id, action, remarks } = unwrap(params);

  if (!request_id || !['approve', 'reject'].includes(action)) {
    throw new Error('request_id and valid action (approve/reject) are required');
  }

  return withWriteTransaction(async () => {
    const req = await queryGet(`SELECT * FROM hrms_leave_requests WHERE id = ?`, [request_id]);
    if (!req) throw new Error('Leave request not found');
    await requireApproverAccess(req.employee_id, user, 'leave_approve');
    if (req.status !== 'pending') throw new Error(`Request has already been ${req.status}`);

    if (action === 'approve') {
      const locked = await queryGet(`SELECT id FROM hrms_payroll_locks WHERE is_locked = 1
        AND cut_off_start <= ? AND cut_off_end >= ? LIMIT 1`, [req.end_date, req.start_date]);
      if (locked) throw new Error('Unlock the payroll period before approving this leave.');
      const insufficient = await queryGet(`SELECT 1 FROM hrms_leave_types t
        LEFT JOIN hrms_leave_balances b ON b.leave_type_code=t.code AND b.employee_id=? AND b.year=?
        WHERE t.code=? AND t.is_paid=1 AND COALESCE(b.balance,0) < ?`,
        [req.employee_id, Number(req.start_date.slice(0, 4)), req.leave_type_code, req.total_days]);
      if (insufficient) throw new Error('Insufficient leave balance at approval.');

      // Multi-level L1 -> L2 workflow transition when reporting manager (non-HR) approves a 2-level leave
      if (Number(req.max_level || 1) >= 2 && Number(req.current_level || 1) === 1 && !isHRAuthorized(user)) {
        const l1Upd = await queryRun(`
          UPDATE hrms_leave_requests SET
            current_level = 2,
            approval_stage = 'pending_l2',
            l1_reviewed_by = ?,
            l1_reviewed_at = CURRENT_TIMESTAMP,
            review_remarks = ?
          WHERE id = ? AND status = 'pending' AND COALESCE(current_level, 1) = 1
        `, [session.user.email, remarks || 'L1 Manager Approved — Forwarded to HR', request_id]);
        if ((l1Upd?.rowsAffected ?? l1Upd?.changes ?? 1) === 0) {
          throw new Error('Leave request has already been processed or escalated.');
        }

        await createNotification({
          recipientRole: 'hr,hr_admin,admin,director',
          type: 'approval_needed',
          title: `Leave L2 Final Approval Needed (${req.employee_id})`,
          body: `Approved by manager ${session.user.email}; awaiting final HR approval (${req.total_days}d).`,
          recordType: 'Leave Request',
          recordId: String(request_id),
          actorEmail: session.user.email
        });
        return { success: true, status: 'pending_l2' };
      }

      if (Number(req.current_level || 1) >= 2 && !isHRAuthorized(user)) {
        throw new Error('AUTH: Level 2 approval requires HR or Administrator privileges.');
      }
    }
    const year = new Date(`${req.start_date}T00:00:00Z`).getUTCFullYear();
    const newStatus = action === 'approve' ? 'approved' : 'rejected';

    const upd = await queryRun(`
      UPDATE hrms_leave_requests SET
        status = ?,
        approval_stage = ?,
        reviewed_by = ?,
        reviewed_at = CURRENT_TIMESTAMP,
        review_remarks = ?
      WHERE id = ? AND status = 'pending'
    `, [newStatus, newStatus, session.user.email, remarks || '', request_id]);
    if ((upd?.rowsAffected ?? upd?.changes ?? 1) === 0) {
      throw new Error('Leave request has already been reviewed by another approver.');
    }

    if (action === 'approve') {
      // Deduct from balance and reduce pending ONLY upon approval
      await queryRun(`
        UPDATE hrms_leave_balances SET
          used = used + ?,
          pending = MAX(0, pending - ?),
          balance = balance - ?
        WHERE employee_id = ? AND leave_type_code = ? AND year = ?
      `, [req.total_days, req.total_days, req.total_days, req.employee_id, req.leave_type_code, year]);

      // If Comp-Off leave, consume earned credits FIFO
      if (req.leave_type_code === 'COMP_OFF') {
        let toConsume = Number(req.total_days || 0);
        const credits = (await queryAll(
          `SELECT id, credit_days, COALESCE(used_days, 0) as used_days FROM hrms_comp_off_requests
           WHERE employee_id = ? AND status = 'approved' AND credit_days > COALESCE(used_days, 0)
             AND (expires_at IS NULL OR expires_at >= ?)
           ORDER BY expires_at ASC, id ASC`,
          [req.employee_id, req.start_date]
        )) || [];
        for (const c of credits) {
          if (toConsume <= 0) break;
          const avail = Number(c.credit_days) - Number(c.used_days);
          const take = Math.min(avail, toConsume);
          await queryRun(`UPDATE hrms_comp_off_requests SET used_days = COALESCE(used_days, 0) + ? WHERE id = ?`, [take, c.id]);
          toConsume -= take;
        }
      }

      // Reconcile into attendance records automatically (skipping holidays and weekly offs)
      const emp = await queryGet(`SELECT name, weekly_off, email, user_email FROM site_employees WHERE employee_id = ?`, [req.employee_id]);
      const empName = emp?.name || 'Staff';
      const weeklyOffName = String(emp?.weekly_off || 'Sunday').toLowerCase();
      const primaryProj = await queryGet(`
        SELECT project FROM site_project_allocations WHERE employee_id = ? AND is_primary = 1 LIMIT 1
      `, [req.employee_id]);
      const project = primaryProj?.project || 'General';

      const holidayRows = (await queryAll(
        `SELECT date, location FROM hrms_holidays WHERE date >= ? AND date <= ?`,
        [req.start_date, req.end_date]
      )) || [];

      const cur = new Date(`${req.start_date}T00:00:00Z`);
      const end = new Date(`${req.end_date}T00:00:00Z`);
      while (cur <= end) {
        const dateStr = cur.toISOString().split('T')[0];
        const dayName = cur.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
        const isHoliday = holidayRows.some(h => h.date === dateStr && (!h.location || h.location.toLowerCase() === 'all' || h.location.trim().toLowerCase() === project.trim().toLowerCase()));
        if (dayName !== weeklyOffName && !isHoliday) {
          const existingAtt = await queryGet(
            `SELECT id FROM site_attendance_records WHERE employee_id = ? AND date = ?`,
            [req.employee_id, dateStr]
          );
          const attStatus = req.is_half_day ? 'half_day' : 'on_leave';
          if (existingAtt) {
            await queryRun(`
              UPDATE site_attendance_records SET status = ?, flag_reason = ? WHERE id = ?
            `, [attStatus, `Leave Approved (${req.leave_type_code})`, existingAtt.id]);
          } else {
            await queryRun(`
              INSERT INTO site_attendance_records (employee_id, employee_name, project, date, status, flag_reason)
              VALUES (?, ?, ?, ?, ?, ?)
            `, [req.employee_id, empName, project, dateStr, attStatus, `Leave Approved (${req.leave_type_code})`]);
          }
        }
        cur.setUTCDate(cur.getUTCDate() + 1);
      }

      if (emp?.email || emp?.user_email) {
        await createNotification({
          recipientEmail: emp.user_email || emp.email,
          type: 'approved',
          title: `Leave Approved (${req.leave_type_code})`,
          body: `${req.total_days}d leave from ${req.start_date} to ${req.end_date} approved by ${session.user.email}`,
          recordType: 'Leave Request',
          recordId: String(request_id),
          actorEmail: session.user.email
        });
      }

      await recordAuditLog(session.user, 'APPROVE_LEAVE', `Approved ${req.total_days} days leave for ${req.employee_id} (${req.leave_type_code})`);
    } else {
      // Release pending balance
      await queryRun(`
        UPDATE hrms_leave_balances SET
          pending = MAX(0, pending - ?)
        WHERE employee_id = ? AND leave_type_code = ? AND year = ?
      `, [req.total_days, req.employee_id, req.leave_type_code, year]);

      await recordAuditLog(session.user, 'REJECT_LEAVE', `Rejected leave for ${req.employee_id} (${req.leave_type_code})`);
    }

    return { success: true, status: newStatus };
  });
}

export async function cancelLeaveRequest(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { request_id } = unwrap(params);
  if (!request_id) throw new Error('request_id is required');

  return withWriteTransaction(async () => {
    const req = await queryGet(`SELECT * FROM hrms_leave_requests WHERE id = ?`, [request_id]);
    if (!req) throw new Error('Request not found');
    await requireOwnLeaveRecord(req.employee_id, session.user);
    if (req.status !== 'pending') throw new Error('Only pending leave requests can be cancelled');

    const year = new Date(`${req.start_date}T00:00:00Z`).getUTCFullYear();

    const cancelRes = await queryRun(`UPDATE hrms_leave_requests SET status = 'cancelled', approval_stage = 'cancelled' WHERE id = ? AND status = 'pending'`, [request_id]);
    if ((cancelRes?.rowsAffected ?? cancelRes?.changes ?? 1) === 0) {
      throw new Error('Leave request is no longer pending and cannot be cancelled');
    }
    await queryRun(`
      UPDATE hrms_leave_balances SET pending = MAX(0, pending - ?)
      WHERE employee_id = ? AND leave_type_code = ? AND year = ?
    `, [req.total_days, req.employee_id, req.leave_type_code, year]);

    return { success: true };
  });
}

// ---------------------------------------------------------------------------
// 4. Shifts & Working Hours Management
// ---------------------------------------------------------------------------
export async function getHrmsShifts(params, session) {
  requireAuth(session);
  await initHrmsTables();
  return await queryAll(`SELECT * FROM hrms_shifts WHERE is_active = 1 ORDER BY id ASC`);
}

export async function saveHrmsShift(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);

  if (!data.name || !data.start_time || !data.end_time) {
    throw new Error('Shift name, start time and end time are required');
  }

  const code = (data.code || data.name.slice(0, 4)).toUpperCase().replace(/\s+/g, '_');

  if (data.id) {
    await queryRun(`
      UPDATE hrms_shifts SET
        name = ?, code = ?, start_time = ?, end_time = ?, grace_minutes = ?,
        half_day_hours = ?, full_day_hours = ?, break_minutes = ?, is_overnight = ?, is_default = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      data.name, code, data.start_time, data.end_time,
      Number(data.grace_minutes || 15),
      Number(data.half_day_hours || 4.5),
      Number(data.full_day_hours || 8.5),
      Number(data.break_minutes || 60),
      data.is_overnight ? 1 : 0,
      data.is_default ? 1 : 0,
      data.id
    ]);
  } else {
    await queryRun(`
      INSERT INTO hrms_shifts (name, code, start_time, end_time, grace_minutes, half_day_hours, full_day_hours, break_minutes, is_overnight, is_default, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `, [
      data.name, code, data.start_time, data.end_time,
      Number(data.grace_minutes || 15),
      Number(data.half_day_hours || 4.5),
      Number(data.full_day_hours || 8.5),
      Number(data.break_minutes || 60),
      data.is_overnight ? 1 : 0,
      data.is_default ? 1 : 0
    ]);
  }

  return { success: true };
}

export async function deleteHrmsShift(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { id } = unwrap(params);
  if (!id) throw new Error('id is required');
  await queryRun(`UPDATE hrms_shifts SET is_active = 0 WHERE id = ?`, [id]);
  return { success: true };
}

// ---------------------------------------------------------------------------
// 5. Weekly Off & Holiday Calendar
// ---------------------------------------------------------------------------
export async function getHrmsHolidays(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { year, location, category } = unwrap(params);
  const targetYear = year ? Number(year) : new Date().getFullYear();

  let query = `SELECT * FROM hrms_holidays WHERE year = ?`;
  const args = [targetYear];

  if (location && location !== 'all') {
    query += ` AND (location = 'All' OR location = ?)`;
    args.push(location);
  }
  if (category && category !== 'all') {
    query += ` AND type = ?`;
    args.push(category);
  }

  query += ` ORDER BY date ASC`;
  const rows = (await queryAll(query, args)) || [];
  return rows.map(h => {
    let dayName = '';
    try {
      dayName = new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    } catch {}
    return { ...h, day_of_week: dayName };
  });
}

export async function saveHrmsHoliday(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);

  if (!data.title || !data.date) {
    throw new Error('Holiday title and date are required');
  }

  const year = new Date(`${data.date}T00:00:00Z`).getUTCFullYear();

  if (data.id) {
    await queryRun(`
      UPDATE hrms_holidays SET title = ?, date = ?, year = ?, type = ?, location = ?, description = ?
      WHERE id = ?
    `, [data.title.trim(), data.date, year, data.type || 'national', data.location || 'All', data.description || '', data.id]);
    await recordAuditLog(session.user, 'UPDATE_HOLIDAY', `Updated holiday "${data.title}" (${data.date})`);
  } else {
    await queryRun(`
      INSERT INTO hrms_holidays (title, date, year, type, location, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [data.title.trim(), data.date, year, data.type || 'national', data.location || 'All', data.description || '']);
    await recordAuditLog(session.user, 'CREATE_HOLIDAY', `Added holiday "${data.title}" (${data.date})`);
  }

  return { success: true };
}

export async function deleteHrmsHoliday(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { id } = unwrap(params);
  if (!id) throw new Error('id is required');
  await queryRun(`DELETE FROM hrms_holidays WHERE id = ?`, [id]);
  return { success: true };
}

// ---------------------------------------------------------------------------
// 6. Regularisations & Unified Approvals Center
// ---------------------------------------------------------------------------
export async function getPendingApprovalsSummary(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'approvals');
  await initHrmsTables();
  const isHR = isHRAuthorized(session.user);
  const mgrEmail = session.user.email;

  // Leave Requests (Pending)
  let leaveQuery = `
    SELECT r.*, e.name as employee_name, e.department, e.designation, e.reporting_manager, t.name as leave_type_name
    FROM hrms_leave_requests r
    JOIN site_employees e ON e.employee_id = r.employee_id
    JOIN hrms_leave_types t ON t.code = r.leave_type_code
    WHERE r.status = 'pending'
  `;
  const leaveArgs = [];
  if (!isHR) {
    leaveQuery += ` AND COALESCE(r.current_level, 1) = 1 AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))`;
    leaveArgs.push(mgrEmail);
  }
  leaveQuery += ` ORDER BY r.created_at ASC`;
  const leaves = (await queryAll(leaveQuery, leaveArgs)) || [];

  // Attendance Regularisation Requests (Pending)
  let regQuery = `
    SELECT r.*, e.name as employee_name, e.department, e.designation, e.reporting_manager
    FROM site_attendance_regularisations r
    JOIN site_employees e ON e.employee_id = r.employee_id
    WHERE r.status = 'pending'
  `;
  const regArgs = [];
  if (!isHR) {
    regQuery += ` AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))`;
    regArgs.push(mgrEmail);
  }
  regQuery += ` ORDER BY r.created_at ASC`;
  const regularisations = (await queryAll(regQuery, regArgs)) || [];

  // Comp-Off Earning Requests (Pending)
  let compOffQuery = `
    SELECT c.*, e.name as employee_name, e.department, e.designation, e.reporting_manager
    FROM hrms_comp_off_requests c
    JOIN site_employees e ON e.employee_id = c.employee_id
    WHERE c.status = 'pending'
  `;
  const compOffArgs = [];
  if (!isHR) {
    compOffQuery += ` AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))`;
    compOffArgs.push(mgrEmail);
  }
  compOffQuery += ` ORDER BY c.created_at ASC`;
  const compOffs = (await queryAll(compOffQuery, compOffArgs)) || [];

  // Expense Claims (Pending)
  let expenses = [];
  try {
    const canExp = isHR || isPayrollAuthorized(session.user) || hasUserPermission(session.user, 'expense_approve');
    let expSql = `
      SELECT c.*, e.name as employee_name, e.department, e.designation, e.reporting_manager
      FROM hrms_expense_claims c
      JOIN site_employees e ON e.employee_id = c.employee_id
      WHERE c.status = 'pending'
    `;
    const expArgs = [];
    if (!canExp) {
      expSql += ` AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))`;
      expArgs.push(mgrEmail);
    }
    expSql += ` ORDER BY c.created_at ASC`;
    expenses = (await queryAll(expSql, expArgs).catch(() => [])) || [];
  } catch { expenses = []; }

  // Salary Loans / Advances (Pending)
  let loans = [];
  try {
    const canLoan = isHR || isPayrollAuthorized(session.user) || hasUserPermission(session.user, 'loan_approve');
    if (canLoan) {
      loans = (await queryAll(`
        SELECT l.*, e.name as employee_name, e.department, e.designation
        FROM hrms_loans_advances l
        JOIN site_employees e ON e.employee_id = l.employee_id
        WHERE l.status = 'pending'
        ORDER BY l.created_at ASC
      `).catch(() => [])) || [];
    }
  } catch { loans = []; }

  return {
    leaves,
    regularisations,
    compOffs,
    expenses,
    loans,
    totalPending: leaves.length + regularisations.length + compOffs.length + expenses.length + loans.length
  };
}

export async function listHrmsDepartments(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const [saved, fromEmps] = await Promise.all([
    queryAll(`SELECT name FROM hrms_departments ORDER BY name ASC`).catch(() => []),
    queryAll(`SELECT DISTINCT department AS name FROM site_employees WHERE department IS NOT NULL AND TRIM(department) != ''`).catch(() => [])
  ]);
  const defaults = [
    'Operations', 'Site Operations', 'Project Management', 'Procurement',
    'Finance & Accounts', 'Architecture & Design', 'Quality & Safety',
    'MEP Engineering', 'Billing & Estimation', 'Human Resources & Admin'
  ];
  const set = new Set(defaults);
  (saved || []).forEach(r => { if (r?.name?.trim()) set.add(r.name.trim()); });
  (fromEmps || []).forEach(r => { if (r?.name?.trim()) set.add(r.name.trim()); });
  return Array.from(set);
}

export async function saveHrmsDepartment(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const { name } = unwrap(params);
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Department name is required');
  await queryRun(`INSERT OR IGNORE INTO hrms_departments (name, created_by) VALUES (?, ?)`, [clean, user.email]);
  await recordAuditLog(user, 'SAVE_HRMS_DEPARTMENT', `Department "${clean}" added`);
  return { success: true, name: clean };
}

// ---------------------------------------------------------------------------
// 7. Employee Documents Management
// ---------------------------------------------------------------------------
const ALLOWED_DOC_TYPES = new Set([
  'aadhaar', 'pan', 'address_proof', 'education', 'experience',
  'appointment_letter', 'bank_proof', 'resume', 'police_verification', 'other'
]);

const ALLOWED_FILE_EXTENSIONS = /\.(pdf|jpe?g|png)$/i;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']);

export async function listEmployeeDocuments(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'documents');
  await initHrmsTables();
  const { employee_id, doc_type, verification_status } = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  let targetEmpId = employee_id;
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    if (!emp) throw new Error('AUTH: Employee profile not linked');
    if (targetEmpId && targetEmpId !== 'all' && targetEmpId !== emp.employee_id) {
      throw new Error('AUTH: Access denied to employee documents');
    }
    targetEmpId = emp.employee_id;
  }

  let sql = `
    SELECT d.*, e.name as employee_name, e.department, e.designation
    FROM hrms_documents d
    LEFT JOIN site_employees e ON e.employee_id = d.employee_id
    WHERE 1=1
  `;
  const args = [];

  if (targetEmpId && targetEmpId !== 'all') {
    sql += ` AND d.employee_id = ?`;
    args.push(targetEmpId);
  }
  if (doc_type && doc_type !== 'all') {
    sql += ` AND d.doc_type = ?`;
    args.push(doc_type);
  }
  if (verification_status && verification_status !== 'all') {
    sql += ` AND d.verification_status = ?`;
    args.push(verification_status);
  }

  sql += ` ORDER BY d.created_at DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function uploadEmployeeDocument(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const data = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  let employeeId = data.employee_id;
  if (!employeeId) {
    const selfEmp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    employeeId = selfEmp?.employee_id;
  }

  if (!employeeId || !data.doc_type) {
    throw new Error('employee_id and doc_type are required');
  }

  if (!isHR) {
    const selfEmp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE employee_id = ? AND (LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?))`,
      [employeeId, session.user.email, session.user.email]
    );
    if (!selfEmp) throw new Error('AUTH: Access denied to upload documents for another employee');
  }

  const docType = String(data.doc_type).trim().toLowerCase();
  if (!ALLOWED_DOC_TYPES.has(docType)) {
    throw new Error('Unsupported document category');
  }

  let fileUrl = data.file_url || '';
  let fileName = data.file_name || data.fileName || '';
  let fileType = data.file_type || data.fileType || '';
  let fileSize = Number(data.file_size || data.fileSize || 0);
  let attachmentId = null;

  if (data.fileData) {
    if (!fileName) throw new Error('File name is required');
    if (!ALLOWED_FILE_EXTENSIONS.test(fileName) && !ALLOWED_MIME_TYPES.has(String(fileType).toLowerCase())) {
      throw new Error('Only PDF, JPG, JPEG and PNG files are supported');
    }
    const uploaded = await uploadAttachment({
      entityType: 'hrms_document',
      entityId: employeeId,
      fileName,
      fileType: fileType || (fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
      fileSize: fileSize || Math.ceil(String(data.fileData).length * 0.75),
      fileData: data.fileData
    }, session.user);
    fileUrl = uploaded.url;
    const idMatch = String(fileUrl).match(/\/api\/attachments\/(\d+)/);
    attachmentId = idMatch ? Number(idMatch[1]) : null;
  } else if (!fileUrl) {
    throw new Error('Either a document file (PDF/JPG/PNG) or attachment URL is required');
  }

  const res = await queryRun(`
    INSERT INTO hrms_documents (employee_id, doc_type, category, title, file_url, file_name, file_type, file_size, attachment_id, verification_status, expiry_date, notes, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
  `, [
    employeeId,
    docType,
    data.category || docType,
    (data.title || fileName || docType).trim(),
    fileUrl,
    fileName || null,
    fileType || null,
    fileSize || 0,
    attachmentId,
    data.expiry_date || null,
    data.notes || '',
    session.user.email
  ]);

  // Mark matching onboarding task as in_review if pending
  await queryRun(
    `UPDATE hrms_onboarding_tasks SET status = CASE WHEN status = 'pending' THEN 'in_review' ELSE status END WHERE employee_id = ? AND required_doc_type = ?`,
    [employeeId, docType]
  );
  await syncEmployeeOnboardingStatus(employeeId);

  await recordAuditLog(session.user, 'UPLOAD_EMPLOYEE_DOCUMENT', `Uploaded ${docType} for ${employeeId}: ${data.title || fileName}`);
  return { success: true, id: res.lastInsertRowid, file_url: fileUrl };
}

export async function verifyEmployeeDocument(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { document_id, status, notes } = unwrap(params);

  if (!document_id || !['verified', 'rejected', 'pending'].includes(status)) {
    throw new Error('document_id and valid status required');
  }

  const doc = await queryGet(`SELECT * FROM hrms_documents WHERE id = ?`, [document_id]);
  if (!doc) throw new Error('Document not found');

  await queryRun(`
    UPDATE hrms_documents SET verification_status = ?, notes = ?, verified_by = ?, verified_at = CURRENT_TIMESTAMP WHERE id = ?
  `, [status, notes || '', session.user.email, document_id]);

  if (status === 'verified' && doc.doc_type) {
    await queryRun(
      `UPDATE hrms_onboarding_tasks SET status = 'completed', completed_by = ?, completed_at = CURRENT_TIMESTAMP WHERE employee_id = ? AND required_doc_type = ?`,
      [session.user.email, doc.employee_id, doc.doc_type]
    );
  } else if (status === 'rejected') {
    await queryRun(
      `UPDATE hrms_onboarding_tasks SET status = 'pending', remarks = ? WHERE employee_id = ? AND required_doc_type = ? AND status <> 'completed'`,
      [notes || 'Document rejected, re-upload required', doc.employee_id, doc.doc_type]
    );
  }
  await syncEmployeeOnboardingStatus(doc.employee_id);

  await recordAuditLog(session.user, 'VERIFY_EMPLOYEE_DOCUMENT', `Marked doc #${document_id} (${doc.doc_type}) as ${status} for ${doc.employee_id}`);
  return { success: true };
}

export async function deleteEmployeeDocument(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { document_id } = unwrap(params);
  if (!document_id) throw new Error('document_id is required');
  const doc = await queryGet(`SELECT * FROM hrms_documents WHERE id = ?`, [document_id]);
  if (!doc) throw new Error('Document not found');

  const isHR = isHRAuthorized(session.user);
  if (!isHR && doc.uploaded_by?.toLowerCase() !== session.user.email.toLowerCase()) {
    throw new Error('AUTH: Document deletion denied');
  }
  await queryRun(`DELETE FROM hrms_documents WHERE id = ?`, [document_id]);
  if (doc.attachment_id) {
    try { await queryRun(`DELETE FROM attachments WHERE id = ?`, [doc.attachment_id]); } catch {}
  }
  return { success: true };
}

// ---------------------------------------------------------------------------
// 8. HR Policies & Announcements Master
// ---------------------------------------------------------------------------
export async function getHrmsAnnouncements(params, session) {
  requireAuth(session);
  await initHrmsTables();
  return await queryAll(`SELECT * FROM hrms_announcements ORDER BY is_pinned DESC, created_at DESC`);
}

export async function saveHrmsAnnouncement(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);

  if (!data.title || !data.content) {
    throw new Error('Title and content are required');
  }

  const targetDept = data.target_dept || 'All';
  const targetProject = data.target_project || 'All';
  const category = data.category || 'announcement';

  if (data.id) {
    await queryRun(`
      UPDATE hrms_announcements SET 
        title = ?, category = ?, content = ?, doc_url = ?, target_dept = ?, target_project = ?, is_pinned = ?
      WHERE id = ?
    `, [data.title, category, data.content, data.doc_url || null, targetDept, targetProject, data.is_pinned ? 1 : 0, data.id]);
    return { success: true };
  }

  const ins = await queryRun(`
    INSERT INTO hrms_announcements (title, category, content, doc_url, target_dept, target_project, is_pinned, published_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [data.title, category, data.content, data.doc_url || null, targetDept, targetProject, data.is_pinned ? 1 : 0, user.email]);

  // Notify and email active employees in scope (non-blocking)
  try {
    let empSql = `
      SELECT DISTINCT e.employee_id, e.name, COALESCE(NULLIF(e.user_email, ''), e.email) AS notify_email
      FROM site_employees e
      WHERE e.status IN ('active', 'on_leave', 'on_notice')
    `;
    const empArgs = [];
    if (targetDept && targetDept !== 'All') {
      empSql += ` AND e.department = ?`;
      empArgs.push(targetDept);
    }
    if (targetProject && targetProject !== 'All' && targetProject !== 'All Projects') {
      empSql += ` AND e.employee_id IN (SELECT employee_id FROM site_project_allocations WHERE project = ? AND status = 'active')`;
      empArgs.push(targetProject);
    }
    const recipients = await queryAll(empSql, empArgs);
    const seenEmails = new Set();
    const emailList = [];
    const notifJobs = [];
    for (const r of (recipients || [])) {
      const em = String(r.notify_email || '').trim().toLowerCase();
      if (!em || seenEmails.has(em)) continue;
      seenEmails.add(em);
      emailList.push(em);
      notifJobs.push(
        createNotification({
          recipientEmail: em,
          type: 'company_notice',
          title: `Notice: ${String(data.title).trim()}`,
          body: String(data.content).trim().slice(0, 180),
          recordType: 'Announcement',
          recordId: String(ins?.lastInsertRowid || ''),
          actorName: user.name || user.email,
          actorEmail: user.email
        }).catch(() => {})
      );
    }
    if (notifJobs.length > 0) await Promise.all(notifJobs);
    if (emailList.length > 0) {
      for (let i = 0; i < emailList.length; i += 45) {
        await sendAnnouncementEmail({
          toEmail: emailList.slice(i, i + 45),
          title: String(data.title).trim(),
          content: String(data.content).trim(),
          priority: category,
          targetProject,
          postedBy: user.name || user.email
        }).catch(() => {});
      }
    }
  } catch (notifyErr) {
    console.warn('[saveHrmsAnnouncement] Notification/email warning:', notifyErr?.message);
  }

  return { success: true, id: ins?.lastInsertRowid };
}

export async function deleteHrmsAnnouncement(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { id } = unwrap(params);
  if (!id) throw new Error('id is required');
  await queryRun(`DELETE FROM hrms_announcements WHERE id = ?`, [id]);
  return { success: true };
}

// ---------------------------------------------------------------------------
// 9. HRMS Policy Settings
// ---------------------------------------------------------------------------
export async function getHrmsSettings(params, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'settings');
  await initHrmsTables();
  const rows = await queryAll(`SELECT key, value FROM hrms_policies_settings`);
  const settings = {};
  rows.forEach(r => { settings[r.key] = r.value; });
  return settings;
}

export async function saveHrmsSettings(params, session) {
  requireHRAuthorized(session);
  requireHrmsTabNotDenied(session.user, 'settings');
  await initHrmsTables();
  const settings = unwrap(params);

  for (const [key, value] of Object.entries(settings)) {
    await queryRun(`
      INSERT INTO hrms_policies_settings (key, value, updated_at) 
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `, [key, String(value)]);
  }

  await recordAuditLog(session.user, 'UPDATE_HRMS_SETTINGS', 'Updated HRMS policy settings');
  return { success: true };
}

// ---------------------------------------------------------------------------
// 10. PAYROLL ATTENDANCE CALCULATION ENGINE & EXPORT
// ---------------------------------------------------------------------------

/**
 * Computes the month's start and end dates based on year, month and cutoff configuration.
 */
function getCutoffDateRange(year, month, cutoffType = 'calendar') {
  if (cutoffType === '26th_to_25th') {
    // 26th of previous month to 25th of target month
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const startStr = `${prevYear}-${String(prevMonth).padStart(2, '0')}-26`;
    const endStr = `${year}-${String(month).padStart(2, '0')}-25`;
    return { startDate: startStr, endDate: endStr };
  } else {
    // Standard calendar month (1st to last day)
    const lastDay = new Date(year, month, 0).getDate();
    const startStr = `${year}-${String(month).padStart(2, '0')}-01`;
    const endStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { startDate: startStr, endDate: endStr };
  }
}

/**
 * Enterprise Payroll Attendance Engine.
 * Calculates exact calendar days, eligible days, present days, half days, paid leaves,
 * LOPs, weekly offs, paid holidays, absent days, late marks, overtime and payable days.
 */
export async function getMonthlyPayrollAttendance(params, session) {
  return calculatePayroll(params, session);
}

async function calculatePayroll(params, session, captureLegacy = false) {
  const user = requireAuth(session);
  if (!isPayrollAuthorized(user)) throw new Error('AUTH: Payroll access required');
  await initHrmsTables();

  const filter = unwrap(params);
  const now = new Date();
  const year = filter.year ? Number(filter.year) : now.getFullYear();
  const month = filter.month ? Number(filter.month) : (now.getMonth() + 1);

  // Load configured policies
  const settingsRows = await queryAll(`SELECT key, value FROM hrms_policies_settings`);
  const settings = {};
  settingsRows.forEach(r => { settings[r.key] = r.value; });

  const cutoffType = filter.cutoff_type || settings.default_cutoff_type || 'calendar';
  let { startDate, endDate } = getCutoffDateRange(year, month, cutoffType);

  // Check lock status
  const lock = await queryGet(`
    SELECT * FROM hrms_payroll_locks WHERE month = ? AND year = ?
  `, [month, year]);

  if (lock?.is_locked) {
    startDate = lock.cut_off_start;
    endDate = lock.cut_off_end;
    if (!lock.snapshot && !captureLegacy) {
      return withWriteTransaction(async () => {
        const full = await calculatePayroll({ month, year }, session, true);
        if (full.isLocked) {
          await queryRun(`UPDATE hrms_payroll_locks SET snapshot=? WHERE month=? AND year=? AND is_locked=1 AND snapshot IS NULL`,
            [JSON.stringify({ ...full, lockInfo: null }), month, year]);
        }
        return calculatePayroll(params, session);
      });
    }
    if (lock.snapshot) {
      const { snapshot, ...lockInfo } = lock;
      const saved = JSON.parse(snapshot);
      const summary = saved.summary.filter(row =>
        (!filter.department || filter.department === 'all' || row.department === filter.department) &&
        (!filter.project || filter.project === 'all' || row.projects.includes(filter.project)));
      const dailyMatrix = Object.fromEntries(summary.map(row => [row.employee_id, saved.dailyMatrix[row.employee_id]]));
      return { ...saved, summary, dailyMatrix, isLocked: true, lockInfo };
    }
  }

  // Load holidays in this period
  const holidays = await queryAll(`
    SELECT * FROM hrms_holidays WHERE date >= ? AND date <= ?
  `, [startDate, endDate]);
  const holidayMap = new Map();
  for (const holiday of holidays) {
    const onDate = holidayMap.get(holiday.date) || [];
    onDate.push(holiday);
    holidayMap.set(holiday.date, onDate);
  }

  // Load eligible employees
  let empQuery = `
    SELECT e.*, 
      (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project,
      (SELECT json_group_array(a.project) FROM site_project_allocations a WHERE a.employee_id=e.employee_id AND a.status='active') AS projects_json,
      s.start_time AS shift_start, s.end_time AS shift_end, s.grace_minutes AS shift_grace
    FROM site_employees e LEFT JOIN hrms_shifts s ON s.id=e.shift_id
    WHERE (e.status IN ('active', 'on_leave', 'on_notice')
       OR (e.exit_date IS NOT NULL AND e.exit_date >= ?))
  `;
  const empArgs = [startDate];

  if (filter.project && filter.project !== 'all') {
    empQuery += ` AND e.employee_id IN (SELECT employee_id FROM site_project_allocations WHERE project = ? AND status = 'active')`;
    empArgs.push(filter.project);
  }

  if (filter.department && filter.department !== 'all') {
    empQuery += ` AND e.department = ?`;
    empArgs.push(filter.department);
  }

  empQuery += ` ORDER BY e.name ASC`;
  const employees = await queryAll(empQuery, empArgs);

  // Generate date list between startDate and endDate in UTC
  const dateList = [];
  let dCur = new Date(`${startDate}T00:00:00Z`);
  const dEnd = new Date(`${endDate}T00:00:00Z`);
  while (dCur <= dEnd) {
    dateList.push(dCur.toISOString().split('T')[0]);
    dCur.setUTCDate(dCur.getUTCDate() + 1);
  }
  const calendarDays = dateList.length;

  // Load all attendance records in this period
  const attendanceRows = await queryAll(`
    SELECT * FROM site_attendance_records 
    WHERE date >= ? AND date <= ?
  `, [startDate, endDate]);

  const attByEmpAndDate = {};
  attendanceRows.forEach(a => {
    if (!attByEmpAndDate[a.employee_id]) attByEmpAndDate[a.employee_id] = {};
    attByEmpAndDate[a.employee_id][a.date] = a;
  });

  // Load all approved leaves in this period
  const approvedLeaves = await queryAll(`
    SELECT r.*, t.is_paid 
    FROM hrms_leave_requests r
    JOIN hrms_leave_types t ON t.code = r.leave_type_code
    WHERE r.status = 'approved' AND r.start_date <= ? AND r.end_date >= ?
  `, [endDate, startDate]);

  const leavesByEmpAndDate = {};
  approvedLeaves.forEach(lv => {
    let lCur = new Date(`${lv.start_date}T00:00:00Z`);
    const lEnd = new Date(`${lv.end_date}T00:00:00Z`);
    while (lCur <= lEnd) {
      const ds = lCur.toISOString().split('T')[0];
      if (ds >= startDate && ds <= endDate) {
        if (!leavesByEmpAndDate[lv.employee_id]) leavesByEmpAndDate[lv.employee_id] = {};
        leavesByEmpAndDate[lv.employee_id][ds] = lv;
      }
      lCur.setUTCDate(lCur.getUTCDate() + 1);
    }
  });

  const payrollSummary = [];
  const dailyMatrix = {};
  const todayStr = getISTToday();

  for (const emp of employees) {
    let eligibleDays = 0;
    let presentDays = 0;
    let halfDays = 0;
    let paidLeaveDays = 0;
    let unpaidLeaveDays = 0;
    let weeklyOffDays = 0;
    let paidHolidayDays = 0;
    let absentDays = 0;
    let lateArrivals = 0;
    let earlyDepartures = 0;
    let totalOvertimeHours = 0;
    let exceptionsCount = 0;

    const empJoining = emp.joining_date ? emp.joining_date.split('T')[0] : null;
    const empExit = emp.exit_date ? emp.exit_date.split('T')[0] : null;
    const projects = JSON.parse(emp.projects_json || '[]');
    const weeklyOffDayName = emp.weekly_off || 'Sunday';

    dailyMatrix[emp.employee_id] = {};

    for (const dt of dateList) {
      // Check employment eligibility on this date
      if (empJoining && dt < empJoining) {
        dailyMatrix[emp.employee_id][dt] = { code: 'NE', status: 'Not Employed' };
        continue;
      }
      if (empExit && dt > empExit) {
        dailyMatrix[emp.employee_id][dt] = { code: 'EX', status: 'Relieved' };
        continue;
      }
      if (dt > todayStr) {
        dailyMatrix[emp.employee_id][dt] = { code: 'UP', status: 'Upcoming' };
        continue;
      }

      eligibleDays++;

      const dayOfWeek = new Date(`${dt}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
      const isWeeklyOff = dayOfWeek.toLowerCase() === weeklyOffDayName.toLowerCase();
      const site = attByEmpAndDate[emp.employee_id]?.[dt]?.project || emp.primary_project || '';
      const holiday = holidayMap.get(dt)?.find(h => !h.location || h.location.toLowerCase() === 'all' ||
        h.location.trim().toLowerCase() === site.trim().toLowerCase());

      const att = attByEmpAndDate[emp.employee_id]?.[dt];
      const lv = leavesByEmpAndDate[emp.employee_id]?.[dt];

      if (att) {
        // Employee has a physical punch record
        if (att.status === 'present') {
          presentDays += 1;
          dailyMatrix[emp.employee_id][dt] = { code: 'P', status: 'Present', hours: att.total_hours };
        } else if (att.status === 'half_day') {
          halfDays += 1;
          dailyMatrix[emp.employee_id][dt] = { code: 'HD', status: 'Half Day', hours: att.total_hours };
          if (lv?.is_half_day) {
            if (lv.is_paid) paidLeaveDays += 0.5;
            else unpaidLeaveDays += 0.5;
            dailyMatrix[emp.employee_id][dt] = { code: 'HL', status: `Half Leave (${lv.leave_type_code})` };
          }
        } else if (att.status === 'on_leave') {
          if (lv && lv.is_paid) {
            paidLeaveDays += 1;
            dailyMatrix[emp.employee_id][dt] = { code: 'PL', status: `Leave (${lv.leave_type_code})` };
          } else {
            unpaidLeaveDays += 1;
            dailyMatrix[emp.employee_id][dt] = { code: 'LOP', status: 'Loss of Pay' };
          }
        } else {
          presentDays += 1;
          dailyMatrix[emp.employee_id][dt] = { code: 'P', status: 'Present', hours: att.total_hours };
        }

        if (emp.shift_start && emp.shift_end && !isWeeklyOff && !holiday && att.status !== 'on_leave' && !lv?.is_half_day) {
          const padTime = (t) => String(t).trim().replace(/^(\d):/, '0$1:');
          const shiftStart = Date.parse(`${dt}T${padTime(emp.shift_start)}+05:30`);
          let shiftEnd = Date.parse(`${dt}T${padTime(emp.shift_end)}+05:30`);
          if (Number.isFinite(shiftStart) && Number.isFinite(shiftEnd)) {
            if (shiftEnd <= shiftStart) shiftEnd += 86400000;
            const grace = Number(emp.shift_grace ?? settings.late_grace_minutes ?? 0) * 60000;
            if (Date.parse(att.punch_in_time) > shiftStart + grace) lateArrivals++;
            if (Date.parse(att.punch_out_time) < shiftEnd) earlyDepartures++;
          }
        }

        // Flag missing punches
        if (att.punch_in_time && !att.punch_out_time) {
          exceptionsCount++;
        }

        // Overtime check
        if (att.total_hours && att.total_hours > 8.5) {
          totalOvertimeHours += Math.round((att.total_hours - 8.5) * 10) / 10;
        }
      } else if (lv) {
        // Approved leave
        if (lv.is_half_day) {
          if (lv.is_paid) paidLeaveDays += 0.5;
          else unpaidLeaveDays += 0.5;
          dailyMatrix[emp.employee_id][dt] = { code: 'HL', status: `Half Leave (${lv.leave_type_code})` };
        } else {
          if (lv.is_paid) {
            paidLeaveDays += 1;
            dailyMatrix[emp.employee_id][dt] = { code: 'PL', status: `Paid Leave (${lv.leave_type_code})` };
          } else {
            unpaidLeaveDays += 1;
            dailyMatrix[emp.employee_id][dt] = { code: 'LOP', status: 'Unpaid Leave' };
          }
        }
      } else if (holiday) {
        paidHolidayDays += 1;
        dailyMatrix[emp.employee_id][dt] = { code: 'H', status: `Holiday: ${holiday.title}` };
      } else if (isWeeklyOff) {
        weeklyOffDays += 1;
        dailyMatrix[emp.employee_id][dt] = { code: 'WO', status: 'Weekly Off' };
      } else {
        // Unauthorized Absence
        absentDays += 1;
        dailyMatrix[emp.employee_id][dt] = { code: 'A', status: 'Absent' };
      }
    }

    // Late penalty rule: configurable deduction (e.g. 3 late marks = 0.5 day LOP)
    const latePenaltyThreshold = Number(settings.late_penalty_count || 3);
    const lateDeductionDays = latePenaltyThreshold > 0 
      ? Math.floor(lateArrivals / latePenaltyThreshold) * 0.5 
      : 0;

    // Payable days formula:
    // Present + 0.5 * HalfDay + PaidLeave + WeeklyOffs + PaidHolidays - LatePenalty
    // Strictly capped at Eligible Days
    const calculatedPayable = (presentDays + (halfDays * 0.5) + paidLeaveDays + weeklyOffDays + paidHolidayDays) - lateDeductionDays;
    const payableDays = Math.min(eligibleDays, Math.max(0, calculatedPayable));

    payrollSummary.push({
      employee_id: emp.employee_id,
      name: emp.name,
      department: emp.department || 'Operations',
      designation: emp.designation || 'Staff',
      project: emp.primary_project || 'General',
      projects,
      calendar_days: calendarDays,
      eligible_days: eligibleDays,
      present_days: presentDays,
      half_days: halfDays,
      paid_leave_days: paidLeaveDays,
      unpaid_leave_days: unpaidLeaveDays + lateDeductionDays,
      weekly_off_days: weeklyOffDays,
      paid_holiday_days: paidHolidayDays,
      absent_days: absentDays,
      late_arrivals: lateArrivals,
      early_departures: earlyDepartures,
      overtime_hours: totalOvertimeHours,
      payable_days: payableDays,
      exceptions_count: exceptionsCount,
      bank_name: emp.bank_name || '',
      bank_account_no: emp.bank_account_no || '',
      bank_ifsc: emp.bank_ifsc || '',
      pan_no: emp.pan_no || ''
    });
  }

  return {
    month,
    year,
    startDate,
    endDate,
    calendarDays,
    isLocked: !!lock?.is_locked,
    lockInfo: lock ? { ...lock, snapshot: undefined } : null,
    summary: payrollSummary,
    dailyMatrix,
    dateList
  };
}

export async function lockMonthlyAttendance(params, session) {
  const user = requireAuth(session);
  const perms = parseUserPermissions(user.permissions);
  if (perms.payroll_manage === false || (!isHRAuthorized(user) && !hasUserPermission(user, 'payroll_manage'))) {
    throw new Error('AUTH: Payroll lock permission required');
  }
  await initHrmsTables();
  const { month, year, action, notes, reason } = unwrap(params);

  if (!month || !year) throw new Error('month and year are required');



  if (action === 'unlock') {
    await queryRun(`
      UPDATE hrms_payroll_locks SET 
        is_locked = 0,
        unlocked_by = ?,
        unlocked_at = CURRENT_TIMESTAMP,
        unlock_reason = ?,
        version = version + 1
      WHERE month = ? AND year = ?
    `, [session.user.email, reason || 'Administrative Unlock', Number(month), Number(year)]);

    await recordAuditLog(session.user, 'UNLOCK_PAYROLL_ATTENDANCE', `Unlocked attendance for ${month}/${year}. Reason: ${reason || 'N/A'}`);
    return { success: true, is_locked: false };
  }
  return withWriteTransaction(async () => {
    const report = await getMonthlyPayrollAttendance({ month, year, cutoff_type: unwrap(params).cutoff_type }, session);
    if (report.isLocked) return { success: true, is_locked: true };
    const { startDate, endDate } = report;
    await queryRun(`
      INSERT INTO hrms_payroll_locks (month, year, cut_off_start, cut_off_end, is_locked, locked_by, notes, snapshot)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(month, year) DO UPDATE SET
        is_locked = 1,
        cut_off_start = excluded.cut_off_start, cut_off_end = excluded.cut_off_end,
        snapshot = excluded.snapshot,
        locked_by = excluded.locked_by,
        locked_at = CURRENT_TIMESTAMP,
        notes = excluded.notes,
        version = version + 1
    `, [Number(month), Number(year), startDate, endDate, session.user.email, notes || 'Locked by HR', JSON.stringify({ ...report, lockInfo: null })]);

    await recordAuditLog(session.user, 'LOCK_PAYROLL_ATTENDANCE', `Locked attendance for ${month}/${year}`);
    return { success: true, is_locked: true };
  });
}

// ---------------------------------------------------------------------------
// 11. Employee Onboarding Checklist & Completion Tracker
// ---------------------------------------------------------------------------
export async function getOnboardingChecklist(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const { employee_id } = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  if (employee_id && employee_id !== 'all') {
    await requireOwnLeaveRecord(employee_id, session.user);
    await ensureOnboardingChecklistForEmployee(employee_id);
    const tasks = (await queryAll(
      `SELECT * FROM hrms_onboarding_tasks WHERE employee_id = ? ORDER BY is_mandatory DESC, id ASC`,
      [employee_id]
    )) || [];
    const docs = (await queryAll(
      `SELECT id, doc_type, title, verification_status, file_url, file_name, created_at FROM hrms_documents WHERE employee_id = ? ORDER BY created_at DESC`,
      [employee_id]
    )) || [];
    const total = tasks.length;
    const completed = tasks.filter(t => t.status === 'completed').length;
    const mandatoryPending = tasks.filter(t => Number(t.is_mandatory) === 1 && t.status !== 'completed').length;
    return {
      employee_id,
      tasks,
      documents: docs,
      summary: {
        total,
        completed,
        pending: total - completed,
        mandatoryPending,
        percent: total > 0 ? Math.round((completed / total) * 100) : 0
      }
    };
  }

  if (!isHR) throw new Error('AUTH: HR access required to view company-wide onboarding summary');

  const employees = (await queryAll(
    `SELECT employee_id, name, department, designation, joining_date, status, onboarding_status, pan_no, aadhaar_no, bank_account_no
     FROM site_employees WHERE status IN ('active', 'on_leave', 'on_notice') ORDER BY joining_date DESC, name ASC`
  )) || [];

  const existingTaskEmps = new Set(
    ((await queryAll(`SELECT DISTINCT employee_id FROM hrms_onboarding_tasks`)) || []).map(r => r.employee_id)
  );
  const missingTaskEmps = employees.filter(e => !existingTaskEmps.has(e.employee_id));
  if (missingTaskEmps.length > 0) {
    await Promise.all(missingTaskEmps.map(e => ensureOnboardingChecklistForEmployee(e.employee_id)));
  }

  const allTasks = (await queryAll(`SELECT employee_id, status, is_mandatory FROM hrms_onboarding_tasks`)) || [];
  const allDocs = (await queryAll(`SELECT employee_id, verification_status FROM hrms_documents`)) || [];

  const taskMap = new Map();
  allTasks.forEach(t => {
    if (!taskMap.has(t.employee_id)) taskMap.set(t.employee_id, []);
    taskMap.get(t.employee_id).push(t);
  });
  const docMap = new Map();
  allDocs.forEach(d => {
    if (!docMap.has(d.employee_id)) docMap.set(d.employee_id, []);
    docMap.get(d.employee_id).push(d);
  });

  return employees.map(e => {
    const tList = taskMap.get(e.employee_id) || [];
    const dList = docMap.get(e.employee_id) || [];
    const total = tList.length;
    const completed = tList.filter(t => t.status === 'completed').length;
    const mandatoryPending = tList.filter(t => Number(t.is_mandatory) === 1 && t.status !== 'completed').length;
    return {
      ...e,
      total_tasks: total,
      completed_tasks: completed,
      pending_tasks: total - completed,
      mandatory_pending: mandatoryPending,
      completion_pct: total > 0 ? Math.round((completed / total) * 100) : 0,
      docs_uploaded: dList.length,
      docs_verified: dList.filter(d => d.verification_status === 'verified').length,
      docs_pending: dList.filter(d => d.verification_status === 'pending').length
    };
  });
}

export async function updateOnboardingTask(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const { task_id, employee_id, task_key, status, remarks } = unwrap(params);
  if (!['pending', 'in_review', 'completed', 'waived'].includes(status)) {
    throw new Error('Valid onboarding status is required');
  }

  let targetEmpId = employee_id;
  let taskTitle = task_key || 'Onboarding Task';

  if (task_id) {
    const row = await queryGet(`SELECT employee_id, title FROM hrms_onboarding_tasks WHERE id = ?`, [task_id]);
    if (!row) throw new Error('Onboarding task not found');
    targetEmpId = row.employee_id;
    taskTitle = row.title || taskTitle;
    await queryRun(
      `UPDATE hrms_onboarding_tasks SET status = ?, remarks = COALESCE(?, remarks), completed_by = ?, completed_at = ? WHERE id = ?`,
      [status, remarks ?? null, status === 'completed' ? user.email : null, status === 'completed' ? new Date().toISOString() : null, task_id]
    );
    await syncEmployeeOnboardingStatus(row.employee_id);
  } else if (employee_id && task_key) {
    await ensureOnboardingChecklistForEmployee(employee_id);
    await queryRun(
      `UPDATE hrms_onboarding_tasks SET status = ?, remarks = COALESCE(?, remarks), completed_by = ?, completed_at = ? WHERE employee_id = ? AND task_key = ?`,
      [status, remarks ?? null, status === 'completed' ? user.email : null, status === 'completed' ? new Date().toISOString() : null, employee_id, task_key]
    );
    await syncEmployeeOnboardingStatus(employee_id);
  } else {
    throw new Error('task_id or (employee_id and task_key) is required');
  }

  try {
    const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [targetEmpId]);
    if (emp?.notify_email) {
      await createNotification({
        recipientEmail: emp.notify_email,
        type: 'task_assigned',
        title: `Onboarding Task Updated: ${taskTitle}`,
        body: `Status changed to ${status.replace(/_/g, ' ')}${remarks ? ` — ${remarks}` : ''}`,
        recordType: 'Onboarding Task',
        recordId: String(task_id || task_key || targetEmpId),
        actorName: user.name || user.email,
        actorEmail: user.email
      });
    }
  } catch {}

  return { success: true };
}

// ---------------------------------------------------------------------------
// 12. Compensatory Off (Comp-Off) Management
// ---------------------------------------------------------------------------
export async function getCompOffSummary(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const data = unwrap(params);
  let employeeId = data.employee_id;
  if (!employeeId) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    if (!emp) throw new Error('Employee profile not found');
    employeeId = emp.employee_id;
  } else {
    await requireOwnLeaveRecord(employeeId, session.user);
  }

  await expireCompOffCreditsForEmployee(employeeId);

  const settingsRows = (await queryAll(`SELECT key, value FROM hrms_policies_settings WHERE key LIKE 'comp_off%'`)) || [];
  const rules = {};
  settingsRows.forEach(r => { rules[r.key] = r.value; });

  const requests = (await queryAll(
    `SELECT * FROM hrms_comp_off_requests WHERE employee_id = ? ORDER BY worked_date DESC, id DESC`,
    [employeeId]
  )) || [];

  const today = getISTToday();
  let earned = 0;
  let utilised = 0;
  let pendingCredit = 0;
  let expired = 0;
  let available = 0;

  requests.forEach(r => {
    const cr = Number(r.credit_days || 0);
    const used = Number(r.used_days || 0);
    if (r.status === 'pending') {
      pendingCredit += cr;
    } else if (r.status === 'approved') {
      earned += cr;
      utilised += used;
      if (!r.expires_at || r.expires_at >= today) {
        available += Math.max(0, cr - used);
      } else {
        expired += Math.max(0, cr - used);
      }
    } else if (r.status === 'expired') {
      earned += cr;
      utilised += used;
      expired += Math.max(0, cr - used);
    }
  });

  // Eligible extra-work dates from last 60 days attendance (worked on holiday/weekoff or overtime hours)
  const minHalf = Number(rules.comp_off_min_hours_half || 4);
  const cutoff = addDaysToDateStr(today, -60);
  const attRows = (await queryAll(
    `SELECT date, project, total_hours, status FROM site_attendance_records
     WHERE employee_id = ? AND date >= ? AND punch_in_time IS NOT NULL ORDER BY date DESC`,
    [employeeId, cutoff]
  )) || [];
  const holidays = (await queryAll(`SELECT date, title FROM hrms_holidays WHERE date >= ?`, [cutoff])) || [];
  const empRow = await queryGet(`SELECT weekly_off FROM site_employees WHERE employee_id = ?`, [employeeId]);
  const weeklyOffName = String(empRow?.weekly_off || 'Sunday').toLowerCase();
  const claimedDates = new Set(requests.filter(r => r.status !== 'rejected').map(r => r.worked_date));

  const eligibleDates = attRows.filter(a => {
    if (claimedDates.has(a.date)) return false;
    const isHol = holidays.some(h => h.date === a.date);
    const dayName = new Date(`${a.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
    const isWO = dayName === weeklyOffName;
    return (isHol || isWO || Number(a.total_hours || 0) >= 10) && Number(a.total_hours || 0) >= minHalf;
  });

  return {
    employee_id: employeeId,
    balance: { earned, utilised, pending: pendingCredit, expired, available },
    rules: {
      validity_days: Number(rules.comp_off_validity_days || 90),
      min_hours_full: Number(rules.comp_off_min_hours_full || 8),
      min_hours_half: Number(rules.comp_off_min_hours_half || 4)
    },
    requests,
    eligibleDates
  };
}

export async function applyCompOffCredit(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const data = unwrap(params);

  let employeeId = data.employee_id;
  if (!employeeId) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    if (!emp) throw new Error('Employee profile not found');
    employeeId = emp.employee_id;
  } else {
    await requireOwnLeaveRecord(employeeId, session.user);
  }

  if (!data.worked_date || !data.reason?.trim()) {
    throw new Error('Worked date and reason are required');
  }
  const today = getISTToday();
  if (data.worked_date > today) {
    throw new Error('Comp-Off cannot be applied for a future date');
  }

  const creditDays = Number(data.credit_days) === 0.5 ? 0.5 : 1;
  const dup = await queryGet(
    `SELECT id FROM hrms_comp_off_requests WHERE employee_id = ? AND worked_date = ? AND status IN ('pending', 'approved')`,
    [employeeId, data.worked_date]
  );
  if (dup) {
    throw new Error(`Comp-Off credit request already exists for ${data.worked_date}`);
  }

  // Check attendance record if available
  const att = await queryGet(
    `SELECT total_hours, punch_in_time FROM site_attendance_records WHERE employee_id = ? AND date = ?`,
    [employeeId, data.worked_date]
  );
  const hoursWorked = data.hours_worked != null ? Number(data.hours_worked) : Number(att?.total_hours || (creditDays === 0.5 ? 4.5 : 8.5));

  const res = await queryRun(`
    INSERT INTO hrms_comp_off_requests (employee_id, worked_date, work_type, hours_worked, credit_days, reason, status)
    VALUES (?, ?, ?, ?, ?, ?, 'pending')
  `, [
    employeeId,
    data.worked_date,
    data.work_type || 'holiday',
    hoursWorked,
    creditDays,
    data.reason.trim()
  ]);

  const emp = await queryGet(`SELECT name, reporting_manager FROM site_employees WHERE employee_id = ?`, [employeeId]);
  if (emp?.reporting_manager) {
    await createNotification({
      recipientEmail: emp.reporting_manager,
      type: 'approval_needed',
      title: `Comp-Off Approval Needed: ${emp.name || employeeId}`,
      body: `${creditDays} day Comp-Off requested for working on ${data.worked_date}`,
      recordType: 'Comp-Off Request',
      recordId: String(res.lastInsertRowid),
      actorEmail: session.user.email
    });
  }

  await recordAuditLog(session.user, 'APPLY_COMP_OFF', `Requested ${creditDays}d Comp-Off for ${employeeId} on ${data.worked_date}`);
  return { success: true, id: res.lastInsertRowid };
}

export async function listCompOffRequests(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const filter = unwrap(params);
  const isHR = isHRAuthorized(session.user);

  let sql = `
    SELECT c.*, e.name as employee_name, e.department, e.designation, e.reporting_manager
    FROM hrms_comp_off_requests c
    JOIN site_employees e ON e.employee_id = c.employee_id
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [session.user.email, session.user.email]
    );
    sql += ` AND (c.employee_id = ? OR LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?)))`;
    args.push(emp?.employee_id ?? '', session.user.email);
  }
  if (filter.employee_id) {
    sql += ` AND c.employee_id = ?`;
    args.push(filter.employee_id);
  }
  if (filter.status && filter.status !== 'all') {
    sql += ` AND c.status = ?`;
    args.push(filter.status);
  }
  sql += ` ORDER BY CASE WHEN c.status = 'pending' THEN 0 ELSE 1 END, c.created_at DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function reviewCompOffRequest(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const { request_id, action, remarks } = unwrap(params);

  if (!request_id || !['approve', 'reject'].includes(action)) {
    throw new Error('request_id and valid action (approve/reject) are required');
  }

  return withWriteTransaction(async () => {
    const req = await queryGet(`SELECT * FROM hrms_comp_off_requests WHERE id = ?`, [request_id]);
    if (!req) throw new Error('Comp-Off request not found');
    await requireApproverAccess(req.employee_id, user, 'attendance_approve');
    if (req.status !== 'pending') throw new Error(`Comp-Off request has already been ${req.status}`);

    const validityRow = await queryGet(`SELECT value FROM hrms_policies_settings WHERE key = 'comp_off_validity_days'`);
    const validityDays = Number(validityRow?.value || 90);
    const expiresAt = action === 'approve' ? addDaysToDateStr(req.worked_date, validityDays) : null;
    const newStatus = action === 'approve' ? 'approved' : 'rejected';

    await queryRun(`
      UPDATE hrms_comp_off_requests SET
        status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_remarks = ?, expires_at = ?
      WHERE id = ?
    `, [newStatus, session.user.email, remarks || '', expiresAt, request_id]);

    if (action === 'approve') {
      const year = Number(req.worked_date.slice(0, 4)) || new Date().getFullYear();
      await queryRun(`
        INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance)
        VALUES (?, 'COMP_OFF', ?, 0, 0)
      `, [req.employee_id, year]);
      await queryRun(`
        UPDATE hrms_leave_balances
        SET total_allocated = total_allocated + ?, balance = balance + ?, updated_at = CURRENT_TIMESTAMP
        WHERE employee_id = ? AND leave_type_code = 'COMP_OFF' AND year = ?
      `, [req.credit_days, req.credit_days, req.employee_id, year]);
    }

    const emp = await queryGet(`SELECT email, user_email FROM site_employees WHERE employee_id = ?`, [req.employee_id]);
    if (emp?.email || emp?.user_email) {
      await createNotification({
        recipientEmail: emp.user_email || emp.email,
        type: action === 'approve' ? 'approved' : 'rejected',
        title: `Comp-Off ${action === 'approve' ? 'Approved' : 'Rejected'}`,
        body: `${req.credit_days}d Comp-Off for ${req.worked_date} ${action === 'approve' ? `(expires ${expiresAt})` : ''}`,
        recordType: 'Comp-Off Request',
        recordId: String(request_id),
        actorEmail: session.user.email
      });
    }

    await recordAuditLog(session.user, action === 'approve' ? 'APPROVE_COMP_OFF' : 'REJECT_COMP_OFF', `${newStatus} ${req.credit_days}d Comp-Off for ${req.employee_id}`);
    return { success: true, status: newStatus, expires_at: expiresAt };
  });
}

// ---------------------------------------------------------------------------
// 13. Automated Attendance & Birthday Reminders + Notification Logs
// ---------------------------------------------------------------------------
async function hasNotificationBeenSent(employeeId, reminderType, targetDate) {
  const row = await queryGet(
    `SELECT id FROM hrms_notification_logs WHERE employee_id = ? AND reminder_type = ? AND target_date = ?`,
    [employeeId, reminderType, targetDate]
  );
  return Boolean(row);
}

async function logReminderAttempt({ employeeId, recipientEmail, reminderType, targetDate, status, subject, details, errorMessage }) {
  await queryRun(`
    INSERT OR IGNORE INTO hrms_notification_logs
      (employee_id, recipient_email, reminder_type, target_date, channel, status, subject, details, error_message)
    VALUES (?, ?, ?, ?, 'email', ?, ?, ?, ?)
  `, [employeeId || 'SYSTEM', recipientEmail || '', reminderType, targetDate, status, subject || '', details || '', errorMessage || '']);
}

export async function executeHrmsReminders({ targetDate, types = ['punch_in', 'punch_out', 'birthday'], dryRun = false, triggerSource = 'cron' } = {}) {
  await initHrmsTables();
  const today = targetDate || getISTToday();
  const { hours: nowHr, minutes: nowMin } = getISTParts(new Date());
  const nowMinutesOfDay = nowHr * 60 + nowMin;

  const settingsRows = (await queryAll(`SELECT key, value FROM hrms_policies_settings`)) || [];
  const settings = {};
  settingsRows.forEach(r => { settings[r.key] = r.value; });

  const enablePunch = settings.enable_punch_reminders !== '0' && settings.enable_punch_reminders !== 'false';
  const enableBday = settings.enable_birthday_reminders !== '0' && settings.enable_birthday_reminders !== 'false';
  const inReminderBuffer = Number(settings.punch_in_reminder_minutes || 30);
  const outReminderBuffer = Number(settings.punch_out_reminder_minutes || 30);
  const notifyHrBday = settings.birthday_notify_hr !== '0' && settings.birthday_notify_hr !== 'false';

  const employees = (await queryAll(`
    SELECT e.*, s.name as shift_name, s.start_time as shift_start, s.end_time as shift_end, s.grace_minutes as shift_grace,
           (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project
    FROM site_employees e
    LEFT JOIN hrms_shifts s ON s.id = e.shift_id
    WHERE e.status IN ('active', 'on_notice')
  `)) || [];

  const holidays = (await queryAll(`SELECT date, location, title FROM hrms_holidays WHERE date = ?`, [today])) || [];
  const attToday = (await queryAll(`SELECT * FROM site_attendance_records WHERE date = ?`, [today])) || [];
  const attMap = new Map(attToday.map(a => [a.employee_id, a]));
  const approvedLeavesToday = (await queryAll(
    `SELECT employee_id, is_half_day FROM hrms_leave_requests WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`,
    [today, today]
  )) || [];
  const leaveSet = new Set(approvedLeavesToday.filter(l => !l.is_half_day).map(l => l.employee_id));

  const dayOfWeek = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
  const summary = { date: today, triggerSource, dryRun, sent: [], skipped: [], errors: [] };

  const parseHHMM = (str, fallback) => {
    const parts = String(str || fallback).split(':').map(Number);
    return (parts[0] || 9) * 60 + (parts[1] || 0);
  };

  for (const emp of employees) {
    const email = (emp.email || emp.user_email || '').trim();
    const project = emp.primary_project || 'General Project';
    const isHoliday = holidays.some(h => !h.location || h.location.toLowerCase() === 'all' || h.location.trim().toLowerCase() === project.toLowerCase());
    const isWeeklyOff = String(emp.weekly_off || 'Sunday').toLowerCase() === dayOfWeek;
    const onFullLeave = leaveSet.has(emp.employee_id);
    const att = attMap.get(emp.employee_id);

    const shiftStartMin = parseHHMM(emp.shift_start, '09:30');
    const shiftEndMin = parseHHMM(emp.shift_end, '18:30');
    const grace = Number(emp.shift_grace ?? settings.late_grace_minutes ?? 15);

    // 1. Missed Punch-In Check (only on working days after shiftStart + grace + buffer)
    if (enablePunch && types.includes('punch_in') && !isHoliday && !isWeeklyOff && !onFullLeave && !att?.punch_in_time) {
      const dueMin = shiftStartMin + grace + inReminderBuffer;
      const shouldSendNow = targetDate ? true : nowMinutesOfDay >= dueMin;
      if (shouldSendNow && email && !(await hasNotificationBeenSent(emp.employee_id, 'missed_punch_in', today))) {
        const subject = `Attendance Punch-In Reminder (${today})`;
        if (dryRun) {
          summary.sent.push({ employee_id: emp.employee_id, type: 'missed_punch_in', email, dryRun: true });
        } else {
          try {
            await sendPunchReminderEmail({
              toEmail: email,
              employeeName: emp.name,
              reminderType: 'missed_punch_in',
              date: today,
              shiftName: emp.shift_name || 'General Shift',
              shiftStart: emp.shift_start || '09:30',
              shiftEnd: emp.shift_end || '18:30',
              project
            });
            await createNotification({
              recipientEmail: email,
              type: 'approval_needed',
              title: 'Missed Punch-In Reminder',
              body: `Please punch in for ${today} (${project}).`,
              recordType: 'Attendance Reminder',
              recordId: today
            });
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'missed_punch_in',
              targetDate: today, status: 'sent', subject, details: `Triggered via ${triggerSource}`
            });
            summary.sent.push({ employee_id: emp.employee_id, type: 'missed_punch_in', email });
          } catch (err) {
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'missed_punch_in',
              targetDate: today, status: 'failed', subject, errorMessage: err.message
            });
            summary.errors.push({ employee_id: emp.employee_id, type: 'missed_punch_in', error: err.message });
          }
        }
      }
    }

    // 2. Missed Punch-Out Check (check yesterday's unclosed shift OR today after shift end + buffer)
    if (enablePunch && types.includes('punch_out')) {
      const yesterday = addDaysToDateStr(today, -1);
      const yestOpen = await queryGet(
        `SELECT id, date, project FROM site_attendance_records WHERE employee_id = ? AND date = ? AND punch_in_time IS NOT NULL AND punch_out_time IS NULL`,
        [emp.employee_id, yesterday]
      );
      const openToday = att?.punch_in_time && !att?.punch_out_time && nowMinutesOfDay >= (shiftEndMin + outReminderBuffer)
        ? att
        : null;
      const targetRec = yestOpen || openToday;
      if (targetRec && email && !(await hasNotificationBeenSent(emp.employee_id, 'missed_punch_out', targetRec.date))) {
        const subject = `Attendance Punch-Out Reminder (${targetRec.date})`;
        if (dryRun) {
          summary.sent.push({ employee_id: emp.employee_id, type: 'missed_punch_out', date: targetRec.date, email, dryRun: true });
        } else {
          try {
            await sendPunchReminderEmail({
              toEmail: email,
              employeeName: emp.name,
              reminderType: 'missed_punch_out',
              date: targetRec.date,
              shiftName: emp.shift_name || 'General Shift',
              shiftStart: emp.shift_start || '09:30',
              shiftEnd: emp.shift_end || '18:30',
              project: targetRec.project || project
            });
            await createNotification({
              recipientEmail: email,
              type: 'approval_needed',
              title: 'Missed Punch-Out Reminder',
              body: `You forgot to punch out on ${targetRec.date}. Submit regularisation if needed.`,
              recordType: 'Attendance Reminder',
              recordId: targetRec.date
            });
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'missed_punch_out',
              targetDate: targetRec.date, status: 'sent', subject, details: `Triggered via ${triggerSource}`
            });
            summary.sent.push({ employee_id: emp.employee_id, type: 'missed_punch_out', date: targetRec.date, email });
          } catch (err) {
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'missed_punch_out',
              targetDate: targetRec.date, status: 'failed', subject, errorMessage: err.message
            });
            summary.errors.push({ employee_id: emp.employee_id, type: 'missed_punch_out', error: err.message });
          }
        }
      }
    }
  }

  // 3. Employee Birthday Reminders
  if (enableBday && types.includes('birthday')) {
    const todayMmDd = today.slice(5, 10);
    const bdayEmps = employees.filter(e => e.date_of_birth && e.date_of_birth.slice(5, 10) === todayMmDd);
    for (const emp of bdayEmps) {
      const email = (emp.email || emp.user_email || '').trim();
      if (email && !(await hasNotificationBeenSent(emp.employee_id, 'birthday_greeting', today))) {
        if (dryRun) {
          summary.sent.push({ employee_id: emp.employee_id, type: 'birthday_greeting', email, dryRun: true });
        } else {
          try {
            await sendBirthdayReminderEmail({ toEmail: email, employeeName: emp.name, isHrDigest: false, date: today });
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'birthday_greeting',
              targetDate: today, status: 'sent', subject: `Happy Birthday ${emp.name}!`, details: `Triggered via ${triggerSource}`
            });
            summary.sent.push({ employee_id: emp.employee_id, type: 'birthday_greeting', email });
          } catch (err) {
            await logReminderAttempt({
              employeeId: emp.employee_id, recipientEmail: email, reminderType: 'birthday_greeting',
              targetDate: today, status: 'failed', errorMessage: err.message
            });
            summary.errors.push({ employee_id: emp.employee_id, type: 'birthday_greeting', error: err.message });
          }
        }
      }
    }

    if (notifyHrBday && bdayEmps.length > 0 && !(await hasNotificationBeenSent('HR_DIGEST', 'birthday_hr_digest', today))) {
      const hrUsers = (await queryAll(`SELECT email, roles FROM users WHERE active = 1`)) || [];
      const hrEmails = hrUsers
        .filter(u => {
          try {
            const rs = JSON.parse(u.roles || '[]');
            return rs.some(r => ['hr', 'hr_admin', 'admin', 'director'].includes(r));
          } catch { return false; }
        })
        .map(u => u.email);

      if (!dryRun && hrEmails.length > 0) {
        for (const hrEmail of hrEmails) {
          try {
            await sendBirthdayReminderEmail({ toEmail: hrEmail, isHrDigest: true, birthdayList: bdayEmps, date: today });
          } catch {}
        }
        await createNotification({
          recipientRole: 'hr',
          type: 'comment',
          title: `Birthday Reminder: ${bdayEmps.map(b => b.name).join(', ')}`,
          body: `Celebrating birthday today (${today}).`,
          recordType: 'HRMS Birthday',
          recordId: today
        });
        await logReminderAttempt({
          employeeId: 'HR_DIGEST', recipientEmail: hrEmails.join(', '), reminderType: 'birthday_hr_digest',
          targetDate: today, status: 'sent', subject: `Birthday Digest (${today})`, details: bdayEmps.map(b => b.name).join(', ')
        });
        summary.sent.push({ employee_id: 'HR_DIGEST', type: 'birthday_hr_digest', recipients: hrEmails.length });
      }
    }
  }

  return summary;
}

export async function runHrmsAutomatedReminders(params, session) {
  requireHRAuthorized(session);
  const data = unwrap(params);
  const res = await executeHrmsReminders({
    targetDate: data.date || undefined,
    types: Array.isArray(data.types) && data.types.length ? data.types : ['punch_in', 'punch_out', 'birthday'],
    dryRun: Boolean(data.dryRun),
    triggerSource: `manual:${session.user.email}`
  });
  await recordAuditLog(session.user, 'RUN_HRMS_REMINDERS', `Ran HRMS reminders (${res.date}): ${res.sent.length} sent, ${res.errors.length} errors`);
  return res;
}

export async function getHrmsNotificationLogs(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { limit = 50, reminder_type } = unwrap(params);
  let sql = `
    SELECT l.*, e.name as employee_name
    FROM hrms_notification_logs l
    LEFT JOIN site_employees e ON e.employee_id = l.employee_id
    WHERE 1=1
  `;
  const args = [];
  if (reminder_type && reminder_type !== 'all') {
    sql += ` AND l.reminder_type = ?`;
    args.push(reminder_type);
  }
  sql += ` ORDER BY l.created_at DESC LIMIT ?`;
  args.push(Number(limit));
  return (await queryAll(sql, args)) || [];
}

// ---------------------------------------------------------------------------
// 14. Salary Management & Monthly Payslip Generation Engine
// ---------------------------------------------------------------------------
export async function listSalaryStructures(params, session) {
  requirePayrollAuthorized(session);
  requireHrmsTabNotDenied(session.user, 'salary_payslips');
  await initHrmsTables();
  const { employee_id } = unwrap(params);

  if (employee_id) {
    return (await queryAll(
      `SELECT s.*, e.name as employee_name, e.department, e.designation
       FROM hrms_salary_structures s
       JOIN site_employees e ON e.employee_id = s.employee_id
       WHERE s.employee_id = ?
       ORDER BY s.is_current DESC, s.effective_from DESC, s.id DESC`,
      [employee_id]
    )) || [];
  }

  return (await queryAll(`
    SELECT e.employee_id, e.name as employee_name, e.department, e.designation, e.status, e.joining_date,
           s.id as structure_id, s.effective_from, s.basic_salary, s.hra, s.conveyance,
           s.special_allowance, s.medical_allowance, s.other_allowances,
           s.pf_employee, s.esic_employee, s.professional_tax, s.tds_deduction, s.other_deductions,
           s.pf_employer, s.esic_employer, s.gratuity_monthly, s.custom_deduction_label,
           s.gross_salary, s.total_deductions, s.net_salary, s.ctc_monthly, s.ctc_annual, s.revision_reason
    FROM site_employees e
    LEFT JOIN hrms_salary_structures s ON s.employee_id = e.employee_id AND s.is_current = 1
    ORDER BY e.name ASC
  `)) || [];
}

export async function saveSalaryStructure(params, session) {
  const user = requirePayrollAuthorized(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.employee_id) throw new Error('employee_id is required');

  const emp = await queryGet(`SELECT employee_id, name FROM site_employees WHERE employee_id = ?`, [d.employee_id]);
  if (!emp) throw new Error('Employee not found');

  const basic = Number(d.basic_salary || 0);
  const hra = Number(d.hra || 0);
  const conveyance = Number(d.conveyance || 0);
  const special = Number(d.special_allowance || 0);
  const medical = Number(d.medical_allowance || 0);
  const otherAllow = Number(d.other_allowances || 0);

  const pf = Number(d.pf_employee || 0);
  const esic = Number(d.esic_employee || 0);
  const pt = Number(d.professional_tax || 0);
  const tds = Number(d.tds_deduction || 0);
  const otherDed = Number(d.other_deductions || 0);
  const pfEmployer = Number(d.pf_employer || 0);
  const esicEmployer = Number(d.esic_employer || 0);
  const gratuityMonthly = Number(d.gratuity_monthly || 0);
  const customDedLabel = d.custom_deduction_label ? String(d.custom_deduction_label).trim() : '';

  if ([basic, hra, conveyance, special, medical, otherAllow, pf, esic, pt, tds, otherDed, pfEmployer, esicEmployer, gratuityMonthly].some(n => !Number.isFinite(n) || n < 0)) {
    throw new Error('Salary components must be non-negative numbers');
  }

  const gross = Math.round((basic + hra + conveyance + special + medical + otherAllow) * 100) / 100;
  const totalDed = Math.round((pf + esic + pt + tds + otherDed) * 100) / 100;
  const net = Math.max(0, Math.round((gross - totalDed) * 100) / 100);
  const ctcMonthly = Number(d.ctc_monthly || 0) > 0
    ? Math.round(Number(d.ctc_monthly) * 100) / 100
    : Math.round((gross + pfEmployer + esicEmployer + gratuityMonthly) * 100) / 100;
  const ctcAnnual = Number(d.ctc_annual || 0) > 0
    ? Math.round(Number(d.ctc_annual) * 100) / 100
    : Math.round(ctcMonthly * 12 * 100) / 100;
  const effFrom = d.effective_from || getISTToday();

  return withWriteTransaction(async () => {
    await queryRun(
      `UPDATE hrms_salary_structures SET is_current = 0, effective_to = COALESCE(effective_to, ?) WHERE employee_id = ? AND is_current = 1`,
      [effFrom, d.employee_id]
    );

    const ins = await queryRun(`
      INSERT INTO hrms_salary_structures (
        employee_id, effective_from, is_current,
        basic_salary, hra, conveyance, special_allowance, medical_allowance, other_allowances,
        pf_employee, esic_employee, professional_tax, tds_deduction, other_deductions,
        pf_employer, esic_employer, gratuity_monthly, custom_deduction_label,
        gross_salary, total_deductions, net_salary, ctc_monthly, ctc_annual, revision_reason, created_by
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      d.employee_id, effFrom,
      basic, hra, conveyance, special, medical, otherAllow,
      pf, esic, pt, tds, otherDed,
      pfEmployer, esicEmployer, gratuityMonthly, customDedLabel,
      gross, totalDed, net, ctcMonthly, ctcAnnual, d.revision_reason || 'Salary Structure Configured', user.email
    ]);

    await recordAuditLog(user, 'SAVE_SALARY_STRUCTURE', `Configured salary for ${d.employee_id}: CTC ₹${ctcMonthly}/mo, Gross ₹${gross}, Net ₹${net}`);
    return {
      success: true,
      id: ins.lastInsertRowid,
      gross_salary: gross,
      total_deductions: totalDed,
      net_salary: net,
      ctc_monthly: ctcMonthly,
      ctc_annual: ctcAnnual
    };
  });
}

export function getFiscalYearForMonth(month, year) {
  const m = Number(month);
  const y = Number(year);
  const startYr = m >= 4 ? y : y - 1;
  const endShort = String((startYr + 1) % 100).padStart(2, '0');
  return `${startYr}-${endShort}`;
}

/**
 * Computes annual & monthly Indian Income Tax (TDS) breakdown under Old or New Regime (FY 2025-26 / 2026-27 rules).
 */
export function calculateIndianTaxBreakdown({
  annualGross = 0,
  annualHra = 0,
  annualBasic = 0,
  regime = 'new',
  sec80c = 0,
  sec80d = 0,
  sec80ccdNps = 0,
  hraAnnualRent = 0,
  homeLoanInterest = 0,
  otherExemptions = 0,
  prevEmployerIncome = 0,
  prevEmployerTds = 0
} = {}) {
  const totalIncome = Math.max(0, Number(annualGross || 0) + Number(prevEmployerIncome || 0));
  const useOld = String(regime || 'new').toLowerCase() === 'old';
  const stdDed = useOld ? 50000 : 75000;

  let chapter6a = 0;
  let hraExempt = 0;
  if (useOld) {
    const rentExcess = Math.max(0, Number(hraAnnualRent || 0) - Number(annualBasic || 0) * 0.1);
    hraExempt = hraAnnualRent > 0 ? Math.min(Number(annualHra || 0), rentExcess, Number(annualBasic || 0) * 0.4) : 0;
    const c80 = Math.min(150000, Math.max(0, Number(sec80c || 0)));
    const d80 = Math.min(100000, Math.max(0, Number(sec80d || 0)));
    const nps = Math.min(50000, Math.max(0, Number(sec80ccdNps || 0)));
    const hLoan = Math.min(200000, Math.max(0, Number(homeLoanInterest || 0)));
    const otherEx = Math.max(0, Number(otherExemptions || 0));
    chapter6a = hraExempt + c80 + d80 + nps + hLoan + otherEx;
  }

  const taxableIncome = Math.max(0, Math.round(totalIncome - stdDed - chapter6a));
  let slabTax = 0;

  if (useOld) {
    if (taxableIncome > 1000000) {
      slabTax += (taxableIncome - 1000000) * 0.30;
      slabTax += 500000 * 0.20;
      slabTax += 250000 * 0.05;
    } else if (taxableIncome > 500000) {
      slabTax += (taxableIncome - 500000) * 0.20;
      slabTax += 250000 * 0.05;
    } else if (taxableIncome > 250000) {
      slabTax += (taxableIncome - 250000) * 0.05;
    }
    if (taxableIncome <= 500000) slabTax = 0; // Sec 87A rebate
  } else {
    // New Regime slabs (FY 2025-26 onwards: 0-4L: 0%, 4-8L: 5%, 8-12L: 10%, 12-16L: 15%, 16-20L: 20%, 20-24L: 25%, >24L: 30%)
    const slabs = [
      [400000, 0],
      [400000, 0.05],
      [400000, 0.10],
      [400000, 0.15],
      [400000, 0.20],
      [400000, 0.25],
      [Infinity, 0.30]
    ];
    let rem = taxableIncome;
    for (const [limit, rate] of slabs) {
      if (rem <= 0) break;
      const slice = Math.min(rem, limit);
      slabTax += slice * rate;
      rem -= slice;
    }
    if (taxableIncome <= 1200000) slabTax = 0; // Sec 87A New Regime rebate up to 12L taxable
  }

  const cess = Math.round(slabTax * 0.04);
  const totalTax = Math.round(slabTax + cess);
  const netTaxPayable = Math.max(0, totalTax - Number(prevEmployerTds || 0));
  const monthlyTds = Math.round(netTaxPayable / 12);

  return {
    regime: useOld ? 'old' : 'new',
    totalIncome,
    standardDeduction: stdDed,
    hraExempt: Math.round(hraExempt),
    chapter6aDeductions: Math.round(chapter6a),
    taxableIncome,
    slabTax: Math.round(slabTax),
    cess,
    annualTax: totalTax,
    netTaxPayable,
    monthlyTds
  };
}

export async function listPayrollAdjustments(params, session) {
  requirePayrollAuthorized(session);
  await initHrmsTables();
  const f = unwrap(params);
  let sql = `
    SELECT a.*, e.name as employee_name, e.department, e.designation
    FROM hrms_payroll_adjustments a
    JOIN site_employees e ON e.employee_id = a.employee_id
    WHERE 1=1
  `;
  const args = [];
  if (f.month) { sql += ` AND a.month = ?`; args.push(Number(f.month)); }
  if (f.year) { sql += ` AND a.year = ?`; args.push(Number(f.year)); }
  if (f.employee_id) { sql += ` AND a.employee_id = ?`; args.push(f.employee_id); }
  sql += ` ORDER BY a.created_at DESC, a.id DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function savePayrollAdjustment(params, session) {
  const user = requireAuth(session);
  if (!isPayrollAuthorized(user) && !hasUserPermission(user, 'payroll_manage')) {
    throw new Error('AUTH: Payroll access required');
  }
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.employee_id || !d.month || !d.year) throw new Error('employee_id, month, and year are required');
  const adjType = String(d.adjustment_type || '').toLowerCase();
  if (!['addition', 'recovery'].includes(adjType)) throw new Error('adjustment_type must be addition or recovery');
  const amount = Math.round(Number(d.amount || 0) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Adjustment amount must be greater than 0');
  const category = String(d.category || (adjType === 'addition' ? 'Bonus / Allowance' : 'Recovery')).trim();

  const res = await queryRun(`
    INSERT INTO hrms_payroll_adjustments (employee_id, month, year, adjustment_type, category, amount, remarks, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [d.employee_id, Number(d.month), Number(d.year), adjType, category, amount, String(d.remarks || '').trim(), user.email]);

  await recordAuditLog(user, 'SAVE_PAYROLL_ADJUSTMENT', `${adjType} ₹${amount} (${category}) for ${d.employee_id} (${d.month}/${d.year})`);
  return { success: true, id: res?.lastInsertRowid };
}

export async function deletePayrollAdjustment(params, session) {
  const user = requireAuth(session);
  if (!isPayrollAuthorized(user) && !hasUserPermission(user, 'payroll_manage')) {
    throw new Error('AUTH: Payroll access required');
  }
  await initHrmsTables();
  const { id } = unwrap(params);
  if (!id) throw new Error('Adjustment id is required');
  await queryRun(`DELETE FROM hrms_payroll_adjustments WHERE id = ?`, [Number(id)]);
  await recordAuditLog(user, 'DELETE_PAYROLL_ADJUSTMENT', `Deleted payroll adjustment #${id}`);
  return { success: true };
}

export async function generateMonthlyPayslips(params, session) {
  const user = requirePayrollAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);
  const now = new Date();
  const month = Number(data.month || (now.getMonth() + 1));
  const year = Number(data.year || now.getFullYear());
  const cutoffType = data.cutoff_type || 'calendar';
  const fy = getFiscalYearForMonth(month, year);

  const payroll = await calculatePayroll({ month, year, cutoff_type: cutoffType, department: data.department, project: data.project }, session);
  if (!payroll.isLocked && !data.allow_unlocked) {
    throw new Error(`Payroll for ${month}/${year} is not locked yet. Please finalize and lock the Monthly Payroll Attendance Register before generating payslips.`);
  }
  const structures = (await queryAll(`SELECT * FROM hrms_salary_structures WHERE is_current = 1`)) || [];
  const structMap = new Map(structures.map(s => [s.employee_id, s]));

  // Optional automated Tax-Regime TDS, Approved Expense Reimbursements, and Loan EMI integration
  const taxMap = new Map();
  if (data.apply_auto_tds) {
    const decls = (await queryAll(`SELECT * FROM hrms_tax_declarations WHERE fiscal_year = ? AND status IN ('submitted', 'verified')`, [fy])) || [];
    decls.forEach(d => taxMap.set(d.employee_id, d));
  }

  const expenseMap = new Map();
  if (data.include_expenses) {
    const exps = (await queryAll(`SELECT employee_id, COALESCE(SUM(amount), 0) as total_amt FROM hrms_expense_claims WHERE status = 'approved' AND reimbursed_payslip_id IS NULL AND COALESCE(payout_channel, 'direct_bank') = 'payroll' GROUP BY employee_id`)) || [];
    exps.forEach(e => expenseMap.set(e.employee_id, Number(e.total_amt || 0)));
  }

  const loanMap = new Map();
  if (data.include_loans) {
    const loans = (await queryAll(`SELECT employee_id, emi_amount, remaining_amount, start_month, start_year FROM hrms_loans_advances WHERE status = 'active' AND remaining_amount > 0`)) || [];
    loans.forEach(l => {
      const started = year > Number(l.start_year) || (year === Number(l.start_year) && month >= Number(l.start_month));
      if (!started) return;
      const emi = Math.min(Number(l.emi_amount || 0), Number(l.remaining_amount || 0));
      loanMap.set(l.employee_id, (loanMap.get(l.employee_id) || 0) + emi);
    });
  }

  const adjMap = new Map();
  const adjRows = (await queryAll(
    `SELECT employee_id, adjustment_type, category, amount FROM hrms_payroll_adjustments WHERE month = ? AND year = ?`,
    [month, year]
  ).catch(() => [])) || [];
  adjRows.forEach(a => {
    const cur = adjMap.get(a.employee_id) || { additions: 0, recoveries: 0, notes: [] };
    const amt = Number(a.amount || 0);
    if (a.adjustment_type === 'addition') {
      cur.additions += amt;
      cur.notes.push(`+₹${amt} (${a.category})`);
    } else if (a.adjustment_type === 'recovery') {
      cur.recoveries += amt;
      cur.notes.push(`-₹${amt} (${a.category})`);
    }
    adjMap.set(a.employee_id, cur);
  });

  const generated = [];
  const skipped = [];

  for (const row of payroll.summary) {
    if (Array.isArray(data.employee_ids) && data.employee_ids.length && !data.employee_ids.includes(row.employee_id)) {
      continue;
    }
    const struct = structMap.get(row.employee_id);
    if (!struct) {
      skipped.push({ employee_id: row.employee_id, name: row.name, reason: 'No active salary structure configured' });
      continue;
    }

    const existingSlip = await queryGet(
      `SELECT id, status FROM hrms_payslips WHERE employee_id = ? AND month = ? AND year = ?`,
      [row.employee_id, month, year]
    );
    if (existingSlip?.status === 'published') {
      skipped.push({ employee_id: row.employee_id, name: row.name, reason: 'Payslip already published' });
      continue;
    }

    const calDays = Number(row.calendar_days || payroll.calendarDays || 30);
    const payDays = Number(row.payable_days || 0);
    const ratio = calDays > 0 ? Math.min(1, Math.max(0, payDays / calDays)) : 0;

    const round2 = v => Math.round(v * 100) / 100;
    const basicEarned = round2(Number(struct.basic_salary || 0) * ratio);
    const hraEarned = round2(Number(struct.hra || 0) * ratio);
    const convEarned = round2(Number(struct.conveyance || 0) * ratio);
    const specEarned = round2(Number(struct.special_allowance || 0) * ratio);
    const medEarned = round2(Number(struct.medical_allowance || 0) * ratio);
    const otherAllowEarned = round2(Number(struct.other_allowances || 0) * ratio);
    const empAdj = adjMap.get(row.employee_id) || { additions: 0, recoveries: 0, notes: [] };
    const bonusOT = round2(Number(data.bonus_by_emp?.[row.employee_id] || 0) + empAdj.additions);
    const reimbursements = data.include_expenses ? round2(expenseMap.get(row.employee_id) || 0) : 0;

    const grossEarned = round2(basicEarned + hraEarned + convEarned + specEarned + medEarned + otherAllowEarned + bonusOT + reimbursements);
    const pfDed = round2(Number(struct.pf_employee || 0) * ratio);
    const esicDed = round2(Number(struct.esic_employee || 0) * ratio);
    const ptDed = payDays > 0 ? round2(Number(struct.professional_tax || 0)) : 0;

    let tdsDed = payDays > 0 ? round2(Number(struct.tds_deduction || 0)) : 0;
    if (data.apply_auto_tds && payDays > 0) {
      const decl = taxMap.get(row.employee_id);
      const taxRes = calculateIndianTaxBreakdown({
        annualGross: Number(struct.gross_salary || (Number(struct.basic_salary || 0) + Number(struct.hra || 0) + Number(struct.conveyance || 0) + Number(struct.special_allowance || 0) + Number(struct.medical_allowance || 0) + Number(struct.other_allowances || 0))) * 12,
        annualHra: Number(struct.hra || 0) * 12,
        annualBasic: Number(struct.basic_salary || 0) * 12,
        regime: decl?.regime || 'new',
        sec80c: decl?.sec_80c || 0,
        sec80d: decl?.sec_80d || 0,
        sec80ccdNps: decl?.sec_80ccd_nps || 0,
        hraAnnualRent: decl?.hra_annual_rent || 0,
        homeLoanInterest: decl?.home_loan_interest || 0,
        otherExemptions: decl?.other_exemptions || 0,
        prevEmployerIncome: decl?.prev_employer_income || 0,
        prevEmployerTds: decl?.prev_employer_tds || 0
      });
      if (decl || taxRes.monthlyTds > 0) {
        tdsDed = taxRes.monthlyTds;
      }
    }

    const loanEmiDed = (data.include_loans && payDays > 0) ? round2(loanMap.get(row.employee_id) || 0) : 0;
    const otherDed = round2(Number(struct.other_deductions || 0) + empAdj.recoveries);
    const totalDed = round2(pfDed + esicDed + ptDed + tdsDed + otherDed + loanEmiDed);
    const netSalary = Math.max(0, Math.round(grossEarned - totalDed));
    const lopDays = round2(Number(row.unpaid_leave_days || 0) + Number(row.absent_days || 0));
    const adjRemarks = empAdj.notes.length > 0 ? `Adjustments: ${empAdj.notes.join(', ')}` : null;

    await queryRun(`
      INSERT INTO hrms_payslips (
        employee_id, month, year, salary_structure_id, pay_period_start, pay_period_end,
        calendar_days, eligible_days, payable_days, present_days, half_days, paid_leave_days,
        lop_days, weekly_off_days, paid_holiday_days, overtime_hours,
        basic_earned, hra_earned, conveyance_earned, special_allowance_earned, medical_earned, other_allowances_earned, bonus_or_overtime, reimbursements,
        gross_earnings, pf_deduction, esic_deduction, pt_deduction, tds_deduction, other_deductions, loan_emi_deduction, total_deductions, net_salary,
        remarks, status, generated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)
      ON CONFLICT(employee_id, month, year) DO UPDATE SET
        salary_structure_id = excluded.salary_structure_id,
        pay_period_start = excluded.pay_period_start,
        pay_period_end = excluded.pay_period_end,
        calendar_days = excluded.calendar_days,
        eligible_days = excluded.eligible_days,
        payable_days = excluded.payable_days,
        present_days = excluded.present_days,
        half_days = excluded.half_days,
        paid_leave_days = excluded.paid_leave_days,
        lop_days = excluded.lop_days,
        weekly_off_days = excluded.weekly_off_days,
        paid_holiday_days = excluded.paid_holiday_days,
        overtime_hours = excluded.overtime_hours,
        basic_earned = excluded.basic_earned,
        hra_earned = excluded.hra_earned,
        conveyance_earned = excluded.conveyance_earned,
        special_allowance_earned = excluded.special_allowance_earned,
        medical_earned = excluded.medical_earned,
        other_allowances_earned = excluded.other_allowances_earned,
        bonus_or_overtime = excluded.bonus_or_overtime,
        reimbursements = excluded.reimbursements,
        gross_earnings = excluded.gross_earnings,
        pf_deduction = excluded.pf_deduction,
        esic_deduction = excluded.esic_deduction,
        pt_deduction = excluded.pt_deduction,
        tds_deduction = excluded.tds_deduction,
        other_deductions = excluded.other_deductions,
        loan_emi_deduction = excluded.loan_emi_deduction,
        total_deductions = excluded.total_deductions,
        net_salary = excluded.net_salary,
        remarks = COALESCE(excluded.remarks, hrms_payslips.remarks),
        generated_by = excluded.generated_by,
        updated_at = CURRENT_TIMESTAMP
    `, [
      row.employee_id, month, year, struct.id, payroll.startDate, payroll.endDate,
      calDays, row.eligible_days, payDays, row.present_days, row.half_days, row.paid_leave_days,
      lopDays, row.weekly_off_days, row.paid_holiday_days, row.overtime_hours,
      basicEarned, hraEarned, convEarned, specEarned, medEarned, otherAllowEarned, bonusOT, reimbursements,
      grossEarned, pfDed, esicDed, ptDed, tdsDed, otherDed, loanEmiDed, totalDed, netSalary,
      adjRemarks, user.email
    ]);

    generated.push({ employee_id: row.employee_id, name: row.name, net_salary: netSalary });
  }

  await recordAuditLog(user, 'GENERATE_PAYSLIPS', `Generated ${generated.length} draft payslips for ${month}/${year}`);
  return { success: true, month, year, generated, skipped };
}

export async function listPayslips(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'salary_payslips');
  await initHrmsTables();
  const filter = unwrap(params);
  const canViewAll = isPayrollAuthorized(user);

  let sql = `
    SELECT p.*, e.name as employee_name, e.department, e.designation, e.joining_date,
           e.bank_name, e.bank_account_no, e.bank_ifsc, e.pan_no, e.uan_no, e.email as employee_email
    FROM hrms_payslips p
    JOIN site_employees e ON e.employee_id = p.employee_id
    WHERE 1=1
  `;
  const args = [];

  if (!canViewAll || filter.selfOnly) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [user.email, user.email]
    );
    if (!emp) return [];
    sql += ` AND p.employee_id = ? AND p.status = 'published'`;
    args.push(emp.employee_id);
  } else {
    if (filter.employee_id) {
      sql += ` AND p.employee_id = ?`;
      args.push(filter.employee_id);
    }
    if (filter.month) {
      sql += ` AND p.month = ?`;
      args.push(Number(filter.month));
    }
    if (filter.year) {
      sql += ` AND p.year = ?`;
      args.push(Number(filter.year));
    }
    if (filter.status && filter.status !== 'all') {
      sql += ` AND p.status = ?`;
      args.push(filter.status);
    }
  }

  sql += ` ORDER BY p.year DESC, p.month DESC, e.name ASC`;
  return (await queryAll(sql, args)) || [];
}

async function settlePayslipFinancialsOnPublish(pid, slip) {
  if (!slip) return;
  if (Number(slip.reimbursements || 0) > 0) {
    await queryRun(
      `UPDATE hrms_expense_claims SET status = 'reimbursed', reimbursed_payslip_id = ?, paid_at = CURRENT_TIMESTAMP, paid_by = 'payroll'
       WHERE employee_id = ? AND status = 'approved' AND reimbursed_payslip_id IS NULL AND COALESCE(payout_channel, 'direct_bank') = 'payroll'`,
      [pid, slip.employee_id]
    );
  }
  if (Number(slip.loan_emi_deduction || 0) > 0) {
    const loans = (await queryAll(
      `SELECT id, emi_amount, remaining_amount, start_month, start_year FROM hrms_loans_advances
       WHERE employee_id = ? AND status = 'active' AND remaining_amount > 0 ORDER BY id ASC`,
      [slip.employee_id]
    )) || [];
    for (const loan of loans) {
      const started = Number(slip.year) > Number(loan.start_year) || (Number(slip.year) === Number(loan.start_year) && Number(slip.month) >= Number(loan.start_month));
      if (!started) continue;
      const take = Math.min(Number(loan.emi_amount || 0), Number(loan.remaining_amount || 0));
      if (take <= 0) continue;
      const ins = await queryRun(
        `INSERT OR IGNORE INTO hrms_loan_repayments (loan_id, employee_id, month, year, payslip_id, amount) VALUES (?, ?, ?, ?, ?, ?)`,
        [loan.id, slip.employee_id, Number(slip.month), Number(slip.year), pid, take]
      );
      if ((ins?.rowsAffected ?? ins?.changes ?? 0) > 0) {
        const nextRem = Math.max(0, Math.round((Number(loan.remaining_amount) - take) * 100) / 100);
        await queryRun(
          `UPDATE hrms_loans_advances SET paid_amount = paid_amount + ?, remaining_amount = ?, paid_installments = paid_installments + 1,
             status = CASE WHEN ? <= 0 THEN 'completed' ELSE 'active' END
           WHERE id = ?`,
          [take, nextRem, nextRem, loan.id]
        );
      }
    }
  }
}

export async function updatePayslip(params, session) {
  const user = requirePayrollAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);
  const { payslip_id, payslip_ids, action } = data;

  if (action === 'publish_all' || (Array.isArray(payslip_ids) && payslip_ids.length)) {
    const ids = Array.isArray(payslip_ids) && payslip_ids.length
      ? payslip_ids
      : ((await queryAll(`SELECT id FROM hrms_payslips WHERE month = ? AND year = ? AND status = 'draft'`, [Number(data.month), Number(data.year)])) || []).map(r => r.id);

    let publishedCount = 0;
    const notifyQueue = [];
    await withWriteTransaction(async () => {
      for (const pid of ids) {
        const pubUpd = await queryRun(
          `UPDATE hrms_payslips SET status = 'published', published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'`,
          [pid]
        );
        if ((pubUpd?.rowsAffected ?? pubUpd?.changes ?? 0) === 0) continue;
        publishedCount++;
        const slip = await queryGet(
          `SELECT p.employee_id, p.month, p.year, p.net_salary, p.reimbursements, p.loan_emi_deduction, e.email, e.user_email FROM hrms_payslips p JOIN site_employees e ON e.employee_id = p.employee_id WHERE p.id = ?`,
          [pid]
        );
        await settlePayslipFinancialsOnPublish(pid, slip);
        if (slip?.email || slip?.user_email) {
          notifyQueue.push({ pid, slip });
        }
      }
    });
    for (const { pid, slip } of notifyQueue) {
      await createNotification({
        recipientEmail: slip.user_email || slip.email,
        type: 'remitted',
        title: `Payslip Published (${slip.month}/${slip.year})`,
        body: `Your payslip for ${slip.month}/${slip.year} (Net: ₹${Number(slip.net_salary || 0).toLocaleString('en-IN')}) is available to download.`,
        recordType: 'Payslip',
        recordId: String(pid),
        actorEmail: user.email
      });
    }
    await recordAuditLog(user, 'PUBLISH_PAYSLIPS', `Published ${publishedCount} payslip(s)`);
    return { success: true, published: publishedCount };
  }

  if (!payslip_id) throw new Error('payslip_id is required');
  const existing = await queryGet(`SELECT * FROM hrms_payslips WHERE id = ?`, [payslip_id]);
  if (!existing) throw new Error('Payslip not found');

  if (action === 'publish') {
    await queryRun(`UPDATE hrms_payslips SET status = 'published', published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [payslip_id]);
    await settlePayslipFinancialsOnPublish(payslip_id, existing);
    const emp = await queryGet(`SELECT email, user_email FROM site_employees WHERE employee_id = ?`, [existing.employee_id]);
    if (emp?.email || emp?.user_email) {
      await createNotification({
        recipientEmail: emp.user_email || emp.email,
        type: 'remitted',
        title: `Payslip Published (${existing.month}/${existing.year})`,
        body: `Your payslip for ${existing.month}/${existing.year} is ready for download.`,
        recordType: 'Payslip',
        recordId: String(payslip_id),
        actorEmail: user.email
      });
    }
    return { success: true, status: 'published' };
  }

  if (action === 'reopen') {
    await queryRun(`UPDATE hrms_payslips SET status = 'draft', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [payslip_id]);
    return { success: true, status: 'draft' };
  }

  // Update bonus/overtime or deductions on draft payslip
  if (existing.status === 'published') {
    throw new Error('Reopen published payslip to draft before editing amounts');
  }
  const bonus = data.bonus_or_overtime != null ? Number(data.bonus_or_overtime) : Number(existing.bonus_or_overtime || 0);
  const otherDed = data.other_deductions != null ? Number(data.other_deductions) : Number(existing.other_deductions || 0);
  if (!Number.isFinite(bonus) || bonus < 0 || !Number.isFinite(otherDed) || otherDed < 0) {
    throw new Error('Bonus/overtime and deductions must be non-negative finite numbers');
  }
  const baseEarnings = Number(existing.basic_earned || 0) + Number(existing.hra_earned || 0) + Number(existing.conveyance_earned || 0)
    + Number(existing.special_allowance_earned || 0) + Number(existing.medical_earned || 0) + Number(existing.other_allowances_earned || 0)
    + Number(existing.reimbursements || 0);
  const gross = Math.round((baseEarnings + bonus) * 100) / 100;
  const totalDed = Math.round((Number(existing.pf_deduction || 0) + Number(existing.esic_deduction || 0) + Number(existing.pt_deduction || 0) + Number(existing.tds_deduction || 0) + Number(existing.loan_emi_deduction || 0) + otherDed) * 100) / 100;
  const net = Math.max(0, Math.round(gross - totalDed));

  await queryRun(`
    UPDATE hrms_payslips SET
      bonus_or_overtime = ?, other_deductions = ?, gross_earnings = ?, total_deductions = ?, net_salary = ?,
      remarks = COALESCE(?, remarks), updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `, [bonus, otherDed, gross, totalDed, net, data.remarks ?? null, payslip_id]);

  return { success: true, gross_earnings: gross, total_deductions: totalDed, net_salary: net };
}

// ---------------------------------------------------------------------------
// 15. Employee Self-Service Personal Dashboard
// ---------------------------------------------------------------------------
export async function getEmployeeSelfDashboard(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();

  const today = getISTToday();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentMonth = Number(today.slice(5, 7)) || (new Date().getMonth() + 1);
  const monthPrefix = today.slice(0, 7);

  const [emp, upcomingHolidays, bdaySource] = await Promise.all([
    queryGet(
      `SELECT e.*, s.name as shift_name, s.start_time as shift_start, s.end_time as shift_end,
              s.grace_minutes as shift_grace, s.full_day_hours as shift_full_day_hours,
              (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project
       FROM site_employees e
       LEFT JOIN hrms_shifts s ON s.id = e.shift_id
       WHERE LOWER(e.email) = LOWER(?) OR LOWER(e.user_email) = LOWER(?)
       LIMIT 1`,
      [user.email, user.email]
    ),
    queryAll(
      `SELECT id, title, date, type, location, description FROM hrms_holidays WHERE date >= ? ORDER BY date ASC LIMIT 5`,
      [today]
    ).then(r => r || []),
    queryAll(
      `SELECT employee_id, name, department, designation, date_of_birth
       FROM site_employees
       WHERE status IN ('active', 'on_leave', 'on_notice') AND date_of_birth IS NOT NULL AND date_of_birth <> ''`
    ).then(r => r || [])
  ]);
  const upcomingBirthdays = [];
  const todayMmDd = today.slice(5, 10);
  const [ty, tm, td] = today.split('-').map(Number);
  const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
  bdaySource.forEach(b => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(b.date_of_birth)) return;
    const mmdd = b.date_of_birth.slice(5, 10);
    const [bm, bd] = mmdd.split('-').map(Number);
    let nextBday = new Date(Date.UTC(ty, bm - 1, bd));
    if (nextBday < todayUtc) nextBday = new Date(Date.UTC(ty + 1, bm - 1, bd));
    const daysAway = Math.round((nextBday.getTime() - todayUtc.getTime()) / 86400000);
    if (daysAway >= 0 && daysAway <= 30) {
      upcomingBirthdays.push({
        employee_id: b.employee_id,
        name: b.name,
        department: b.department || 'Operations',
        designation: b.designation || 'Staff',
        birthday_mmdd: mmdd,
        is_today: mmdd === todayMmDd,
        days_away: daysAway
      });
    }
  });
  upcomingBirthdays.sort((a, b) => a.days_away - b.days_away || a.name.localeCompare(b.name));

  if (!emp) {
    return {
      today,
      employee: null,
      monthStats: { month: currentMonth, year: currentYear, presentDays: 0, halfDays: 0, onLeaveDays: 0, totalHours: 0 },
      upcomingHolidays,
      upcomingBirthdays,
      onboarding: null,
      latestPayslip: null,
      leaveBalances: [],
      compOffAvailable: 0
    };
  }

  // Fetch remaining self-dashboard metrics concurrently while preserving exact queryGet/queryAll call order
  await ensureOnboardingChecklistForEmployee(emp.employee_id);
  const [monthAtt, latestPayslip, obTasks, leaveBalances] = await Promise.all([
    queryAll(
      `SELECT date, status, total_hours, punch_in_time FROM site_attendance_records
       WHERE employee_id = ? AND substr(date, 1, 7) = ?`,
      [emp.employee_id, monthPrefix]
    ).then(r => r || []),
    queryGet(
      `SELECT p.*, e.name as employee_name, e.department, e.designation, e.joining_date,
              e.bank_name, e.bank_account_no, e.bank_ifsc, e.pan_no, e.uan_no, e.email as employee_email
       FROM hrms_payslips p
       JOIN site_employees e ON e.employee_id = p.employee_id
       WHERE p.employee_id = ? AND p.status = 'published'
       ORDER BY p.year DESC, p.month DESC LIMIT 1`,
      [emp.employee_id]
    ),
    queryAll(
      `SELECT is_mandatory, status FROM hrms_onboarding_tasks WHERE employee_id = ?`,
      [emp.employee_id]
    ).then(r => r || []),
    queryAll(
      `SELECT b.*, t.name as leave_type_name FROM hrms_leave_balances b
       LEFT JOIN hrms_leave_types t ON t.code = b.leave_type_code
       WHERE b.employee_id = ? AND b.year = ?`,
      [emp.employee_id, currentYear]
    ).then(r => r || []),
    expireCompOffCreditsForEmployee(emp.employee_id)
  ]);

  let presentDays = 0;
  let halfDays = 0;
  let onLeaveDays = 0;
  let totalHours = 0;
  monthAtt.forEach(a => {
    if (a.status === 'present' || (a.punch_in_time && !['half_day', 'on_leave'].includes(a.status))) presentDays++;
    else if (a.status === 'half_day') halfDays++;
    else if (a.status === 'on_leave') onLeaveDays++;
    totalHours += Number(a.total_hours || 0);
  });

  const obTotal = obTasks.length;
  const obCompleted = obTasks.filter(t => t.status === 'completed').length;
  const obMandatoryPending = obTasks.filter(t => Number(t.is_mandatory) === 1 && t.status !== 'completed').length;

  const compRow = await queryGet(
    `SELECT COALESCE(SUM(credit_days - COALESCE(used_days, 0)), 0) as available
     FROM hrms_comp_off_requests
     WHERE employee_id = ? AND status = 'approved' AND (expires_at IS NULL OR expires_at >= ?)`,
    [emp.employee_id, today]
  );

  return {
    today,
    employee: emp,
    monthStats: {
      month: currentMonth,
      year: currentYear,
      presentDays,
      halfDays,
      onLeaveDays,
      totalHours: Math.round(totalHours * 10) / 10
    },
    upcomingHolidays,
    upcomingBirthdays,
    onboarding: {
      total: obTotal,
      completed: obCompleted,
      pending: obTotal - obCompleted,
      mandatoryPending: obMandatoryPending,
      percent: obTotal > 0 ? Math.round((obCompleted / obTotal) * 100) : 0,
      status: emp.onboarding_status || 'pending'
    },
    latestPayslip: latestPayslip || null,
    leaveBalances,
    compOffAvailable: Number(compRow?.available || 0)
  };
}

/**
 * Absent Employee Report across a date range with defense-in-depth validation:
 * - Layer 1: Auth + HRMS access / manager / self scoping
 * - Layer 2: Strict YYYY-MM-DD date validation, startDate <= endDate, <= 90-day cap
 * - Layer 3: Cross-checks active staff against site_attendance_records, approved leaves,
 *            company holidays, employee weekly_off, and joining_date.
 */
export async function getAbsentEmployeesReport(params = {}, session) {
  requireAuth(session);
  requireHrmsTabNotDenied(session.user, 'absent_report');
  const roles = (session.user?.roles || []).map(r => String(r).toLowerCase().trim());
  const isHR = isHRAuthorized(session.user);
  const isMgrRole = isHR
    || hasUserPermission(session.user, 'hrms')
    || roles.some(r => ['pm', 'manager', 'site_supervisor', 'finance', 'accountant'].includes(r));
  await initHrmsTables();

  const raw = unwrap(params);
  const today = getISTToday();
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const startDate = dateRe.test(String(raw.startDate || '')) ? String(raw.startDate) : today;
  const endDate = dateRe.test(String(raw.endDate || '')) ? String(raw.endDate) : today;

  if (startDate > endDate) {
    throw new Error('VALIDATION: Start date cannot be after end date.');
  }

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error('VALIDATION: Invalid date format.');
  }
  const daySpan = Math.floor((endMs - startMs) / 86400000) + 1;
  if (daySpan > 90) {
    throw new Error('VALIDATION: Absent report range cannot exceed 90 days.');
  }

  const departmentFilter = raw.department && raw.department !== 'all' ? String(raw.department).trim() : '';
  const projectFilter = raw.project && raw.project !== 'all' ? String(raw.project).trim() : '';
  const employeeIdFilter = raw.employeeId && raw.employeeId !== 'all' ? String(raw.employeeId).trim() : '';
  const includeWeekOffs = Boolean(raw.includeWeekOffs);
  const includeHolidays = Boolean(raw.includeHolidays);

  let empSql = `
    SELECT e.employee_id, e.name, e.department, e.designation, e.status, e.exit_status,
      e.weekly_off, e.joining_date, e.exit_date, e.reporting_manager, e.email, e.user_email,
      COALESCE(
        (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1),
        ''
      ) as primary_project
    FROM site_employees e
    WHERE e.status IN ('active', 'on_leave', 'on_notice')
      AND COALESCE(e.exit_status, 'active') NOT IN ('terminated', 'relieved')
  `;
  const empArgs = [];

  if (!isHR) {
    if (isMgrRole) {
      empSql += ` AND (LOWER(e.reporting_manager) = LOWER(?) OR LOWER(e.email) = LOWER(?) OR LOWER(e.user_email) = LOWER(?))`;
      empArgs.push(session.user.email, session.user.email, session.user.email);
    } else {
      empSql += ` AND (LOWER(e.email) = LOWER(?) OR LOWER(e.user_email) = LOWER(?))`;
      empArgs.push(session.user.email, session.user.email);
    }
  }

  if (departmentFilter) {
    empSql += ` AND e.department = ?`;
    empArgs.push(departmentFilter);
  }
  if (employeeIdFilter) {
    empSql += ` AND e.employee_id = ?`;
    empArgs.push(employeeIdFilter);
  }
  if (projectFilter) {
    empSql += ` AND e.employee_id IN (SELECT employee_id FROM site_project_allocations WHERE project = ? AND status = 'active')`;
    empArgs.push(projectFilter);
  }
  empSql += ` ORDER BY e.name ASC`;

  const [employees, attendanceRows, approvedLeaves, holidays] = await Promise.all([
    queryAll(empSql, empArgs),
    queryAll(
      `SELECT employee_id, date, status, punch_in_time
       FROM site_attendance_records
       WHERE date BETWEEN ? AND ?`,
      [startDate, endDate]
    ),
    queryAll(
      `SELECT employee_id, start_date, end_date, leave_type_code
       FROM hrms_leave_requests
       WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`,
      [endDate, startDate]
    ),
    queryAll(
      `SELECT date, title FROM hrms_holidays WHERE date BETWEEN ? AND ?`,
      [startDate, endDate]
    )
  ]);

  const holidayMap = new Map();
  holidays.forEach(h => {
    if (h.date) holidayMap.set(h.date, h.title || 'Company Holiday');
  });

  const attSet = new Set();
  const attLeaveSet = new Set();
  attendanceRows.forEach(r => {
    if (!r.employee_id || !r.date) return;
    const st = String(r.status || '').toLowerCase();
    if (st === 'on_leave' && !r.punch_in_time) {
      attLeaveSet.add(`${r.employee_id}|${r.date}`);
    } else if (r.punch_in_time || ['present', 'half_day'].includes(st)) {
      attSet.add(`${r.employee_id}|${r.date}`);
    }
  });

  const leaveMap = new Map();
  approvedLeaves.forEach(l => {
    if (!l.employee_id || !l.start_date || !l.end_date) return;
    const list = leaveMap.get(l.employee_id) || [];
    list.push({ start: l.start_date, end: l.end_date, code: l.leave_type_code || 'Leave' });
    leaveMap.set(l.employee_id, list);
  });

  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const summaryMap = new Map();
  employees.forEach(e => {
    summaryMap.set(e.employee_id, {
      employee_id: e.employee_id,
      name: e.name,
      department: e.department || 'Operations',
      designation: e.designation || 'Staff',
      primary_project: e.primary_project || 'Unassigned',
      weekly_off: e.weekly_off || 'Sunday',
      absent_days: 0,
      present_days: 0,
      leave_days: 0,
      absent_dates: []
    });
  });

  const absentRecords = [];
  let totalWorkingDays = 0;

  for (let offset = 0; offset < daySpan; offset++) {
    const dt = new Date(startMs + offset * 86400000);
    const dateStr = dt.toISOString().slice(0, 10);
    const weekdayName = dayNames[dt.getUTCDay()];
    const isHoliday = holidayMap.has(dateStr);
    if (isHoliday && !includeHolidays) continue;
    totalWorkingDays++;

    for (const emp of employees) {
      const joinDate = dateRe.test(String(emp.joining_date || '')) ? String(emp.joining_date) : '';
      if (joinDate && dateStr < joinDate) continue;
      const exitDate = dateRe.test(String(emp.exit_date || '')) ? String(emp.exit_date) : '';
      if (exitDate && dateStr > exitDate) continue;

      const empWeekOff = String(emp.weekly_off || 'Sunday').toLowerCase().trim();
      if (!includeWeekOffs && empWeekOff === weekdayName) continue;

      const sum = summaryMap.get(emp.employee_id);
      const key = `${emp.employee_id}|${dateStr}`;
      if (attSet.has(key)) {
        sum.present_days++;
        continue;
      }
      if (attLeaveSet.has(key)) {
        sum.leave_days++;
        continue;
      }

      const empLeaves = leaveMap.get(emp.employee_id) || [];
      const onLeave = empLeaves.some(lv => dateStr >= lv.start && dateStr <= lv.end);
      if (onLeave) {
        sum.leave_days++;
        continue;
      }

      sum.absent_days++;
      sum.absent_dates.push(dateStr);
      absentRecords.push({
        date: dateStr,
        employee_id: emp.employee_id,
        name: emp.name,
        department: emp.department || 'Operations',
        designation: emp.designation || 'Staff',
        primary_project: emp.primary_project || 'Unassigned',
        weekly_off: emp.weekly_off || 'Sunday',
        reason: isHoliday ? `Holiday (${holidayMap.get(dateStr)}) - No Punch` : 'Unexcused / No Punch & No Approved Leave'
      });
    }
  }

  const employeesSummary = Array.from(summaryMap.values())
    .filter(s => s.absent_days > 0)
    .sort((a, b) => b.absent_days - a.absent_days || a.name.localeCompare(b.name));

  absentRecords.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

  return {
    startDate,
    endDate,
    totalWorkingDays,
    totalEvaluatedEmployees: employees.length,
    totalAbsentEmployees: employeesSummary.length,
    totalAbsentInstances: absentRecords.length,
    employeesSummary,
    absentRecords
  };
}

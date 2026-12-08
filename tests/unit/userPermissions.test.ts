import { describe, expect, it, vi, beforeEach } from 'vitest';
import { hasUserPermission, canViewHrmsSubmodule } from '../../app/lib/permissions.js';
import { reviewExpenseClaim, reviewLoanAdvance, createHelpdeskTicket, updateHelpdeskTicket, listHelpdeskTickets } from '../../app/lib/api/hrms-enterprise.js';
import { getUserNotifications } from '../../app/lib/api/notifications.js';
import { getAuditLogs, getPaymentReportRows } from '../../app/lib/api/reports.js';
import { getActivityStream } from '../../app/lib/api/collaboration.js';
import { getHrmsDashboardKPIs, listHrmsEmployees } from '../../app/lib/api/hrms.js';
import { getBootBundle } from '../../app/lib/api/dashboard.js';
import { bulkApprovePayments, bulkRemitPayments } from '../../app/lib/api/payments/other.js';
import { approvePO } from '../../app/lib/api/purchase-orders/approve.js';
import * as db from '../../app/lib/db.js';

describe('User-Wise Approval & Feature Access System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.queryRun).mockResolvedValue({ changes: 1, rowsAffected: 1, lastInsertRowid: 1 });
    vi.mocked(db.queryAll).mockResolvedValue([]);
    vi.mocked(db.queryGet).mockResolvedValue(null);
  });

  it('respects explicit per-user overrides over role defaults', () => {
    const pmWithPayrollAndExpensePaid = {
      email: 'pm@luxeworx.com',
      roles: ['pm'],
      permissions: {
        view_payroll: true,
        expense_mark_paid: true,
        hrms_tabs: { salary_payslips: true, tax_compliance: false }
      }
    };

    expect(hasUserPermission(pmWithPayrollAndExpensePaid, 'view_payroll')).toBe(true);
    expect(hasUserPermission(pmWithPayrollAndExpensePaid, 'expense_mark_paid')).toBe(true);
    expect(hasUserPermission(pmWithPayrollAndExpensePaid, 'loan_approve')).toBe(false);
    expect(canViewHrmsSubmodule(pmWithPayrollAndExpensePaid, 'salary_payslips')).toBe(true);
    expect(canViewHrmsSubmodule(pmWithPayrollAndExpensePaid, 'tax_compliance')).toBe(false);

    const financeDeniedPayroll = {
      email: 'fin2@luxeworx.com',
      roles: ['finance'],
      permissions: {
        view_payroll: false,
        payroll_manage: false
      }
    };
    expect(hasUserPermission(financeDeniedPayroll, 'view_payroll')).toBe(false);
    expect(hasUserPermission(financeDeniedPayroll, 'expense_mark_paid')).toBe(true); // role default
  });

  it('enforces user-wise expense_mark_paid and loan_approve in backend APIs', async () => {
    const customFinanceSession = {
      user: {
        email: 'customfin@luxeworx.com',
        roles: ['employee'],
        permissions: { expense_mark_paid: true, loan_approve: true }
      }
    };

    vi.mocked(db.queryGet).mockImplementation(async (sql) => {
      if (String(sql).includes('hrms_expense_claims')) {
        return {
          id: 77,
          employee_id: 'EMP-001',
          amount: 1800,
          category: 'Travel',
          expense_date: '2026-12-01',
          status: 'approved'
        };
      }
      if (String(sql).includes('hrms_loans_advances')) {
        return { id: 9, principal_amount: 10000, status: 'pending' };
      }
      return { count: 1 };
    });
    const paidRes = await reviewExpenseClaim({ claim_id: 77, action: 'mark_paid', remarks: 'NEFT-99' }, customFinanceSession);
    expect(paidRes.status).toBe('reimbursed');

    const loanRes = await reviewLoanAdvance({ loan_id: 9, action: 'approve' }, customFinanceSession);
    expect(loanRes.status).toBe('active');
  });

  it('blocks PTS payment approval, remittance, and PO approval when explicitly denied per user', async () => {
    const deniedUser = {
      email: 'hr@luxeworxatelier.com',
      roles: ['admin', 'finance', 'director'],
      permissions: {
        pts_payment_approve: false,
        pts_payment_remit: false,
        pts_po_approve: false
      }
    };

    await expect(bulkApprovePayments([1], {}, deniedUser)).rejects.toThrow(/disabled for your account/i);
    await expect(bulkRemitPayments([1], {}, deniedUser)).rejects.toThrow(/disabled for your account/i);
    await expect(approvePO('PO-1', 'approve', '', deniedUser)).rejects.toThrow(/disabled for your account/i);
  });

  it('denies HRMS admin/management submodules and settings to plain employee role', () => {
    const plainEmployee = {
      email: 'staff@luxeworx.com',
      roles: ['employee'],
      permissions: {}
    };

    expect(hasUserPermission(plainEmployee, 'hrms')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'dashboard')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'directory')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'settings')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'analytics')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'salary_payslips')).toBe(false);
    expect(canViewHrmsSubmodule(plainEmployee, 'approvals')).toBe(false);

    const pmUser = {
      email: 'pm@luxeworx.com',
      roles: ['pm'],
      permissions: {}
    };
    expect(hasUserPermission(pmUser, 'hrms')).toBe(true);
    expect(canViewHrmsSubmodule(pmUser, 'directory')).toBe(true);
    expect(canViewHrmsSubmodule(pmUser, 'settings')).toBe(false);

    const hrUser = {
      email: 'hr@luxeworx.com',
      roles: ['hr'],
      permissions: { pts_tabs: { hrms: false } }
    };
    expect(hasUserPermission(hrUser, 'hrms')).toBe(false);
    expect(canViewHrmsSubmodule(hrUser, 'directory')).toBe(true);
    expect(canViewHrmsSubmodule(hrUser, 'salary_payslips')).toBe(true);
    expect(canViewHrmsSubmodule(hrUser, 'payroll_export')).toBe(true);
    expect(canViewHrmsSubmodule(hrUser, 'settings')).toBe(true);
    expect(canViewHrmsSubmodule(hrUser, 'users_access')).toBe(false);

    const adminUser = {
      email: 'admin@luxeworx.com',
      roles: ['admin'],
      permissions: {}
    };
    expect(canViewHrmsSubmodule(adminUser, 'users_access')).toBe(false);

    const superAdminUser = {
      email: 'nishant@luxeworxatelier.com',
      roles: ['admin'],
      permissions: {}
    };
    expect(canViewHrmsSubmodule(superAdminUser, 'users_access')).toBe(true);
  });

  it('notifies HR and Admin on helpdesk ticket creation and employee on ticket update', async () => {
    const empSession = { user: { email: 'staff@luxeworx.com', name: 'Staff', roles: ['employee'] } };
    const hrSession = { user: { email: 'hr@luxeworx.com', name: 'HR', roles: ['hr'] } };

    vi.mocked(db.queryGet).mockImplementation(async (sql) => {
      const s = String(sql);
      if (s.includes('FROM site_employees') && s.includes('user_email')) {
        return { employee_id: 'EMP-001', notify_email: 'staff@luxeworx.com' };
      }
      if (s.includes('FROM hrms_helpdesk_tickets')) {
        return { id: 42, ticket_no: 'HR-123456', employee_id: 'EMP-001', subject: 'Payslip issue', notify_email: 'staff@luxeworx.com' };
      }
      return { count: 1 };
    });

    await createHelpdeskTicket({ subject: 'Payslip issue', description: 'Need March payslip' }, empSession);
    const createNotifCall = vi.mocked(db.queryRun).mock.calls.find(
      (c) => String(c[0]).includes('INSERT INTO notifications') && String(c[1]?.[3] || '').includes('New HR Helpdesk Ticket')
    );
    expect(createNotifCall).toBeTruthy();
    expect(createNotifCall[1][1]).toBe('hr,hr_admin,admin,director');

    await updateHelpdeskTicket({ ticket_id: 42, status: 'resolved', resolution_notes: 'Fixed' }, hrSession);
    const updateNotifCall = vi.mocked(db.queryRun).mock.calls.find(
      (c) => String(c[0]).includes('INSERT INTO notifications') && String(c[1]?.[3] || '').includes('Helpdesk Ticket HR-123456')
    );
    expect(updateNotifCall).toBeTruthy();
    expect(updateNotifCall[1][0]).toBe('staff@luxeworx.com');
  });

  it('matches comma-separated recipient_role in getUserNotifications', async () => {
    await getUserNotifications('admin@luxeworx.com', ['admin'], 20, 0);
    const selectCall = vi.mocked(db.queryAll).mock.calls.find(
      (c) => String(c[0]).includes('FROM notifications')
    );
    expect(selectCall).toBeTruthy();
    expect(selectCall[1]).toContain('%,admin,%');
  });

  it('blocks plain employee from audit logs, financial reports, activity stream, HRMS KPIs, and PTS boot data', async () => {
    const plainEmpSession = {
      email: 'staff@luxeworx.com',
      roles: ['employee'],
      permissions: {},
      user: { email: 'staff@luxeworx.com', roles: ['employee'], permissions: {} }
    };

    await expect(getAuditLogs({}, plainEmpSession)).rejects.toThrow(/Financial & Audit Reports access required/i);
    await expect(getPaymentReportRows({}, plainEmpSession)).rejects.toThrow(/Financial & Audit Reports access required/i);
    await expect(getActivityStream(20, plainEmpSession)).rejects.toThrow(/Activity stream access restricted/i);
    await expect(getHrmsDashboardKPIs({}, plainEmpSession)).rejects.toThrow(/HRMS dashboard access required/i);

    vi.mocked(db.queryGet).mockResolvedValue(null);
    const boot = await getBootBundle(plainEmpSession);
    expect(boot.kpis).toBeNull();
    expect(boot.payments).toEqual([]);
    expect(boot.master.vendors).toEqual([]);
    expect(boot.master.pos).toEqual([]);
    expect(boot.master.projects).toEqual([]);
  });

  it('enforces explicit hrms_tabs denial in backend HRMS APIs', async () => {
    const restrictedHrSession = {
      user: {
        email: 'hr2@luxeworx.com',
        roles: ['hr'],
        permissions: {
          hrms_tabs: {
            directory: false,
            dashboard: false,
            helpdesk: false
          }
        }
      }
    };

    await expect(listHrmsEmployees({}, restrictedHrSession)).rejects.toThrow(/HRMS module "directory" is restricted/i);
    await expect(getHrmsDashboardKPIs({}, restrictedHrSession)).rejects.toThrow(/HRMS module "dashboard" is restricted/i);
    await expect(listHelpdeskTickets({}, restrictedHrSession)).rejects.toThrow(/HRMS module "helpdesk" is restricted/i);
  });
});

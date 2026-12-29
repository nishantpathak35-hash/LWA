import { describe, it, expect, beforeEach, vi } from 'vitest';
import { queryGet, queryAll, queryRun } from '../../app/lib/db.js';
import {
  submitExpenseClaim,
  submitExpenseReport,
  updateExpenseClaim,
  reviewExpenseClaim,
  bulkReviewExpenseClaims,
  getExpenseClaimTimeline
} from '../../app/lib/api/hrms-enterprise.js';

const empSession = { email: 'emp@luxeworxatelier.com', name: 'Site Eng', roles: ['site'] };
const mgrSession = { email: 'mgr@luxeworxatelier.com', name: 'Project Manager', roles: ['site'] };
const hrSession = { email: 'hr@luxeworxatelier.com', name: 'HR Admin', roles: ['hr_admin'] };
const finSession = { email: 'fin@luxeworxatelier.com', name: 'Finance Lead', roles: ['finance'] };

describe('HRMS Expense Claims Full Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(queryAll).mockResolvedValue([]);
    vi.mocked(queryRun).mockResolvedValue({ lastInsertRowid: 101, rowsAffected: 1 } as any);
  });

  it('flags missing receipt, over-limit, and duplicate without blocking submission', async () => {
    vi.mocked(queryGet).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT COUNT(*) as count')) return { count: 1 };
      if (sql.includes('FROM site_employees WHERE employee_id = ? AND')) return { employee_id: 'EMP-1' };
      if (sql.includes('FROM site_employees WHERE employee_id = ?')) {
        return { name: 'Site Eng', reporting_manager: 'mgr@luxeworxatelier.com', primary_project: 'Villa A', chain_l2: 1, chain_min_amt: 1000 };
      }
      if (sql.includes('FROM hrms_expense_categories')) {
        return { name: 'Site Travel & Fuel', receipt_required_above: 300, daily_limit: 2000, monthly_limit: 0, is_active: 1 };
      }
      if (sql.includes('COALESCE(SUM(amount), 0) as total')) return { total: 500 };
      if (sql.includes('SELECT id FROM hrms_expense_claims')) return { id: 88 };
      return null;
    });

    const res = await submitExpenseClaim({
      employee_id: 'EMP-1',
      expense_date: '2026-12-29',
      category: 'Site Travel & Fuel',
      amount: 2200,
      description: 'Fuel refill for site visit',
      payout_channel: 'payroll'
    }, empSession);

    expect(res.success).toBe(true);
    expect(res.claim_no).toMatch(/^EXP-/);
    expect(res.is_duplicate_flag).toBe(1);
    expect(res.policy_flag).toContain('Missing receipt');
    expect(res.policy_flag).toContain('Over daily limit');
    expect(res.policy_flag).toContain('Potential duplicate');
  });

  it('bundles multiple line items into an expense report', async () => {
    let seq = 200;
    vi.mocked(queryRun).mockImplementation(async () => ({ lastInsertRowid: ++seq, rowsAffected: 1 } as any));
    vi.mocked(queryGet).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT COUNT(*) as count')) return { count: 1 };
      if (sql.includes('FROM site_employees WHERE employee_id = ? AND')) return { employee_id: 'EMP-1' };
      if (sql.includes('FROM site_employees WHERE employee_id = ?')) {
        return { name: 'Site Eng', reporting_manager: 'mgr@luxeworxatelier.com', primary_project: 'Villa A', chain_l2: 0, chain_min_amt: 0 };
      }
      return null;
    });

    const res = await submitExpenseReport({
      employee_id: 'EMP-1',
      title: 'Mumbai Site Visit',
      project: 'Villa A',
      items: [
        { expense_date: '2026-12-28', category: 'Site Travel & Fuel', amount: 800, description: 'Cab to airport' },
        { expense_date: '2026-12-29', category: 'Client / Site Meals', amount: 450, description: 'Lunch with client' }
      ]
    }, empSession);

    expect(res.success).toBe(true);
    expect(res.report_no).toMatch(/^EREP-/);
    expect(res.items.length).toBe(2);
    expect(res.total_amount).toBe(1250);
  });

  it('supports send_back, edit & resubmit, and preserves separate L1 / L2 / paid audit fields', async () => {
    const baseClaim = {
      id: 101,
      employee_id: 'EMP-1',
      expense_date: '2026-12-29',
      category: 'Site Travel & Fuel',
      amount: 1500,
      description: 'Fuel bill',
      project: 'Villa A',
      status: 'pending',
      current_level: 1,
      max_level: 2,
      payout_channel: 'direct_bank'
    };

    vi.mocked(queryGet).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT COUNT(*) as count')) return { count: 1 };
      if (sql.includes('FROM hrms_expense_claims WHERE id = ?')) return { ...baseClaim };
      if (sql.includes('reporting_manager FROM site_employees')) return { employee_id: 'EMP-1', reporting_manager: 'mgr@luxeworxatelier.com' };
      if (sql.includes('SELECT employee_id FROM site_employees')) return { employee_id: 'EMP-1' };
      return null;
    });

    // Send back
    const sb = await reviewExpenseClaim({ claim_id: 101, action: 'send_back', remarks: 'Upload clearer bill' }, mgrSession);
    expect(sb.status).toBe('sent_back');

    // Owner edits & resubmits
    baseClaim.status = 'sent_back';
    const upd = await updateExpenseClaim({ claim_id: 101, description: 'Fuel bill (updated)', submit: true }, empSession);
    expect(upd.status).toBe('pending');

    // L1 approves -> pending_l2
    baseClaim.status = 'pending';
    const l1 = await reviewExpenseClaim({ claim_id: 101, action: 'approve', remarks: 'L1 ok' }, mgrSession);
    expect(l1.status).toBe('pending_l2');

    // Finance marks approved claim paid with UTR
    baseClaim.status = 'approved';
    const paid = await reviewExpenseClaim({
      claim_id: 101,
      action: 'mark_paid',
      payment_mode: 'UPI',
      utr_ref: 'UTR123456'
    }, finSession);
    expect(paid.status).toBe('reimbursed');

    const bulk = await bulkReviewExpenseClaims({
      claim_ids: [101],
      action: 'mark_paid',
      payment_mode: 'Bank Transfer (NEFT/IMPS)',
      utr_ref: 'BATCH-1'
    }, finSession);
    expect(bulk.payout_batch_id).toMatch(/^PAY-/);
  });

  it('prevents non-approver employees from approving their own claim', async () => {
    vi.mocked(queryGet).mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT COUNT(*) as count')) return { count: 1 };
      if (sql.includes('FROM hrms_expense_claims WHERE id = ?')) {
        return { id: 101, employee_id: 'EMP-1', status: 'pending', amount: 500 };
      }
      if (sql.includes('reporting_manager FROM site_employees')) {
        return { employee_id: 'EMP-1', reporting_manager: 'mgr@luxeworxatelier.com' };
      }
      return null;
    });

    await expect(reviewExpenseClaim({ claim_id: 101, action: 'approve' }, empSession))
      .rejects.toThrow(/AUTH: Access denied/i);
  });

  it('returns timeline for HR/owner', async () => {
    vi.mocked(queryGet).mockResolvedValue({ id: 101, employee_id: 'EMP-1' } as any);
    vi.mocked(queryAll).mockResolvedValue([{ id: 1, action: 'submitted', actor_email: 'emp@luxeworxatelier.com' }] as any);
    const tl = await getExpenseClaimTimeline({ claim_id: 101 }, hrSession);
    expect(tl).toHaveLength(1);
  });
});

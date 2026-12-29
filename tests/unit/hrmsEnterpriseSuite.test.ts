import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as db from '../../app/lib/db.js';
import {
  calculateIndianTaxBreakdown,
  generateMonthlyPayslips,
  updatePayslip,
  applyLeave,
  reviewLeaveRequest
} from '../../app/lib/api/hrms.js';
import {
  saveTaxDeclaration,
  reviewTaxDeclaration,
  exportPfEcrData,
  calculateFnfSettlement,
  saveFnfSettlement,
  runLeaveAccrual,
  saveAppraisalCycle,
  saveGoal,
  submitAppraisalReview,
  applyAppraisalIncrement,
  submitExpenseClaim,
  reviewExpenseClaim,
  applyLoanAdvance,
  reviewLoanAdvance,
  saveHrmsAsset,
  createHelpdeskTicket,
  updateHelpdeskTicket,
  recordGeneratedLetter,
  getOrgChartData
} from '../../app/lib/api/hrms-enterprise.js';

vi.mock('../../app/lib/api/notifications.js', () => ({
  createNotification: vi.fn(async () => ({ success: true }))
}));

vi.mock('../../app/lib/api/attachments.js', async () => {
  const actual = await vi.importActual('../../app/lib/api/attachments.js');
  return {
    ...actual,
    uploadAttachment: vi.fn(async () => ({ id: 201, url: '/api/attachments/201' }))
  };
});

describe('HRMS Enterprise Keka-Parity Suite Tests', () => {
  const hrSession = { user: { name: 'HR Admin', email: 'hr@luxeworx.com', roles: ['hr_admin'] } };
  const managerSession = { user: { name: 'Site PM', email: 'pm@luxeworx.com', roles: ['proc'] } };
  const staffSession = { user: { name: 'Ravi Kumar', email: 'ravi@luxeworx.com', roles: ['employee'] } };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.queryGet).mockReset();
    vi.mocked(db.queryAll).mockReset();
    vi.mocked(db.queryRun).mockReset();
    vi.mocked(db.queryRun).mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  describe('1. Indian Income Tax Engine, Declarations & PF ECR', () => {
    it('computes accurate New vs Old tax regime slabs and Section 87A rebates', () => {
      // 12,00,000 gross under New Regime: minus 75,000 std ded = 11,25,000 <= 12L rebate => 0 tax
      const newAt12L = calculateIndianTaxBreakdown({ annualGross: 1200000, regime: 'new' });
      expect(newAt12L.taxableIncome).toBe(1125000);
      expect(newAt12L.annualTax).toBe(0);

      // 18,00,000 gross under New Regime: minus 75k = 17,25,000 taxable => slab tax > 0 + 4% cess
      const newAt18L = calculateIndianTaxBreakdown({ annualGross: 1800000, regime: 'new' });
      expect(newAt18L.taxableIncome).toBe(1725000);
      expect(newAt18L.slabTax).toBe(145000); // 4-8L:20k + 8-12L:40k + 12-16L:60k + 1.25L*20%:25k = 145k
      expect(newAt18L.cess).toBe(5800);
      expect(newAt18L.annualTax).toBe(150800);

      // Old Regime with 80C + 80D + NPS + Home Loan + HRA
      const oldWithDeductions = calculateIndianTaxBreakdown({
        annualGross: 1200000,
        annualBasic: 600000,
        annualHra: 240000,
        hraAnnualRent: 240000,
        regime: 'old',
        sec80c: 150000,
        sec80d: 25000,
        sec80ccdNps: 50000,
        homeLoanInterest: 150000
      });
      // stdDed 50k + hraExempt min(240k, 180k, 240k)=180k + 80c 150k + 80d 25k + nps 50k + homeloan 150k = 605k => taxable 595k
      expect(oldWithDeductions.hraExempt).toBe(180000);
      expect(oldWithDeductions.taxableIncome).toBe(595000);
      expect(oldWithDeductions.annualTax).toBeGreaterThan(0);
    });

    it('saves, reviews tax declarations and exports EPFO PF ECR format', async () => {
      // Trigger initHrmsTables once cleanly inside this test file
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ count: 1 }) // shifts
        .mockResolvedValueOnce({ count: 1 }) // leave types
        .mockResolvedValueOnce({ count: 1 }) // holidays
        .mockResolvedValueOnce({ count: 1 }) // expense categories
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }); // resolveTargetEmployeeId

      const saveRes = await saveTaxDeclaration({
        employee_id: 'EMP-001',
        fiscal_year: '2026-27',
        regime: 'old',
        sec_80c: 150000,
        sec_80d: 25000,
        submit: true
      }, staffSession);
      expect(saveRes.success).toBe(true);
      expect(saveRes.status).toBe('submitted');

      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 1, employee_id: 'EMP-001' });
      const rev = await reviewTaxDeclaration({ declaration_id: 1, status: 'verified' }, hrSession);
      expect(rev.status).toBe('verified');

      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { employee_id: 'EMP-001', employee_name: 'Ravi Kumar', uan_no: '100998877665', gross_earnings: 50000, basic_earned: 25000, pf_deduction: 1800, lop_days: 1 }
      ]);
      const ecr = await exportPfEcrData({ month: 11, year: 2026 }, hrSession);
      expect(ecr.count).toBe(1);
      expect(ecr.ecrText).toContain('100998877665#~#RAVI KUMAR#~#50000#~#15000');
    });
  });

  describe('2. Payroll Integration with Auto TDS, Reimbursements & Loan EMIs', () => {
    it('integrates auto TDS, approved expenses & loan EMIs into monthly payslips and settles on publish', async () => {
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ key: 'standard_hours_per_day', value: '8.5' }]) // settings
        .mockResolvedValueOnce([]) // holidays
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', name: 'Ravi', department: 'Ops', designation: 'Lead', joining_date: '2025-01-01', weekly_off: 'Sunday' }]) // employees
        .mockResolvedValueOnce([]) // attendance
        .mockResolvedValueOnce([]) // approved leaves
        .mockResolvedValueOnce([{
          id: 5,
          employee_id: 'EMP-001',
          basic_salary: 80000,
          hra: 40000,
          conveyance: 10000,
          special_allowance: 20000,
          medical_allowance: 0,
          other_allowances: 0,
          gross_salary: 150000, // 18L/yr => auto New Regime TDS = 12,567/mo
          pf_employee: 1800,
          esic_employee: 0,
          professional_tax: 200,
          tds_deduction: 0,
          other_deductions: 0
        }]) // salary structures
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', regime: 'new', status: 'verified' }]) // tax declarations
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', total_amt: 3500 }]) // approved expenses
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', emi_amount: 5000, remaining_amount: 15000, start_month: 1, start_year: 2026 }]); // active loans

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce(null) // payroll lock
        .mockResolvedValueOnce(null); // existing payslip

      const res = await generateMonthlyPayslips({
        month: 11,
        year: 2026,
        apply_auto_tds: true,
        include_expenses: true,
        include_loans: true,
        allow_unlocked: true
      }, hrSession);

      expect(res.generated).toHaveLength(1);
      // With 0 present days in Nov 2026, only 5 Sundays are payable => payable=5/30 => pro-rated earnings + 3500 reimbursement - loan EMI 5000 - PT 200 - auto TDS 12567
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('reimbursements'),
        expect.arrayContaining([3500, 12567, 5000])
      );

      // Publish payslip triggers expense reimbursement & loan EMI repayment updates
      vi.mocked(db.queryGet).mockResolvedValueOnce({
        employee_id: 'EMP-001', month: 11, year: 2026, net_salary: 10000,
        reimbursements: 3500, loan_emi_deduction: 5000, email: 'ravi@luxeworx.com'
      });
      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { id: 9, emi_amount: 5000, remaining_amount: 15000, start_month: 1, start_year: 2026 }
      ]);

      const pub = await updatePayslip({ payslip_ids: [101], action: 'publish_all' }, hrSession);
      expect(pub.published).toBe(1);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining(`UPDATE hrms_expense_claims SET status = 'reimbursed'`),
        [101, 'EMP-001']
      );
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining(`INSERT OR IGNORE INTO hrms_loan_repayments`),
        [9, 'EMP-001', 11, 2026, 101, 5000]
      );
    });
  });

  describe('3. Full & Final (F&F) Settlement', () => {
    it('calculates gratuity, EL encashment, notice shortfall, loans & expenses, and settles on mark_paid', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          employee_id: 'EMP-010',
          name: 'Senior Lead',
          joining_date: '2020-01-01', // > 6 years => eligible for Gratuity!
          resignation_date: '2026-11-15',
          notice_period_days: 30
        }) // emp
        .mockResolvedValueOnce({ basic_salary: 52000, gross_salary: 90000 }) // struct
        .mockResolvedValueOnce(null) // existing slip for Dec 2026
        .mockResolvedValueOnce({ days: 5 }) // unpaid att days in Dec
        .mockResolvedValueOnce({ balance: 10 }) // EL balance
        .mockResolvedValueOnce({ total: 2000 }) // expenses
        .mockResolvedValueOnce({ total: 8000 }) // loan outstanding
        .mockResolvedValueOnce(null); // saved FNF

      const calc = await calculateFnfSettlement({ employee_id: 'EMP-010', last_working_date: '2026-12-05' }, hrSession);
      expect(calc.computed.unpaid_salary_amount).toBe(15000); // 5 * (90000/30)
      expect(calc.computed.gratuity_amount).toBeGreaterThan(150000); // (15 * 52000 * 7) / 26 = 210000
      expect(calc.computed.notice_shortfall_days).toBe(10); // Nov 15 -> Dec 5 = 20 days served out of 30
      expect(calc.computed.loan_recovery_amount).toBe(8000);

      vi.mocked(db.queryGet).mockResolvedValueOnce(null); // existingFnf guard
      const saved = await saveFnfSettlement({ ...calc.computed, action: 'mark_paid' }, hrSession);
      expect(saved.status).toBe('paid');
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining(`UPDATE hrms_loans_advances SET status = 'completed'`),
        ['EMP-010']
      );
    });
  });

  describe('4. Performance Management, Expenses, Loans, Assets, Helpdesk, Letters, Accrual & Multi-Level Chains', () => {
    it('runs PMS review cycle and applies salary increment directly into active salary structure', async () => {
      const cyc = await saveAppraisalCycle({ title: 'FY26 Review', start_date: '2026-04-01', end_date: '2027-03-31' }, hrSession);
      expect(cyc.success).toBe(true);

      const goal = await saveGoal({ cycle_id: 1, employee_id: 'EMP-001', title: 'Site Safety', progress_pct: 80 }, hrSession);
      expect(goal.success).toBe(true);

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }) // resolveTargetEmployeeId -> requireOwnLeaveRecord
        .mockResolvedValueOnce({ reporting_manager: 'pm@luxeworx.com' }); // requireApproverAccess
      const rev = await submitAppraisalReview({
        cycle_id: 1, employee_id: 'EMP-001', stage: 'manager', manager_rating: 4.5, recommended_hike_pct: 10
      }, managerSession);
      expect(rev.success).toBe(true);

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ id: 5, employee_id: 'EMP-001', final_hike_pct: 10, increment_applied: 0 })
        .mockResolvedValueOnce({ id: 2, basic_salary: 30000, hra: 10000, conveyance: 5000, special_allowance: 5000, pf_employee: 1800, professional_tax: 200 })
        .mockResolvedValueOnce(null); // existingFnf guard
      const inc = await applyAppraisalIncrement({ appraisal_id: 5 }, hrSession);
      expect(inc.gross_salary).toBe(55000); // 50,000 + 10%
    });

    it('processes L1 -> L2 multi-level leave approval without breaking single-level workflows', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }) // requireOwnLeaveRecord
        .mockResolvedValueOnce(null) // overlap
        .mockResolvedValueOnce({ weekly_off: 'Sunday', name: 'Ravi', reporting_manager: 'pm@luxeworx.com', chain_l2: 1, chain_min_days: 1 }) // empMeta with L2 active
        .mockResolvedValueOnce({ is_paid: 1 }) // leave type
        .mockResolvedValueOnce({ default_quota_annual: 15 })
        .mockResolvedValueOnce({ balance: 15 });
      vi.mocked(db.queryAll).mockResolvedValueOnce([]);

      await applyLeave({ employee_id: 'EMP-001', leave_type_code: 'EL', start_date: '2026-12-10', end_date: '2026-12-11', reason: 'Travel' }, staffSession);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('current_level, max_level, approval_stage'),
        expect.arrayContaining([2, 'pending_l1'])
      );

      // L1 Manager approves -> transitions to pending_l2
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ id: 90, employee_id: 'EMP-001', leave_type_code: 'EL', start_date: '2026-12-10', end_date: '2026-12-11', total_days: 2, status: 'pending', current_level: 1, max_level: 2 })
        .mockResolvedValueOnce({ employee_id: 'EMP-001', reporting_manager: 'pm@luxeworx.com' }) // requireApproverAccess
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null);

      const l1 = await reviewLeaveRequest({ request_id: 90, action: 'approve' }, managerSession);
      expect(l1.status).toBe('pending_l2');
    });

    it('handles expenses, loans, assets, helpdesk, letters, leave accrual & org chart', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({ name: 'Ravi', reporting_manager: 'pm@luxeworx.com', chain_l2: 0 });
      const exp = await submitExpenseClaim({ employee_id: 'EMP-001', expense_date: '2026-12-01', category: 'Site Travel & Fuel', amount: 1200, description: 'Cab to site' }, hrSession);
      expect(exp.success).toBe(true);

      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 1, employee_id: 'EMP-001', amount: 1200, status: 'pending', current_level: 1, max_level: 1 });
      const expRev = await reviewExpenseClaim({ claim_id: 1, action: 'approve' }, hrSession);
      expect(expRev.status).toBe('approved');

      const loan = await applyLoanAdvance({ employee_id: 'EMP-001', principal_amount: 12000, total_installments: 4 }, hrSession);
      expect(loan.emi_amount).toBe(3000);

      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 1, principal_amount: 12000, status: 'pending' });
      const loanRev = await reviewLoanAdvance({ loan_id: 1, action: 'approve' }, hrSession);
      expect(loanRev.status).toBe('active');

      const asset = await saveHrmsAsset({ asset_code: 'LAP-01', name: 'MacBook Pro', assigned_to_employee_id: 'EMP-001' }, hrSession);
      expect(asset.success).toBe(true);

      const tkt = await createHelpdeskTicket({ employee_id: 'EMP-001', subject: 'TDS Query', description: 'Please verify my 80C proof' }, hrSession);
      expect(tkt.ticket_no).toMatch(/^HR-/);
      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 1 });
      const tktUpd = await updateHelpdeskTicket({ ticket_id: 1, status: 'resolved', resolution_notes: 'Verified' }, hrSession);
      expect(tktUpd.status).toBe('resolved');

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001', name: 'Ravi Kumar' })
        .mockResolvedValueOnce({ gross_salary: 50000 });
      const letter = await recordGeneratedLetter({ employee_id: 'EMP-001', letter_type: 'appointment' }, hrSession);
      expect(letter.reference_no).toContain('EMP-001');

      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', name: 'Ravi' }])
        .mockResolvedValueOnce([{ code: 'EL', default_quota_annual: 12, carry_forward_max: 10 }]);
      vi.mocked(db.queryGet).mockResolvedValueOnce(null);
      const accr = await runLeaveAccrual({ month: 12, year: 2026, mode: 'monthly_accrual' }, hrSession);
      expect(accr.creditedCount).toBe(1);

      vi.mocked(db.queryAll).mockResolvedValueOnce([{ employee_id: 'EMP-001', name: 'Ravi', reporting_manager: 'pm@luxeworx.com' }]);
      const org = await getOrgChartData({}, staffSession);
      expect(org).toHaveLength(1);
    });

    it('records returned_date and clears assignee on asset return and guards concurrent loan approval', async () => {
      await saveHrmsAsset({
        id: 12,
        asset_code: 'LAP-01',
        name: 'MacBook Pro',
        assigned_to_employee_id: 'EMP-001',
        status: 'returned'
      }, hrSession);

      const updateCall = vi.mocked(db.queryRun).mock.calls[0];
      expect(updateCall[0]).toContain('UPDATE hrms_assets SET');
      // assignedEmp cleared (index 7) and returned_date set (index 9)
      expect(updateCall[1][7]).toBeNull();
      expect(updateCall[1][9]).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 5, principal_amount: 10000, status: 'pending' });
      vi.mocked(db.queryRun).mockResolvedValueOnce({ changes: 0, rowsAffected: 0 });
      await expect(reviewLoanAdvance({ loan_id: 5, action: 'approve' }, hrSession)).rejects.toThrow(/already been processed/);
    });

    it('allows Finance/HR to mark an approved expense claim as paid and saves goal due_date & assigned_by', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({
        id: 11,
        employee_id: 'EMP-001',
        amount: 2500,
        category: 'Site Travel & Fuel',
        expense_date: '2026-12-01',
        status: 'approved',
        review_remarks: 'Approved by PM'
      });
      const paidRes = await reviewExpenseClaim({ claim_id: 11, action: 'mark_paid', remarks: 'UTR12345' }, hrSession);
      expect(paidRes.status).toBe('reimbursed');
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining(`status = 'reimbursed'`),
        ['Bank Transfer', 'UTR12345', null, 'hr@luxeworx.com', 'Paid: UTR12345', 11]
      );

      const gRes = await saveGoal({
        cycle_id: 1,
        employee_id: 'EMP-001',
        title: 'Handover Drawings',
        due_date: '2026-12-20',
        assigned_by: 'EMP-MGR'
      }, hrSession);
      expect(gRes.success).toBe(true);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('due_date, assigned_by'),
        expect.arrayContaining(['2026-12-20', 'EMP-MGR'])
      );
    });
  });
});

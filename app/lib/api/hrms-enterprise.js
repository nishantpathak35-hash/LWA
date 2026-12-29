// Domain: HRMS Enterprise Modules
// Tax Regime TDS & Form 16, PF ECR, F&F Settlement, PMS/OKRs, Expenses, Loans/Advances,
// Assets Inventory, HR Helpdesk, Letters Ledger, Org Chart, Leave Accrual & Multi-Level Chains.

import { queryAll, queryGet, queryRun, withWriteTransaction } from '../db.js';
import { uploadAttachment } from './attachments.js';
import { createNotification } from './notifications.js';
import { hasUserPermission, parseUserPermissions } from '../permissions.js';
import {
  initHrmsTables,
  unwrap,
  requireAuth,
  isHRAuthorized,
  requireHRAuthorized,
  isPayrollAuthorized,
  requirePayrollAuthorized,
  requireHrmsTabNotDenied,
  requireApproverAccess,
  requireOwnLeaveRecord,
  recordAuditLog,
  getFiscalYearForMonth,
  calculateIndianTaxBreakdown
} from './hrms.js';

function requirePermOrRole(user, session, permKeys, fallbackAuthFn) {
  const keys = Array.isArray(permKeys) ? permKeys : [permKeys];
  const perms = parseUserPermissions(user?.permissions);
  if (keys.every(k => perms[k] === false) || (keys.length === 1 && perms[keys[0]] === false)) {
    throw new Error(`AUTH: Permission "${keys.join('/')}" is restricted for your account.`);
  }
  if (!keys.some(k => hasUserPermission(user, k))) {
    fallbackAuthFn(session);
  }
}
function getISTToday() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
}

async function resolveTargetEmployeeId(requestedId, user) {
  if (requestedId) {
    await requireOwnLeaveRecord(requestedId, user);
    return requestedId;
  }
  const emp = await queryGet(
    `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))`,
    [user.email, user.email]
  );
  if (!emp) throw new Error('Employee profile not found for current user');
  return emp.employee_id;
}

// ---------------------------------------------------------------------------
// 1. Indian Income Tax Declarations (Old vs New Regime) & PF ECR
// ---------------------------------------------------------------------------
export async function getTaxDeclaration(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const data = unwrap(params);
  const now = new Date();
  const fy = data.fiscal_year || getFiscalYearForMonth(now.getMonth() + 1, now.getFullYear());
  const employeeId = await resolveTargetEmployeeId(data.employee_id, user);

  const declaration = await queryGet(
    `SELECT * FROM hrms_tax_declarations WHERE employee_id = ? AND fiscal_year = ?`,
    [employeeId, fy]
  );
  const emp = await queryGet(
    `SELECT employee_id, name, department, designation, pan_no, uan_no, joining_date FROM site_employees WHERE employee_id = ?`,
    [employeeId]
  );
  const struct = await queryGet(
    `SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND is_current = 1`,
    [employeeId]
  );

  // Pull FY payslips if available for Form 16 summary
  const startYr = Number(fy.split('-')[0]) || now.getFullYear();
  const payslips = (await queryAll(
    `SELECT * FROM hrms_payslips
     WHERE employee_id = ? AND status = 'published'
       AND ((year = ? AND month >= 4) OR (year = ? AND month <= 3))
     ORDER BY year ASC, month ASC`,
    [employeeId, startYr, startYr + 1]
  )) || [];

  const annualGross = Number(struct?.gross_salary || 0) * 12;
  const annualBasic = Number(struct?.basic_salary || 0) * 12;
  const annualHra = Number(struct?.hra || 0) * 12;

  const newRegimeProjection = calculateIndianTaxBreakdown({
    annualGross,
    annualBasic,
    annualHra,
    regime: 'new',
    prevEmployerIncome: declaration?.prev_employer_income || 0,
    prevEmployerTds: declaration?.prev_employer_tds || 0
  });
  const oldRegimeProjection = calculateIndianTaxBreakdown({
    annualGross,
    annualBasic,
    annualHra,
    regime: 'old',
    sec80c: declaration?.sec_80c || 0,
    sec80d: declaration?.sec_80d || 0,
    sec80ccdNps: declaration?.sec_80ccd_nps || 0,
    hraAnnualRent: declaration?.hra_annual_rent || 0,
    homeLoanInterest: declaration?.home_loan_interest || 0,
    otherExemptions: declaration?.other_exemptions || 0,
    prevEmployerIncome: declaration?.prev_employer_income || 0,
    prevEmployerTds: declaration?.prev_employer_tds || 0
  });

  return {
    fiscal_year: fy,
    employee: emp,
    salaryStructure: struct || null,
    declaration: declaration || {
      employee_id: employeeId,
      fiscal_year: fy,
      regime: 'new',
      sec_80c: 0,
      sec_80d: 0,
      sec_80ccd_nps: 0,
      hra_annual_rent: 0,
      landlord_pan: '',
      home_loan_interest: 0,
      other_exemptions: 0,
      prev_employer_income: 0,
      prev_employer_tds: 0,
      status: 'draft'
    },
    payslips,
    projections: { newRegime: newRegimeProjection, oldRegime: oldRegimeProjection }
  };
}

export async function listTaxDeclarations(params, session) {
  const user = requirePayrollAuthorized(session);
  requireHrmsTabNotDenied(user, 'tax_compliance');
  await initHrmsTables();
  const data = unwrap(params);
  const now = new Date();
  const fy = data.fiscal_year || getFiscalYearForMonth(now.getMonth() + 1, now.getFullYear());

  let sql = `
    SELECT d.*, e.name as employee_name, e.department, e.designation, e.pan_no,
           s.gross_salary as monthly_gross
    FROM hrms_tax_declarations d
    JOIN site_employees e ON e.employee_id = d.employee_id
    LEFT JOIN hrms_salary_structures s ON s.employee_id = d.employee_id AND s.is_current = 1
    WHERE d.fiscal_year = ?
  `;
  const args = [fy];
  if (data.status && data.status !== 'all') {
    sql += ` AND d.status = ?`;
    args.push(data.status);
  }
  sql += ` ORDER BY CASE WHEN d.status = 'submitted' THEN 0 ELSE 1 END, e.name ASC`;
  return (await queryAll(sql, args)) || [];
}

export async function saveTaxDeclaration(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  const now = new Date();
  const fy = d.fiscal_year || getFiscalYearForMonth(now.getMonth() + 1, now.getFullYear());
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);

  let proofUrl = d.proof_url || null;
  if (d.fileData && d.fileName) {
    const uploaded = await uploadAttachment({
      entityType: 'hrms_tax',
      entityId: employeeId,
      fileName: d.fileName,
      fileType: d.fileType || 'application/pdf',
      fileSize: d.fileSize || Math.ceil(String(d.fileData).length * 0.75),
      fileData: d.fileData
    }, user);
    proofUrl = uploaded.url;
  }

  const regime = String(d.regime || 'new').toLowerCase() === 'old' ? 'old' : 'new';
  const status = d.submit ? 'submitted' : (d.status || 'submitted');

  await queryRun(`
    INSERT INTO hrms_tax_declarations (
      employee_id, fiscal_year, regime, sec_80c, sec_80d, sec_80ccd_nps,
      hra_annual_rent, landlord_pan, home_loan_interest, other_exemptions,
      prev_employer_income, prev_employer_tds, proof_url, remarks, status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(employee_id, fiscal_year) DO UPDATE SET
      regime = excluded.regime,
      sec_80c = excluded.sec_80c,
      sec_80d = excluded.sec_80d,
      sec_80ccd_nps = excluded.sec_80ccd_nps,
      hra_annual_rent = excluded.hra_annual_rent,
      landlord_pan = excluded.landlord_pan,
      home_loan_interest = excluded.home_loan_interest,
      other_exemptions = excluded.other_exemptions,
      prev_employer_income = excluded.prev_employer_income,
      prev_employer_tds = excluded.prev_employer_tds,
      proof_url = COALESCE(excluded.proof_url, hrms_tax_declarations.proof_url),
      remarks = excluded.remarks,
      status = excluded.status,
      updated_at = CURRENT_TIMESTAMP
  `, [
    employeeId,
    fy,
    regime,
    Math.max(0, Number(d.sec_80c || 0)),
    Math.max(0, Number(d.sec_80d || 0)),
    Math.max(0, Number(d.sec_80ccd_nps || 0)),
    Math.max(0, Number(d.hra_annual_rent || 0)),
    (d.landlord_pan || '').toUpperCase().trim(),
    Math.max(0, Number(d.home_loan_interest || 0)),
    Math.max(0, Number(d.other_exemptions || 0)),
    Math.max(0, Number(d.prev_employer_income || 0)),
    Math.max(0, Number(d.prev_employer_tds || 0)),
    proofUrl,
    d.remarks || '',
    status
  ]);

  await recordAuditLog(user, 'SAVE_TAX_DECLARATION', `Saved ${regime.toUpperCase()} tax declaration (${status}) for ${employeeId} (${fy})`);
  return { success: true, fiscal_year: fy, status };
}

export async function reviewTaxDeclaration(params, session) {
  const user = requirePayrollAuthorized(session);
  await initHrmsTables();
  const { declaration_id, status, review_remarks } = unwrap(params);
  if (!declaration_id || !['verified', 'rejected'].includes(status)) {
    throw new Error('declaration_id and valid status (verified/rejected) required');
  }
  const existing = await queryGet(`SELECT * FROM hrms_tax_declarations WHERE id = ?`, [declaration_id]);
  if (!existing) throw new Error('Tax declaration not found');

  await queryRun(
    `UPDATE hrms_tax_declarations SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_remarks = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [status, user.email, review_remarks || '', declaration_id]
  );

  await recordAuditLog(user, 'REVIEW_TAX_DECLARATION', `${status} tax declaration #${declaration_id} for ${existing.employee_id}`);
  return { success: true, status };
}

export async function exportPfEcrData(params, session) {
  const user = requirePayrollAuthorized(session);
  requireHrmsTabNotDenied(user, 'tax_compliance');
  await initHrmsTables();
  const { month, year } = unwrap(params);
  const m = Number(month || (new Date().getMonth() + 1));
  const y = Number(year || new Date().getFullYear());

  const rows = (await queryAll(
    `SELECT p.*, e.name as employee_name, e.uan_no
     FROM hrms_payslips p
     JOIN site_employees e ON e.employee_id = p.employee_id
     WHERE p.month = ? AND p.year = ? AND p.pf_deduction > 0
     ORDER BY e.name ASC`,
    [m, y]
  )) || [];

  const ecrLines = rows.map(r => {
    const grossWages = Math.round(Number(r.gross_earnings || 0));
    const epfWages = Math.min(15000, Math.round(Number(r.basic_earned || 0)));
    const epsWages = epfWages;
    const edliWages = epfWages;
    const eeShare = Math.round(Number(r.pf_deduction || 0));
    const epsContrib = Math.round(epsWages * 0.0833);
    const erEpfShare = Math.max(0, eeShare - epsContrib);
    const ncpDays = Math.round(Number(r.lop_days || 0));
    const uan = (r.uan_no || 'UNASSIGNED_UAN').trim();
    const memberName = (r.employee_name || 'MEMBER').trim().toUpperCase();
    return {
      employee_id: r.employee_id,
      uan,
      memberName,
      grossWages,
      epfWages,
      epsWages,
      edliWages,
      eeShare,
      epsContrib,
      erEpfShare,
      ncpDays,
      ecrLine: `${uan}#~#${memberName}#~#${grossWages}#~#${epfWages}#~#${epsWages}#~#${edliWages}#~#${eeShare}#~#${epsContrib}#~#${erEpfShare}#~#${ncpDays}#~#0`
    };
  });

  return {
    month: m,
    year: y,
    count: ecrLines.length,
    ecrText: ecrLines.map(l => l.ecrLine).join('\n'),
    rows: ecrLines
  };
}

// ---------------------------------------------------------------------------
// 2. Full & Final (F&F) Settlement Engine
// ---------------------------------------------------------------------------
export async function calculateFnfSettlement(params, session) {
  const user = requireAuth(session);
  requirePermOrRole(user, session, ['fnf_approve', 'view_tax_compliance'], requirePayrollAuthorized);
  await initHrmsTables();
  const { employee_id, last_working_date } = unwrap(params);
  if (!employee_id) throw new Error('employee_id is required');

  const emp = await queryGet(`SELECT * FROM site_employees WHERE employee_id = ?`, [employee_id]);
  if (!emp) throw new Error('Employee not found');

  const lwd = last_working_date || emp.exit_date || emp.expected_exit_date || getISTToday();
  const exitYear = Number(lwd.slice(0, 4));
  const exitMonth = Number(lwd.slice(5, 7));
  const monthStart = `${lwd.slice(0, 7)}-01`;

  // Execute all independent F&F queries in parallel for fast settlement calculation
  const [struct, existingSlip, attRow, elRow, expRow, loanRow, saved] = await Promise.all([
    queryGet(`SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND is_current = 1`, [employee_id]),
    queryGet(`SELECT status FROM hrms_payslips WHERE employee_id = ? AND month = ? AND year = ?`, [employee_id, exitMonth, exitYear]),
    queryGet(
      `SELECT COALESCE(SUM(CASE WHEN status = 'present' THEN 1 WHEN status = 'half_day' THEN 0.5 ELSE 0 END), 0) as days
       FROM site_attendance_records WHERE employee_id = ? AND date >= ? AND date <= ?`,
      [employee_id, monthStart, lwd]
    ),
    queryGet(`SELECT balance FROM hrms_leave_balances WHERE employee_id = ? AND leave_type_code = 'EL' AND year = ?`, [employee_id, exitYear]),
    queryGet(`SELECT COALESCE(SUM(amount), 0) as total FROM hrms_expense_claims WHERE employee_id = ? AND status = 'approved' AND reimbursed_payslip_id IS NULL`, [employee_id]),
    queryGet(`SELECT COALESCE(SUM(remaining_amount), 0) as total FROM hrms_loans_advances WHERE employee_id = ? AND status = 'active' AND remaining_amount > 0`, [employee_id]),
    queryGet(`SELECT * FROM hrms_fnf_settlements WHERE employee_id = ?`, [employee_id])
  ]);

  const monthlyGross = Number(struct?.gross_salary || 0);
  const monthlyBasic = Number(struct?.basic_salary || 0);
  const dailyGross = monthlyGross / 30;
  const unpaidDays = existingSlip?.status !== 'published' ? Number(attRow?.days || 0) : 0;
  const unpaidSalaryAmount = Math.round(unpaidDays * dailyGross);
  const elDays = Math.max(0, Number(elRow?.balance || 0));
  const leaveEncashmentAmount = Math.round(elDays * (monthlyBasic / 30 || dailyGross));

  // Gratuity eligibility (>= 4.8 years / 5 years continuous service): (15 * lastBasic * years) / 26
  let serviceYears = 0;
  let gratuityAmount = 0;
  if (emp.joining_date) {
    const jd = new Date(`${emp.joining_date}T00:00:00Z`);
    const ld = new Date(`${lwd}T00:00:00Z`);
    serviceYears = Math.max(0, Math.round(((ld.getTime() - jd.getTime()) / (365.25 * 86400000)) * 100) / 100);
    if (serviceYears >= 4.8 && monthlyBasic > 0) {
      gratuityAmount = Math.round((15 * monthlyBasic * Math.round(serviceYears)) / 26);
    }
  }

  const approvedExpenseReimbursement = Math.round(Number(expRow?.total || 0));
  const loanRecoveryAmount = Math.round(Number(loanRow?.total || 0));

  // Notice shortfall calculation
  let noticeShortfallDays = 0;
  if (emp.resignation_date && emp.notice_period_days) {
    const resD = new Date(`${emp.resignation_date}T00:00:00Z`);
    const ld = new Date(`${lwd}T00:00:00Z`);
    const servedDays = Math.max(0, Math.round((ld.getTime() - resD.getTime()) / 86400000));
    noticeShortfallDays = Math.max(0, Number(emp.notice_period_days) - servedDays);
  }
  const noticeRecoveryAmount = Math.round(noticeShortfallDays * dailyGross);

  const grossPayable = unpaidSalaryAmount + leaveEncashmentAmount + gratuityAmount + approvedExpenseReimbursement;
  const totalRecoveries = noticeRecoveryAmount + loanRecoveryAmount;
  const netSettlementAmount = grossPayable - totalRecoveries;

  return {
    employee: emp,
    salaryStructure: struct || null,
    existing: saved || null,
    computed: {
      employee_id,
      resignation_date: emp.resignation_date || '',
      last_working_date: lwd,
      unpaid_days: unpaidDays,
      unpaid_salary_amount: unpaidSalaryAmount,
      leave_encashment_days: elDays,
      leave_encashment_amount: leaveEncashmentAmount,
      gratuity_years: serviceYears,
      gratuity_amount: gratuityAmount,
      bonus_or_other_earnings: 0,
      approved_expense_reimbursement: approvedExpenseReimbursement,
      notice_shortfall_days: noticeShortfallDays,
      notice_recovery_amount: noticeRecoveryAmount,
      loan_recovery_amount: loanRecoveryAmount,
      tds_on_fnf: 0,
      other_deductions: 0,
      gross_payable: grossPayable,
      total_recoveries: totalRecoveries,
      net_settlement_amount: netSettlementAmount
    }
  };
}

export async function listFnfSettlements(params, session) {
  const user = requirePayrollAuthorized(session);
  requireHrmsTabNotDenied(user, 'tax_compliance');
  await initHrmsTables();
  return (await queryAll(`
    SELECT f.*, e.name as employee_name, e.department, e.designation, e.joining_date, e.bank_name, e.bank_account_no, e.bank_ifsc
    FROM hrms_fnf_settlements f
    JOIN site_employees e ON e.employee_id = f.employee_id
    ORDER BY f.updated_at DESC
  `)) || [];
}

export async function saveFnfSettlement(params, session) {
  const user = requireAuth(session);
  requirePermOrRole(user, session, 'fnf_approve', requirePayrollAuthorized);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.employee_id) throw new Error('employee_id is required');

  const numFields = [
    ['unpaid_salary_amount', d.unpaid_salary_amount],
    ['leave_encashment_amount', d.leave_encashment_amount],
    ['gratuity_amount', d.gratuity_amount],
    ['bonus_or_other_earnings', d.bonus_or_other_earnings],
    ['approved_expense_reimbursement', d.approved_expense_reimbursement],
    ['notice_recovery_amount', d.notice_recovery_amount],
    ['loan_recovery_amount', d.loan_recovery_amount],
    ['tds_on_fnf', d.tds_on_fnf],
    ['other_deductions', d.other_deductions]
  ];
  for (const [field, rawVal] of numFields) {
    const val = Number(rawVal || 0);
    if (!Number.isFinite(val) || val < 0) {
      throw new Error(`VALIDATION: ${field} must be a non-negative finite number.`);
    }
  }
  const grossPayable = Math.round(
    Number(d.unpaid_salary_amount || 0) +
    Number(d.leave_encashment_amount || 0) +
    Number(d.gratuity_amount || 0) +
    Number(d.bonus_or_other_earnings || 0) +
    Number(d.approved_expense_reimbursement || 0)
  );
  const totalRecoveries = Math.round(
    Number(d.notice_recovery_amount || 0) +
    Number(d.loan_recovery_amount || 0) +
    Number(d.tds_on_fnf || 0) +
    Number(d.other_deductions || 0)
  );
  const netAmount = grossPayable - totalRecoveries;
  const status = d.action === 'mark_paid' ? 'paid' : (d.action === 'approve' ? 'approved' : (d.status || 'draft'));

  return withWriteTransaction(async () => {
    const existingFnf = await queryGet(
      `SELECT status FROM hrms_fnf_settlements WHERE employee_id = ?`,
      [d.employee_id]
    );
    if (existingFnf?.status === 'paid') {
      throw new Error('Paid F&F settlements cannot be modified.');
    }
    await queryRun(`
      INSERT INTO hrms_fnf_settlements (
        employee_id, resignation_date, last_working_date, unpaid_days, unpaid_salary_amount,
        leave_encashment_days, leave_encashment_amount, gratuity_years, gratuity_amount,
        bonus_or_other_earnings, approved_expense_reimbursement, notice_shortfall_days,
        notice_recovery_amount, loan_recovery_amount, tds_on_fnf, other_deductions,
        gross_payable, total_recoveries, net_settlement_amount, status, remarks,
        processed_by, approved_by, paid_date, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(employee_id) DO UPDATE SET
        resignation_date = excluded.resignation_date,
        last_working_date = excluded.last_working_date,
        unpaid_days = excluded.unpaid_days,
        unpaid_salary_amount = excluded.unpaid_salary_amount,
        leave_encashment_days = excluded.leave_encashment_days,
        leave_encashment_amount = excluded.leave_encashment_amount,
        gratuity_years = excluded.gratuity_years,
        gratuity_amount = excluded.gratuity_amount,
        bonus_or_other_earnings = excluded.bonus_or_other_earnings,
        approved_expense_reimbursement = excluded.approved_expense_reimbursement,
        notice_shortfall_days = excluded.notice_shortfall_days,
        notice_recovery_amount = excluded.notice_recovery_amount,
        loan_recovery_amount = excluded.loan_recovery_amount,
        tds_on_fnf = excluded.tds_on_fnf,
        other_deductions = excluded.other_deductions,
        gross_payable = excluded.gross_payable,
        total_recoveries = excluded.total_recoveries,
        net_settlement_amount = excluded.net_settlement_amount,
        status = excluded.status,
        remarks = excluded.remarks,
        processed_by = excluded.processed_by,
        approved_by = COALESCE(excluded.approved_by, hrms_fnf_settlements.approved_by),
        paid_date = COALESCE(excluded.paid_date, hrms_fnf_settlements.paid_date),
        updated_at = CURRENT_TIMESTAMP
    `, [
      d.employee_id, d.resignation_date || null, d.last_working_date || null,
      Number(d.unpaid_days || 0), Number(d.unpaid_salary_amount || 0),
      Number(d.leave_encashment_days || 0), Number(d.leave_encashment_amount || 0),
      Number(d.gratuity_years || 0), Number(d.gratuity_amount || 0),
      Number(d.bonus_or_other_earnings || 0), Number(d.approved_expense_reimbursement || 0),
      Number(d.notice_shortfall_days || 0), Number(d.notice_recovery_amount || 0),
      Number(d.loan_recovery_amount || 0), Number(d.tds_on_fnf || 0), Number(d.other_deductions || 0),
      grossPayable, totalRecoveries, netAmount, status, d.remarks || '',
      user.email, status === 'approved' || status === 'paid' ? user.email : null,
      status === 'paid' ? (d.paid_date || getISTToday()) : null
    ]);

    if (status === 'paid') {
      await queryRun(
        `UPDATE hrms_loans_advances SET status = 'completed', remaining_amount = 0 WHERE employee_id = ? AND status = 'active'`,
        [d.employee_id]
      );
      await queryRun(
        `UPDATE hrms_expense_claims SET status = 'reimbursed' WHERE employee_id = ? AND status = 'approved' AND reimbursed_payslip_id IS NULL`,
        [d.employee_id]
      );
    }

    await recordAuditLog(user, 'SAVE_FNF_SETTLEMENT', `F&F (${status}) for ${d.employee_id}: Net ₹${netAmount}`);
    return { success: true, status, gross_payable: grossPayable, total_recoveries: totalRecoveries, net_settlement_amount: netAmount };
  });
}

// ---------------------------------------------------------------------------
// 3. Monthly Leave Accrual, Year-End Carry-Forward & Multi-Level Approval Chains
// ---------------------------------------------------------------------------
export async function runLeaveAccrual(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const data = unwrap(params);
  const now = new Date();
  const month = Number(data.month || (now.getMonth() + 1));
  const year = Number(data.year || now.getFullYear());
  const mode = data.mode === 'year_end_carryforward' ? 'year_end_carryforward' : 'monthly_accrual';

  const employees = (await queryAll(`SELECT employee_id, name FROM site_employees WHERE status IN ('active', 'on_leave', 'on_notice')`)) || [];
  const leaveTypes = (await queryAll(`SELECT * FROM hrms_leave_types WHERE is_active = 1 AND is_paid = 1 AND default_quota_annual > 0`)) || [];

  let creditedCount = 0;
  let skippedCount = 0;

  return withWriteTransaction(async () => {
    for (const emp of employees) {
      for (const lt of leaveTypes) {
        if (mode === 'monthly_accrual') {
          const already = await queryGet(
            `SELECT id FROM hrms_leave_accrual_logs WHERE employee_id = ? AND leave_type_code = ? AND month = ? AND year = ? AND accrual_type = 'monthly'`,
            [emp.employee_id, lt.code, month, year]
          );
          if (already) {
            skippedCount++;
            continue;
          }
          const monthlyShare = Math.round((Number(lt.default_quota_annual) / 12) * 100) / 100;
          await queryRun(
            `INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance) VALUES (?, ?, ?, 0, 0)`,
            [emp.employee_id, lt.code, year]
          );
          await queryRun(
            `UPDATE hrms_leave_balances SET total_allocated = total_allocated + ?, balance = balance + ?, updated_at = CURRENT_TIMESTAMP
             WHERE employee_id = ? AND leave_type_code = ? AND year = ?`,
            [monthlyShare, monthlyShare, emp.employee_id, lt.code, year]
          );
          await queryRun(
            `INSERT INTO hrms_leave_accrual_logs (employee_id, leave_type_code, month, year, accrual_type, days_credited, executed_by)
             VALUES (?, ?, ?, ?, 'monthly', ?, ?)`,
            [emp.employee_id, lt.code, month, year, monthlyShare, user.email]
          );
          creditedCount++;
        } else {
          // Year-end carry forward from (year) into (year + 1)
          const nextYear = year + 1;
          const already = await queryGet(
            `SELECT id FROM hrms_leave_accrual_logs WHERE employee_id = ? AND leave_type_code = ? AND month = 12 AND year = ? AND accrual_type = 'carryforward'`,
            [emp.employee_id, lt.code, year]
          );
          if (already) {
            skippedCount++;
            continue;
          }
          const curBal = await queryGet(
            `SELECT balance FROM hrms_leave_balances WHERE employee_id = ? AND leave_type_code = ? AND year = ?`,
            [emp.employee_id, lt.code, year]
          );
          const carryAmt = Math.min(Math.max(0, Number(curBal?.balance || 0)), Number(lt.carry_forward_max || 0));
          await queryRun(
            `INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance) VALUES (?, ?, ?, 0, 0)`,
            [emp.employee_id, lt.code, nextYear]
          );
          if (carryAmt > 0) {
            await queryRun(
              `UPDATE hrms_leave_balances SET carried_forward = carried_forward + ?, total_allocated = total_allocated + ?, balance = balance + ?
               WHERE employee_id = ? AND leave_type_code = ? AND year = ?`,
              [carryAmt, carryAmt, carryAmt, emp.employee_id, lt.code, nextYear]
            );
          }
          await queryRun(
            `INSERT INTO hrms_leave_accrual_logs (employee_id, leave_type_code, month, year, accrual_type, days_credited, executed_by)
             VALUES (?, ?, 12, ?, 'carryforward', ?, ?)`,
            [emp.employee_id, lt.code, year, carryAmt, user.email]
          );
          creditedCount++;
        }
      }
    }

    await recordAuditLog(user, 'RUN_LEAVE_ACCRUAL', `Executed ${mode} for ${month}/${year}: ${creditedCount} updated, ${skippedCount} skipped`);
    return { success: true, mode, month, year, creditedCount, skippedCount };
  });
}

export async function getLeaveAccrualLogs(params, session) {
  requireHRAuthorized(session);
  await initHrmsTables();
  const { limit = 50 } = unwrap(params);
  return (await queryAll(
    `SELECT l.*, e.name as employee_name FROM hrms_leave_accrual_logs l
     LEFT JOIN site_employees e ON e.employee_id = l.employee_id
     ORDER BY l.created_at DESC LIMIT ?`,
    [Number(limit)]
  )) || [];
}

export async function getApprovalChains(params, session) {
  requireAuth(session);
  await initHrmsTables();
  return (await queryAll(`SELECT * FROM hrms_approval_chains ORDER BY entity_type ASC`)) || [];
}

export async function saveApprovalChain(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.entity_type || !['leave', 'expense', 'comp_off'].includes(d.entity_type)) {
    throw new Error('entity_type must be leave, expense, or comp_off');
  }
  await queryRun(`
    INSERT INTO hrms_approval_chains (entity_type, requires_l2, l1_role, l2_role, min_days_for_l2, min_amount_for_l2, is_active, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(entity_type) DO UPDATE SET
      requires_l2 = excluded.requires_l2,
      l1_role = excluded.l1_role,
      l2_role = excluded.l2_role,
      min_days_for_l2 = excluded.min_days_for_l2,
      min_amount_for_l2 = excluded.min_amount_for_l2,
      is_active = excluded.is_active,
      updated_by = excluded.updated_by,
      updated_at = CURRENT_TIMESTAMP
  `, [
    d.entity_type,
    d.requires_l2 ? 1 : 0,
    d.l1_role || 'reporting_manager',
    d.l2_role || 'hr_admin',
    Number(d.min_days_for_l2 || 0),
    Number(d.min_amount_for_l2 || 0),
    d.is_active === 0 ? 0 : 1,
    user.email
  ]);
  await recordAuditLog(user, 'SAVE_APPROVAL_CHAIN', `Updated ${d.entity_type} approval chain (L2: ${Boolean(d.requires_l2)})`);
  return { success: true };
}

// ---------------------------------------------------------------------------
// 4. Performance Management System (Appraisal Cycles, Goals/OKRs & Reviews)
// ---------------------------------------------------------------------------
export async function listAppraisalCycles(params, session) {
  requireAuth(session);
  await initHrmsTables();
  return (await queryAll(`SELECT * FROM hrms_appraisal_cycles ORDER BY start_date DESC, id DESC`)) || [];
}

export async function saveAppraisalCycle(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.title || !d.start_date || !d.end_date) {
    throw new Error('Cycle title, start_date and end_date are required');
  }
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRe.test(String(d.start_date)) || !dateRe.test(String(d.end_date))) {
    throw new Error('VALIDATION: start_date and end_date must be YYYY-MM-DD');
  }
  if (String(d.start_date) > String(d.end_date)) {
    throw new Error('VALIDATION: Appraisal cycle start_date cannot be after end_date');
  }
  const fy = d.fiscal_year || getFiscalYearForMonth(new Date().getMonth() + 1, new Date().getFullYear());
  if (d.id) {
    await queryRun(
      `UPDATE hrms_appraisal_cycles SET title = ?, fiscal_year = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?`,
      [d.title.trim(), fy, d.start_date, d.end_date, d.status || 'active', d.id]
    );
    return { success: true, id: d.id };
  }
  const res = await queryRun(
    `INSERT INTO hrms_appraisal_cycles (title, fiscal_year, start_date, end_date, status, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
    [d.title.trim(), fy, d.start_date, d.end_date, d.status || 'active', user.email]
  );
  await recordAuditLog(user, 'CREATE_APPRAISAL_CYCLE', `Created PMS cycle: ${d.title}`);
  return { success: true, id: res.lastInsertRowid };
}

export async function listGoals(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'pms');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user);

  let sql = `
    SELECT g.*, e.name as employee_name, e.department, e.designation, e.reporting_manager,
           c.title as cycle_title,
           COALESCE(ab.name, g.assigned_by, g.created_by) as assigned_by_name
    FROM hrms_goals g
    JOIN site_employees e ON e.employee_id = g.employee_id
    LEFT JOIN hrms_appraisal_cycles c ON c.id = g.cycle_id
    LEFT JOIN site_employees ab ON ab.employee_id = g.assigned_by
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [user.email, user.email]
    );
    sql += ` AND (g.employee_id = ? OR LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?)))`;
    args.push(emp?.employee_id ?? '', user.email);
  }
  if (f.employee_id) {
    sql += ` AND g.employee_id = ?`;
    args.push(f.employee_id);
  }
  if (f.cycle_id) {
    sql += ` AND g.cycle_id = ?`;
    args.push(Number(f.cycle_id));
  }
  sql += ` ORDER BY g.updated_at DESC, g.id DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function saveGoal(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.title?.trim()) throw new Error('Goal title is required');
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);

  if (d.id) {
    const existing = await queryGet(`SELECT * FROM hrms_goals WHERE id = ?`, [d.id]);
    if (!existing) throw new Error('Goal not found');
    await requireOwnLeaveRecord(existing.employee_id, user);
    await queryRun(`
      UPDATE hrms_goals SET
        title = ?, description = ?, metric_target = ?, weightage = ?, progress_pct = ?,
        self_rating = ?, manager_rating = ?, status = ?, due_date = ?, assigned_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      d.title.trim(), d.description || '', d.metric_target || '',
      Number(d.weightage ?? existing.weightage ?? 25),
      Math.min(100, Math.max(0, Number(d.progress_pct ?? existing.progress_pct ?? 0))),
      d.self_rating != null && d.self_rating !== '' ? Number(d.self_rating) : existing.self_rating,
      d.manager_rating != null && d.manager_rating !== '' ? Number(d.manager_rating) : existing.manager_rating,
      d.status || existing.status || 'in_progress',
      d.due_date || existing.due_date || null,
      d.assigned_by || existing.assigned_by || user.email,
      d.id
    ]);
    return { success: true, id: d.id };
  }

  const assignedByVal = d.assigned_by || user.email;
  const dueDateVal = d.due_date || null;
  const res = await queryRun(`
    INSERT INTO hrms_goals (cycle_id, employee_id, title, description, metric_target, weightage, progress_pct, status, due_date, assigned_by, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    d.cycle_id ? Number(d.cycle_id) : null,
    employeeId,
    d.title.trim(),
    d.description || '',
    d.metric_target || '',
    Number(d.weightage || 25),
    Math.min(100, Math.max(0, Number(d.progress_pct || 0))),
    d.status || 'in_progress',
    dueDateVal,
    assignedByVal,
    user.email
  ]);

  // Notify assignee about new Goal / Task
  try {
    const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [employeeId]);
    if (emp?.notify_email) {
      await createNotification({
        recipientEmail: emp.notify_email,
        type: 'goal_assigned',
        title: `New Goal Assigned: ${d.title.trim()}`,
        body: `${d.metric_target ? `Target: ${d.metric_target}` : 'New KRA/Goal assigned'}${dueDateVal ? ` · Due: ${dueDateVal}` : ''}`,
        recordType: 'Goal',
        recordId: String(res?.lastInsertRowid || employeeId),
        actorName: user.name || user.email,
        actorEmail: user.email
      });
    }
  } catch {}

  return { success: true, id: res.lastInsertRowid };
}

export async function listAppraisals(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'pms');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user);

  let sql = `
    SELECT a.*, e.name as employee_name, e.department, e.designation, e.reporting_manager,
           c.title as cycle_title, c.fiscal_year,
           s.gross_salary as current_gross
    FROM hrms_appraisals a
    JOIN site_employees e ON e.employee_id = a.employee_id
    JOIN hrms_appraisal_cycles c ON c.id = a.cycle_id
    LEFT JOIN hrms_salary_structures s ON s.employee_id = a.employee_id AND s.is_current = 1
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [user.email, user.email]
    );
    sql += ` AND (a.employee_id = ? OR LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?)))`;
    args.push(emp?.employee_id ?? '', user.email);
  }
  if (f.cycle_id) {
    sql += ` AND a.cycle_id = ?`;
    args.push(Number(f.cycle_id));
  }
  if (f.employee_id) {
    sql += ` AND a.employee_id = ?`;
    args.push(f.employee_id);
  }
  sql += ` ORDER BY a.updated_at DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function submitAppraisalReview(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.cycle_id) throw new Error('cycle_id is required');
  const stage = d.stage || 'self';
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);

  await queryRun(
    `INSERT OR IGNORE INTO hrms_appraisals (cycle_id, employee_id, status) VALUES (?, ?, 'pending_self')`,
    [Number(d.cycle_id), employeeId]
  );

  if (stage === 'self') {
    await queryRun(`
      UPDATE hrms_appraisals SET
        self_summary = ?, self_rating = ?, self_submitted_at = CURRENT_TIMESTAMP,
        status = 'self_submitted', updated_at = CURRENT_TIMESTAMP
      WHERE cycle_id = ? AND employee_id = ?
    `, [d.self_summary || '', Number(d.self_rating || 0), Number(d.cycle_id), employeeId]);
  } else if (stage === 'manager') {
    await requireApproverAccess(employeeId, user);
    await queryRun(`
      UPDATE hrms_appraisals SET
        manager_feedback = ?, manager_rating = ?, recommended_hike_pct = ?,
        manager_reviewed_by = ?, manager_reviewed_at = CURRENT_TIMESTAMP,
        status = 'manager_reviewed', updated_at = CURRENT_TIMESTAMP
      WHERE cycle_id = ? AND employee_id = ?
    `, [d.manager_feedback || '', Number(d.manager_rating || 0), Number(d.recommended_hike_pct || 0), user.email, Number(d.cycle_id), employeeId]);
  } else if (stage === 'hr') {
    requireHRAuthorized(session);
    await queryRun(`
      UPDATE hrms_appraisals SET
        final_rating = ?, final_hike_pct = ?, hr_remarks = ?,
        status = 'finalized', updated_at = CURRENT_TIMESTAMP
      WHERE cycle_id = ? AND employee_id = ?
    `, [Number(d.final_rating || 0), Number(d.final_hike_pct || 0), d.hr_remarks || '', Number(d.cycle_id), employeeId]);
  } else {
    throw new Error('Invalid appraisal stage');
  }

  await recordAuditLog(user, 'PMS_APPRAISAL_UPDATE', `Appraisal ${stage} updated for ${employeeId} (cycle ${d.cycle_id})`);
  return { success: true };
}

export async function applyAppraisalIncrement(params, session) {
  const user = requireAuth(session);
  requirePermOrRole(user, session, 'pms_approve', requirePayrollAuthorized);
  await initHrmsTables();
  const { appraisal_id, effective_from } = unwrap(params);
  if (!appraisal_id) throw new Error('appraisal_id is required');

  const apr = await queryGet(`SELECT * FROM hrms_appraisals WHERE id = ?`, [appraisal_id]);
  if (!apr) throw new Error('Appraisal record not found');
  if (apr.increment_applied) throw new Error('Increment has already been applied for this appraisal');
  const hikePct = Number(apr.final_hike_pct || apr.recommended_hike_pct || 0);
  if (hikePct <= 0) throw new Error('Hike percentage must be greater than 0%');

  const struct = await queryGet(`SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND is_current = 1`, [apr.employee_id]);
  if (!struct) throw new Error('Configure an initial salary structure before applying appraisal increment');

  const mult = 1 + hikePct / 100;
  const r = v => Math.round(Number(v || 0) * mult);
  const basic = r(struct.basic_salary);
  const hra = r(struct.hra);
  const conv = r(struct.conveyance);
  const spec = r(struct.special_allowance);
  const med = r(struct.medical_allowance);
  const otherA = r(struct.other_allowances);
  const gross = basic + hra + conv + spec + med + otherA;
  const totalDed = Number(struct.pf_employee || 0) + Number(struct.esic_employee || 0) + Number(struct.professional_tax || 0) + Number(struct.tds_deduction || 0) + Number(struct.other_deductions || 0);
  const net = Math.max(0, gross - totalDed);
  const effFrom = effective_from || getISTToday();

  return withWriteTransaction(async () => {
    const existingFnf = await queryGet(
      `SELECT status FROM hrms_fnf_settlements WHERE employee_id = ?`,
      [apr.employee_id]
    );
    if (existingFnf?.status === 'paid') {
      throw new Error('Paid F&F settlements cannot be modified.');
    }
    await queryRun(`UPDATE hrms_salary_structures SET is_current = 0, effective_to = COALESCE(effective_to, ?) WHERE id = ?`, [effFrom, struct.id]);
    await queryRun(`
      INSERT INTO hrms_salary_structures (
        employee_id, effective_from, is_current, basic_salary, hra, conveyance, special_allowance,
        medical_allowance, other_allowances, pf_employee, esic_employee, professional_tax, tds_deduction, other_deductions,
        gross_salary, total_deductions, net_salary, ctc_monthly, revision_reason, created_by
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      apr.employee_id, effFrom, basic, hra, conv, spec, med, otherA,
      struct.pf_employee, struct.esic_employee, struct.professional_tax, struct.tds_deduction, struct.other_deductions,
      gross, totalDed, net, gross, `PMS Appraisal Increment (+${hikePct}%)`, user.email
    ]);
    await queryRun(`UPDATE hrms_appraisals SET increment_applied = 1, status = 'finalized', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [appraisal_id]);
    await recordAuditLog(user, 'APPLY_PMS_INCREMENT', `Applied +${hikePct}% increment for ${apr.employee_id}: New Gross ₹${gross}`);
    return { success: true, hike_pct: hikePct, gross_salary: gross, net_salary: net };
  });
}

// ---------------------------------------------------------------------------
// 5. Employee Expense Claims, Multi-Item Reports, Policies & Salary Loans/Advances
// ---------------------------------------------------------------------------
function makeClaimNo(prefix = 'EXP') {
  const yr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).getUTCFullYear();
  const rnd = Math.floor(1000 + Math.random() * 9000);
  const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${prefix}-${yr}-${rnd}${tag}`;
}

async function logExpenseAudit(claimId, action, fromStatus, toStatus, user, remarks = '', meta = null) {
  try {
    await queryRun(
      `INSERT INTO hrms_expense_audit_log (claim_id, action, from_status, to_status, actor_email, actor_name, remarks, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [claimId, action, fromStatus || null, toStatus || null, user?.email || 'system', user?.name || user?.email || 'System', remarks || '', meta ? JSON.stringify(meta) : null]
    );
  } catch {}
}

async function evaluateExpenseFlags({ employeeId, expenseDate, categoryName, amount, hasReceipt, billNumber, excludeClaimId = null }) {
  const flags = [];
  let catRow = null;
  try {
    catRow = await queryGet(
      `SELECT * FROM hrms_expense_categories WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_active = 1 LIMIT 1`,
      [categoryName]
    );
  } catch {}

  if (catRow) {
    if (Number(catRow.receipt_required_above || 0) > 0 && amount >= Number(catRow.receipt_required_above) && !hasReceipt) {
      flags.push(`Missing receipt (required >= ₹${Number(catRow.receipt_required_above).toLocaleString('en-IN')})`);
    }
    if (Number(catRow.daily_limit || 0) > 0) {
      const dailyRow = await queryGet(
        `SELECT COALESCE(SUM(amount), 0) as total FROM hrms_expense_claims
         WHERE employee_id = ? AND expense_date = ? AND LOWER(TRIM(category)) = LOWER(TRIM(?))
           AND status NOT IN ('rejected', 'draft') ${excludeClaimId ? 'AND id != ?' : ''}`,
        excludeClaimId ? [employeeId, expenseDate, categoryName, excludeClaimId] : [employeeId, expenseDate, categoryName]
      ).catch(() => null);
      const projected = Number(dailyRow?.total || 0) + amount;
      if (projected > Number(catRow.daily_limit)) {
        flags.push(`Over daily limit (₹${projected.toLocaleString('en-IN')} > ₹${Number(catRow.daily_limit).toLocaleString('en-IN')})`);
      }
    }
    if (Number(catRow.monthly_limit || 0) > 0 && String(expenseDate || '').length >= 7) {
      const monthPrefix = `${String(expenseDate).slice(0, 7)}%`;
      const monthRow = await queryGet(
        `SELECT COALESCE(SUM(amount), 0) as total FROM hrms_expense_claims
         WHERE employee_id = ? AND expense_date LIKE ? AND LOWER(TRIM(category)) = LOWER(TRIM(?))
           AND status NOT IN ('rejected', 'draft') ${excludeClaimId ? 'AND id != ?' : ''}`,
        excludeClaimId ? [employeeId, monthPrefix, categoryName, excludeClaimId] : [employeeId, monthPrefix, categoryName]
      ).catch(() => null);
      const projected = Number(monthRow?.total || 0) + amount;
      if (projected > Number(catRow.monthly_limit)) {
        flags.push(`Over monthly limit (₹${projected.toLocaleString('en-IN')} > ₹${Number(catRow.monthly_limit).toLocaleString('en-IN')})`);
      }
    }
    if (Number(catRow.require_project || 0) === 1) {
      // checked by caller when project is missing
    }
  }

  let isDuplicate = 0;
  try {
    const dupRow = await queryGet(
      `SELECT id FROM hrms_expense_claims
       WHERE employee_id = ? AND expense_date = ? AND ABS(amount - ?) < 0.01
         AND LOWER(TRIM(category)) = LOWER(TRIM(?)) AND status != 'rejected'
         ${excludeClaimId ? 'AND id != ?' : ''} LIMIT 1`,
      excludeClaimId ? [employeeId, expenseDate, amount, categoryName, excludeClaimId] : [employeeId, expenseDate, amount, categoryName]
    );
    if (dupRow?.id) {
      isDuplicate = 1;
      flags.push(`Potential duplicate of claim #${dupRow.id}`);
    } else if (billNumber && String(billNumber).trim()) {
      const billDup = await queryGet(
        `SELECT id FROM hrms_expense_claims
         WHERE employee_id = ? AND LOWER(TRIM(COALESCE(bill_number, ''))) = LOWER(TRIM(?))
           AND status != 'rejected' ${excludeClaimId ? 'AND id != ?' : ''} LIMIT 1`,
        excludeClaimId ? [employeeId, billNumber, excludeClaimId] : [employeeId, billNumber]
      );
      if (billDup?.id) {
        isDuplicate = 1;
        flags.push(`Duplicate bill #${String(billNumber).trim()} (claim #${billDup.id})`);
      }
    }
  } catch {}

  return { policyFlag: flags.join(' • ') || null, isDuplicate, catRow };
}

export async function listExpenseCategories(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const f = unwrap(params);
  const sql = f.include_inactive
    ? `SELECT * FROM hrms_expense_categories ORDER BY is_active DESC, name ASC`
    : `SELECT * FROM hrms_expense_categories WHERE is_active = 1 ORDER BY name ASC`;
  return (await queryAll(sql)) || [];
}

export async function saveExpenseCategory(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const d = unwrap(params);
  const name = String(d.name || '').trim();
  const code = String(d.code || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')).trim();
  if (!name || !code) throw new Error('Category name and code are required');

  const vals = [
    code,
    name,
    Math.max(0, Number(d.daily_limit || 0)),
    Math.max(0, Number(d.monthly_limit || 0)),
    Math.max(0, Number(d.receipt_required_above || 0)),
    d.is_mileage ? 1 : 0,
    Math.max(0, Number(d.mileage_rate || 0)),
    d.require_project ? 1 : 0,
    String(d.tally_ledger || '').trim() || null,
    d.is_active === false || d.is_active === 0 ? 0 : 1
  ];

  if (d.id) {
    await queryRun(
      `UPDATE hrms_expense_categories
       SET code = ?, name = ?, daily_limit = ?, monthly_limit = ?, receipt_required_above = ?,
           is_mileage = ?, mileage_rate = ?, require_project = ?, tally_ledger = ?, is_active = ?
       WHERE id = ?`,
      [...vals, Number(d.id)]
    );
  } else {
    await queryRun(
      `INSERT INTO hrms_expense_categories (code, name, daily_limit, monthly_limit, receipt_required_above, is_mileage, mileage_rate, require_project, tally_ledger, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         name = excluded.name, daily_limit = excluded.daily_limit, monthly_limit = excluded.monthly_limit,
         receipt_required_above = excluded.receipt_required_above, is_mileage = excluded.is_mileage,
         mileage_rate = excluded.mileage_rate, require_project = excluded.require_project,
         tally_ledger = excluded.tally_ledger, is_active = excluded.is_active`,
      vals
    );
  }
  await recordAuditLog(user, 'SAVE_EXPENSE_CATEGORY', `Saved expense category ${name} (${code})`);
  return { success: true, code };
}

export async function listExpenseClaims(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'expenses_loans');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user) || isPayrollAuthorized(user);

  let sql = `
    SELECT c.*, e.name as employee_name, e.department, e.designation, e.reporting_manager,
           r.report_no, r.title as report_title,
           cat.tally_ledger
    FROM hrms_expense_claims c
    JOIN site_employees e ON e.employee_id = c.employee_id
    LEFT JOIN hrms_expense_reports r ON r.id = c.report_id
    LEFT JOIN hrms_expense_categories cat ON LOWER(TRIM(cat.name)) = LOWER(TRIM(c.category))
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))`,
      [user.email, user.email]
    );
    sql += ` AND (c.employee_id = ? OR (c.status != 'draft' AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))))`;
    args.push(emp?.employee_id ?? '', user.email);
  }
  if (f.employee_id) {
    sql += ` AND c.employee_id = ?`;
    args.push(f.employee_id);
  }
  if (f.status && f.status !== 'all') {
    sql += ` AND c.status = ?`;
    args.push(f.status);
  }
  if (f.category && f.category !== 'all') {
    sql += ` AND LOWER(TRIM(c.category)) = LOWER(TRIM(?))`;
    args.push(f.category);
  }
  if (f.project && f.project !== 'all') {
    sql += ` AND LOWER(TRIM(COALESCE(c.project, ''))) = LOWER(TRIM(?))`;
    args.push(f.project);
  }
  if (f.report_id) {
    sql += ` AND c.report_id = ?`;
    args.push(Number(f.report_id));
  }
  if (f.flagged_only) {
    sql += ` AND (COALESCE(c.is_duplicate_flag, 0) = 1 OR NULLIF(TRIM(COALESCE(c.policy_flag, '')), '') IS NOT NULL)`;
  }
  if (f.date_from) {
    sql += ` AND c.expense_date >= ?`;
    args.push(f.date_from);
  }
  if (f.date_to) {
    sql += ` AND c.expense_date <= ?`;
    args.push(f.date_to);
  }
  if (f.search && String(f.search).trim()) {
    const q = `%${String(f.search).trim().toLowerCase()}%`;
    sql += ` AND (LOWER(COALESCE(c.description, '')) LIKE ? OR LOWER(COALESCE(c.claim_no, '')) LIKE ? OR LOWER(COALESCE(c.bill_number, '')) LIKE ? OR LOWER(COALESCE(c.vendor_name, '')) LIKE ? OR LOWER(COALESCE(e.name, '')) LIKE ? OR LOWER(COALESCE(r.title, '')) LIKE ?)`;
    args.push(q, q, q, q, q, q);
  }
  const limit = Math.min(500, Math.max(1, Number(f.limit || 200)));
  const offset = Math.max(0, Number(f.offset || 0));
  sql += ` ORDER BY CASE WHEN c.status = 'pending' THEN 0 WHEN c.status = 'sent_back' THEN 1 WHEN c.status = 'draft' THEN 2 WHEN c.status = 'approved' THEN 3 ELSE 4 END, c.created_at DESC LIMIT ? OFFSET ?`;
  args.push(limit, offset);
  return (await queryAll(sql, args)) || [];
}

export async function listExpenseReports(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'expenses_loans');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user) || isPayrollAuthorized(user);

  let sql = `
    SELECT r.*, e.name as employee_name, e.department, e.reporting_manager,
           COUNT(c.id) as item_count,
           SUM(CASE WHEN c.status = 'approved' THEN 1 ELSE 0 END) as approved_count,
           SUM(CASE WHEN c.status = 'reimbursed' THEN 1 ELSE 0 END) as reimbursed_count,
           SUM(CASE WHEN c.status = 'pending' THEN 1 ELSE 0 END) as pending_count,
           SUM(CASE WHEN c.status = 'rejected' THEN 1 ELSE 0 END) as rejected_count,
           COALESCE(SUM(c.amount), r.total_amount, 0) as computed_total
    FROM hrms_expense_reports r
    JOIN site_employees e ON e.employee_id = r.employee_id
    LEFT JOIN hrms_expense_claims c ON c.report_id = r.id
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))`,
      [user.email, user.email]
    );
    sql += ` AND (r.employee_id = ? OR (r.status != 'draft' AND LOWER(TRIM(COALESCE(e.reporting_manager, ''))) = LOWER(TRIM(?))))`;
    args.push(emp?.employee_id ?? '', user.email);
  }
  if (f.employee_id) {
    sql += ` AND r.employee_id = ?`;
    args.push(f.employee_id);
  }
  sql += ` GROUP BY r.id ORDER BY r.created_at DESC LIMIT 200`;
  return (await queryAll(sql, args)) || [];
}

export async function submitExpenseClaim(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);
  const mileageKm = Math.max(0, Number(d.mileage_km || 0));
  const mileageRate = Math.max(0, Number(d.mileage_rate || 0));
  const amount = Number(d.amount || (mileageKm > 0 && mileageRate > 0 ? Math.round(mileageKm * mileageRate * 100) / 100 : 0));
  if (!d.expense_date || !d.category || !d.description?.trim() || amount <= 0) {
    throw new Error('Expense date, category, positive amount, and description are required');
  }

  let receiptUrl = d.receipt_url || null;
  let receiptName = d.fileName || d.receipt_name || null;
  if (d.fileData && d.fileName) {
    const uploaded = await uploadAttachment({
      entityType: 'hrms_expense',
      entityId: employeeId,
      fileName: d.fileName,
      fileType: d.fileType || 'application/pdf',
      fileSize: d.fileSize || Math.ceil(String(d.fileData).length * 0.75),
      fileData: d.fileData
    }, user);
    receiptUrl = uploaded.url;
  }

  const empMeta = await queryGet(
    `SELECT name, reporting_manager,
            (SELECT project FROM site_project_allocations WHERE employee_id = site_employees.employee_id AND is_primary = 1 AND status = 'active' LIMIT 1) as primary_project,
            (SELECT requires_l2 FROM hrms_approval_chains WHERE entity_type = 'expense' AND is_active = 1 LIMIT 1) as chain_l2,
            (SELECT min_amount_for_l2 FROM hrms_approval_chains WHERE entity_type = 'expense' AND is_active = 1 LIMIT 1) as chain_min_amt
     FROM site_employees WHERE employee_id = ?`,
    [employeeId]
  );

  const claimStatus = d.status === 'draft' ? 'draft' : 'pending';
  const payoutChannel = d.payout_channel === 'payroll' ? 'payroll' : 'direct_bank';
  const project = String(d.project || empMeta?.primary_project || 'General Project').trim();
  const claimNo = makeClaimNo('EXP');

  const { policyFlag, isDuplicate } = await evaluateExpenseFlags({
    employeeId,
    expenseDate: d.expense_date,
    categoryName: d.category,
    amount,
    hasReceipt: Boolean(receiptUrl),
    billNumber: d.bill_number
  });

  const needsL2 = Boolean(empMeta?.chain_l2) && Boolean(empMeta?.reporting_manager) && amount >= Number(empMeta?.chain_min_amt || 0);
  const res = await queryRun(`
    INSERT INTO hrms_expense_claims (
      employee_id, claim_no, report_id, project, expense_date, category, amount, description,
      bill_number, vendor_name, gst_amount, mileage_km, mileage_rate,
      payout_channel, receipt_url, receipt_name,
      policy_flag, is_duplicate_flag,
      status, current_level, max_level, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP)
  `, [
    employeeId,
    claimNo,
    d.report_id ? Number(d.report_id) : null,
    project,
    d.expense_date,
    d.category,
    amount,
    d.description.trim(),
    String(d.bill_number || '').trim() || null,
    String(d.vendor_name || '').trim() || null,
    Math.max(0, Number(d.gst_amount || 0)),
    mileageKm,
    mileageRate,
    payoutChannel,
    receiptUrl,
    receiptName,
    policyFlag,
    isDuplicate,
    claimStatus,
    needsL2 ? 2 : 1
  ]);

  await logExpenseAudit(
    res.lastInsertRowid,
    claimStatus === 'draft' ? 'draft_created' : 'submitted',
    null,
    claimStatus,
    user,
    d.description.trim(),
    policyFlag ? { policyFlag, isDuplicate } : null
  );

  if (claimStatus === 'pending' && empMeta?.reporting_manager) {
    try {
      await createNotification({
        recipientEmail: empMeta.reporting_manager,
        type: 'approval_needed',
        title: `Expense Claim Approval: ${empMeta.name || employeeId}`,
        body: `₹${amount.toLocaleString('en-IN')} (${d.category}) claimed for ${d.expense_date}${policyFlag ? ' • Flagged' : ''}`,
        recordType: 'Expense Claim',
        recordId: String(res.lastInsertRowid),
        actorEmail: user.email
      });
    } catch {}
  }

  await recordAuditLog(user, 'SUBMIT_EXPENSE_CLAIM', `Expense ${claimNo} ₹${amount} (${d.category}) [${claimStatus}] for ${employeeId}`);
  return { success: true, id: res.lastInsertRowid, claim_no: claimNo, receipt_url: receiptUrl, policy_flag: policyFlag, is_duplicate_flag: isDuplicate };
}

export async function submitExpenseReport(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);
  const items = Array.isArray(d.items) ? d.items : [];
  if (!String(d.title || '').trim() || items.length === 0) {
    throw new Error('Report title and at least one expense item are required');
  }
  if (items.length > 25) {
    throw new Error('Maximum 25 items allowed per expense report');
  }

  const reportNo = makeClaimNo('EREP');
  const status = d.status === 'draft' ? 'draft' : 'pending';
  const totalAmount = items.reduce((sum, it) => sum + Number(it.amount || 0), 0);
  const dates = items.map(it => it.expense_date).filter(Boolean).sort();

  const repRes = await queryRun(
    `INSERT INTO hrms_expense_reports (report_no, employee_id, title, project, period_from, period_to, total_amount, status, submitted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      reportNo,
      employeeId,
      String(d.title).trim(),
      String(d.project || 'General Project').trim(),
      d.period_from || dates[0] || getISTToday(),
      d.period_to || dates[dates.length - 1] || getISTToday(),
      Math.round(totalAmount * 100) / 100,
      status,
      status === 'pending' ? new Date().toISOString() : null
    ]
  );
  const reportId = repRes.lastInsertRowid;

  const created = [];
  for (const item of items) {
    const r = await submitExpenseClaim({
      ...item,
      employee_id: employeeId,
      report_id: reportId,
      project: item.project || d.project || 'General Project',
      payout_channel: item.payout_channel || d.payout_channel || 'direct_bank',
      status
    }, session);
    created.push(r);
  }

  await recordAuditLog(user, 'SUBMIT_EXPENSE_REPORT', `Expense report ${reportNo} (${items.length} items, ₹${totalAmount}) [${status}] for ${employeeId}`);
  return { success: true, report_id: reportId, report_no: reportNo, items: created, total_amount: totalAmount };
}

export async function updateExpenseClaim(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.claim_id) throw new Error('claim_id is required');
  const claim = await queryGet(`SELECT * FROM hrms_expense_claims WHERE id = ?`, [d.claim_id]);
  if (!claim) throw new Error('Expense claim not found');

  const isHR = isHRAuthorized(user);
  const emp = await queryGet(
    `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) LIMIT 1`,
    [user.email, user.email]
  );
  const isOwner = emp && emp.employee_id === claim.employee_id;
  if (!isHR && !isOwner) {
    throw new Error('AUTH: Only HR/Admin or the submitting employee can edit this expense claim');
  }
  if (!isHR && !['draft', 'sent_back', 'pending'].includes(claim.status)) {
    throw new Error(`Cannot edit claim in "${claim.status}" status`);
  }
  if (claim.status === 'reimbursed') {
    throw new Error('Reimbursed expense claims cannot be edited');
  }

  const mileageKm = d.mileage_km !== undefined ? Math.max(0, Number(d.mileage_km || 0)) : Number(claim.mileage_km || 0);
  const mileageRate = d.mileage_rate !== undefined ? Math.max(0, Number(d.mileage_rate || 0)) : Number(claim.mileage_rate || 0);
  const amount = d.amount !== undefined ? Number(d.amount) : Number(claim.amount);
  const expenseDate = d.expense_date || claim.expense_date;
  const category = d.category || claim.category;
  const description = d.description !== undefined ? String(d.description).trim() : claim.description;
  const project = d.project !== undefined ? String(d.project || 'General Project').trim() : claim.project;
  const billNumber = d.bill_number !== undefined ? (String(d.bill_number || '').trim() || null) : claim.bill_number;
  const vendorName = d.vendor_name !== undefined ? (String(d.vendor_name || '').trim() || null) : claim.vendor_name;
  const gstAmount = d.gst_amount !== undefined ? Math.max(0, Number(d.gst_amount || 0)) : Number(claim.gst_amount || 0);
  const payoutChannel = d.payout_channel ? (d.payout_channel === 'payroll' ? 'payroll' : 'direct_bank') : (claim.payout_channel || 'direct_bank');

  if (!expenseDate || !category || !description || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('Valid date, category, positive amount, and description are required');
  }

  let receiptUrl = claim.receipt_url;
  let receiptName = claim.receipt_name;
  if (d.fileData && d.fileName) {
    const uploaded = await uploadAttachment({
      entityType: 'hrms_expense',
      entityId: claim.employee_id,
      fileName: d.fileName,
      fileType: d.fileType || 'application/pdf',
      fileSize: d.fileSize || Math.ceil(String(d.fileData).length * 0.75),
      fileData: d.fileData
    }, user);
    receiptUrl = uploaded.url;
    receiptName = d.fileName;
  }

  const nextStatus = d.submit === true ? 'pending' : (d.status === 'draft' ? 'draft' : claim.status);
  const { policyFlag, isDuplicate } = await evaluateExpenseFlags({
    employeeId: claim.employee_id,
    expenseDate,
    categoryName: category,
    amount,
    hasReceipt: Boolean(receiptUrl),
    billNumber,
    excludeClaimId: claim.id
  });

  await queryRun(
    `UPDATE hrms_expense_claims
     SET project = ?, expense_date = ?, category = ?, amount = ?, description = ?,
         bill_number = ?, vendor_name = ?, gst_amount = ?, mileage_km = ?, mileage_rate = ?,
         payout_channel = ?, receipt_url = ?, receipt_name = ?,
         policy_flag = ?, is_duplicate_flag = ?, status = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [project, expenseDate, category, amount, description, billNumber, vendorName, gstAmount, mileageKm, mileageRate, payoutChannel, receiptUrl, receiptName, policyFlag, isDuplicate, nextStatus, claim.id]
  );

  const action = nextStatus === 'pending' && claim.status !== 'pending' ? 'resubmitted' : 'updated';
  await logExpenseAudit(claim.id, action, claim.status, nextStatus, user, d.remarks || 'Updated expense details', policyFlag ? { policyFlag, isDuplicate } : null);
  await recordAuditLog(user, 'UPDATE_EXPENSE_CLAIM', `Updated expense claim #${claim.id} (₹${amount}, status=${nextStatus})`);
  return { success: true, id: claim.id, status: nextStatus, policy_flag: policyFlag, is_duplicate_flag: isDuplicate };
}

export async function getExpenseClaimTimeline(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'expenses_loans');
  await initHrmsTables();
  const { claim_id } = unwrap(params);
  if (!claim_id) throw new Error('claim_id is required');
  const claim = await queryGet(`SELECT id, employee_id FROM hrms_expense_claims WHERE id = ?`, [claim_id]);
  if (!claim) throw new Error('Expense claim not found');
  if (!isHRAuthorized(user) && !isPayrollAuthorized(user)) {
    await requireOwnLeaveRecord(claim.employee_id, user);
  }
  return (await queryAll(
    `SELECT * FROM hrms_expense_audit_log WHERE claim_id = ? ORDER BY created_at ASC, id ASC`,
    [claim_id]
  )) || [];
}

export async function reviewExpenseClaim(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const { claim_id, action, remarks, payment_mode, utr_ref, payout_batch_id } = unwrap(params);
  if (!claim_id || !['approve', 'send_back', 'reject', 'mark_paid'].includes(action)) {
    throw new Error('claim_id and valid action (approve/send_back/reject/mark_paid) required');
  }
  const claim = await queryGet(`SELECT * FROM hrms_expense_claims WHERE id = ?`, [claim_id]);
  if (!claim) throw new Error('Expense claim not found');

  if (action === 'mark_paid') {
    requirePermOrRole(user, session, 'expense_mark_paid', requirePayrollAuthorized);
    if (claim.status === 'reimbursed') throw new Error('Expense claim is already marked as paid');
    if (claim.status !== 'approved') throw new Error('Only approved expense claims can be marked as paid');
    const mode = String(payment_mode || 'Bank Transfer').trim();
    const ref = String(utr_ref || remarks || '').trim() || null;
    const paidRemark = remarks?.trim() ? `Paid: ${remarks.trim()}` : (claim.review_remarks || 'Marked as paid by Finance');
    const paidUpd = await queryRun(
      `UPDATE hrms_expense_claims
       SET status = 'reimbursed', payment_mode = ?, utr_ref = ?, payout_batch_id = ?,
           paid_by = ?, paid_at = CURRENT_TIMESTAMP, review_remarks = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'approved'`,
      [mode, ref, payout_batch_id || null, user.email, paidRemark, claim_id]
    );
    if ((paidUpd?.rowsAffected ?? paidUpd?.changes ?? 1) === 0) {
      throw new Error('Expense claim has already been processed.');
    }
    await logExpenseAudit(claim_id, 'marked_paid', 'approved', 'reimbursed', user, remarks || `Paid via ${mode}${ref ? ` (Ref: ${ref})` : ''}`, { payment_mode: mode, utr_ref: ref, payout_batch_id });
    await recordAuditLog(user, 'MARK_EXPENSE_PAID', `Marked expense claim #${claim_id} (₹${claim.amount}) as paid`);
    try {
      const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [claim.employee_id]);
      if (emp?.notify_email) {
        await createNotification({
          recipientEmail: emp.notify_email,
          type: 'expense_paid',
          title: `Expense Reimbursed: ₹${Number(claim.amount || 0).toLocaleString('en-IN')}`,
          body: `${claim.category} (${claim.expense_date}) paid via ${mode}${ref ? ` — Ref: ${ref}` : ''}`,
          recordType: 'Expense Claim',
          recordId: String(claim_id),
          actorName: user.name || user.email,
          actorEmail: user.email
        });
      }
    } catch {}
    return { success: true, status: 'reimbursed' };
  }

  await requireApproverAccess(claim.employee_id, user, 'expense_approve');
  if (claim.status !== 'pending') throw new Error(`Expense claim already ${claim.status}`);

  if (action === 'send_back') {
    const sbUpd = await queryRun(
      `UPDATE hrms_expense_claims SET status = 'sent_back', review_remarks = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'`,
      [remarks || 'Sent back for clarification/receipt', claim_id]
    );
    if ((sbUpd?.rowsAffected ?? sbUpd?.changes ?? 1) === 0) {
      throw new Error('Expense claim has already been processed.');
    }
    await logExpenseAudit(claim_id, 'sent_back', 'pending', 'sent_back', user, remarks || '');
    try {
      const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [claim.employee_id]);
      if (emp?.notify_email) {
        await createNotification({
          recipientEmail: emp.notify_email,
          type: 'expense_sent_back',
          title: `Expense Claim Sent Back: ₹${Number(claim.amount || 0).toLocaleString('en-IN')}`,
          body: `${claim.category} (${claim.expense_date}) — ${remarks || 'Please update details / receipt and resubmit.'}`,
          recordType: 'Expense Claim',
          recordId: String(claim_id),
          actorName: user.name || user.email,
          actorEmail: user.email
        });
      }
    } catch {}
    await recordAuditLog(user, 'SEND_BACK_EXPENSE_CLAIM', `Sent back expense claim #${claim_id} (₹${claim.amount})`);
    return { success: true, status: 'sent_back' };
  }

  if (action === 'approve' && Number(claim.max_level || 1) >= 2 && Number(claim.current_level || 1) === 1 && !isHRAuthorized(user)) {
    const l1Upd = await queryRun(
      `UPDATE hrms_expense_claims
       SET current_level = 2, l1_approved_by = ?, l1_approved_at = CURRENT_TIMESTAMP, l1_remarks = ?,
           review_remarks = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'pending' AND COALESCE(current_level, 1) = 1`,
      [user.email, remarks || '', remarks || 'L1 Manager Approved — Forwarded to HR/Finance', claim_id]
    );
    if ((l1Upd?.rowsAffected ?? l1Upd?.changes ?? 1) === 0) {
      throw new Error('Expense claim has already been processed.');
    }
    await logExpenseAudit(claim_id, 'l1_approved', 'pending', 'pending_l2', user, remarks || 'L1 Approved');
    return { success: true, status: 'pending_l2' };
  }

  const newStatus = action === 'approve' ? 'approved' : 'rejected';
  const upd = await queryRun(
    `UPDATE hrms_expense_claims
     SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_remarks = ?,
         ${newStatus === 'approved' ? 'l2_approved_by = ?, l2_approved_at = CURRENT_TIMESTAMP, l2_remarks = ?,' : ''}
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status = 'pending'`,
    newStatus === 'approved'
      ? [newStatus, user.email, remarks || '', user.email, remarks || '', claim_id]
      : [newStatus, user.email, remarks || '', claim_id]
  );
  if ((upd?.rowsAffected ?? upd?.changes ?? 1) === 0) {
    throw new Error('Expense claim has already been processed.');
  }

  await logExpenseAudit(claim_id, newStatus, 'pending', newStatus, user, remarks || '');
  try {
    const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [claim.employee_id]);
    if (emp?.notify_email) {
      await createNotification({
        recipientEmail: emp.notify_email,
        type: newStatus === 'approved' ? 'expense_approved' : 'expense_rejected',
        title: `Expense ${newStatus === 'approved' ? 'Approved' : 'Rejected'}: ₹${Number(claim.amount || 0).toLocaleString('en-IN')}`,
        body: `${claim.category} (${claim.expense_date})${remarks?.trim() ? ` — ${remarks.trim()}` : ''}`,
        recordType: 'Expense Claim',
        recordId: String(claim_id),
        actorName: user.name || user.email,
        actorEmail: user.email
      });
    }
  } catch {}

  await recordAuditLog(user, 'REVIEW_EXPENSE_CLAIM', `${newStatus} expense claim #${claim_id} (₹${claim.amount})`);
  return { success: true, status: newStatus };
}

export async function bulkReviewExpenseClaims(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const { claim_ids, action, remarks, payment_mode, utr_ref } = unwrap(params);
  const ids = Array.isArray(claim_ids) ? Array.from(new Set(claim_ids.map(Number).filter(n => Number.isFinite(n) && n > 0))) : [];
  if (ids.length === 0 || !['approve', 'send_back', 'reject', 'mark_paid'].includes(action)) {
    throw new Error('claim_ids array and valid action are required');
  }
  const batchId = action === 'mark_paid' ? makeClaimNo('PAY') : null;
  let succeeded = 0;
  const errors = [];
  for (const id of ids) {
    try {
      await reviewExpenseClaim({ claim_id: id, action, remarks, payment_mode, utr_ref, payout_batch_id: batchId }, session);
      succeeded++;
    } catch (err) {
      errors.push(`#${id}: ${err.message}`);
    }
  }
  return { success: errors.length === 0, processed: succeeded, failed: errors.length, errors, payout_batch_id: batchId };
}

export async function exportExpenseRegister(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'expenses_loans');
  await initHrmsTables();
  const f = unwrap(params);
  const canBank = isHRAuthorized(user) || isPayrollAuthorized(user);
  const rows = await listExpenseClaims({ ...f, limit: 500, offset: 0 }, session);
  if (!canBank || rows.length === 0) return rows;

  const bankRows = await queryAll(`SELECT employee_id, bank_name, bank_account_no, bank_ifsc FROM site_employees`).catch(() => []);
  const bankMap = new Map((bankRows || []).map(b => [b.employee_id, b]));
  return rows.map(r => {
    const b = bankMap.get(r.employee_id);
    return {
      ...r,
      bank_name: b?.bank_name || '',
      bank_account_no: b?.bank_account_no || '',
      bank_ifsc: b?.bank_ifsc || ''
    };
  });
}

export async function deleteExpenseClaim(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const { claim_id } = unwrap(params);
  if (!claim_id) throw new Error('claim_id is required');
  const claim = await queryGet(`SELECT * FROM hrms_expense_claims WHERE id = ?`, [claim_id]);
  if (!claim) throw new Error('Expense claim not found');

  const isHR = isHRAuthorized(user);
  const emp = await queryGet(
    `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) LIMIT 1`,
    [user.email, user.email]
  );
  const isOwner = emp && emp.employee_id === claim.employee_id;

  if (!isHR && !isOwner) {
    throw new Error('AUTH: Only HR/Admin or the submitting employee can delete this expense claim');
  }
  if (!isHR && !['draft', 'pending', 'sent_back'].includes(claim.status)) {
    throw new Error('Only draft, pending, or sent-back expense claims can be deleted by the employee');
  }
  if (claim.status === 'reimbursed') {
    throw new Error('Reimbursed expense claims cannot be deleted');
  }

  await queryRun(`DELETE FROM hrms_expense_audit_log WHERE claim_id = ?`, [claim_id]).catch(() => {});
  await queryRun(`DELETE FROM hrms_expense_claims WHERE id = ?`, [claim_id]);
  await recordAuditLog(user, 'DELETE_EXPENSE_CLAIM', `Deleted expense claim #${claim_id} (₹${claim.amount}) for ${claim.employee_id}`);
  return { success: true };
}

export async function listLoansAdvances(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'expenses_loans');
  await initHrmsTables();
  const f = unwrap(params);
  const canAll = isPayrollAuthorized(user);

  let sql = `
    SELECT l.*, e.name as employee_name, e.department, e.designation, e.reporting_manager
    FROM hrms_loans_advances l
    JOIN site_employees e ON e.employee_id = l.employee_id
    WHERE 1=1
  `;
  const args = [];
  if (!canAll) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))`,
      [user.email, user.email]
    );
    sql += ` AND l.employee_id = ?`;
    args.push(emp?.employee_id ?? '');
  }
  if (f.employee_id) {
    sql += ` AND l.employee_id = ?`;
    args.push(f.employee_id);
  }
  if (f.status && f.status !== 'all') {
    sql += ` AND l.status = ?`;
    args.push(f.status);
  }
  sql += ` ORDER BY l.created_at DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function applyLoanAdvance(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);
  const principal = Number(d.principal_amount || 0);
  const installments = Math.max(1, Math.round(Number(d.total_installments || 1)));
  if (principal <= 0) throw new Error('Principal amount must be greater than zero');

  const emi = Math.ceil((principal / installments) * 100) / 100;
  const now = new Date();
  const startMonth = Number(d.start_month || (now.getMonth() + 1));
  const startYear = Number(d.start_year || now.getFullYear());

  const res = await queryRun(`
    INSERT INTO hrms_loans_advances (
      employee_id, loan_type, principal_amount, total_installments, emi_amount,
      paid_installments, paid_amount, remaining_amount, start_month, start_year, reason, status
    ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 'pending')
  `, [
    employeeId,
    d.loan_type || 'salary_advance',
    principal,
    installments,
    emi,
    principal,
    startMonth,
    startYear,
    d.reason || ''
  ]);

  await recordAuditLog(user, 'APPLY_LOAN_ADVANCE', `Requested ₹${principal} (${installments} EMIs) for ${employeeId}`);
  return { success: true, id: res.lastInsertRowid, emi_amount: emi };
}

export async function reviewLoanAdvance(params, session) {
  const user = requireAuth(session);
  requirePermOrRole(user, session, 'loan_approve', requirePayrollAuthorized);
  await initHrmsTables();
  const { loan_id, action, remarks } = unwrap(params);
  if (!loan_id || !['approve', 'reject'].includes(action)) {
    throw new Error('loan_id and valid action (approve/reject) required');
  }
  const loan = await queryGet(`SELECT * FROM hrms_loans_advances WHERE id = ?`, [loan_id]);
  if (!loan) throw new Error('Loan record not found');
  if (loan.status !== 'pending') throw new Error(`Loan request already ${loan.status}`);

  const newStatus = action === 'approve' ? 'active' : 'rejected';
  const upd = await queryRun(
    `UPDATE hrms_loans_advances SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP, review_remarks = ? WHERE id = ? AND status = 'pending'`,
    [newStatus, user.email, remarks || '', loan_id]
  );
  if ((upd?.rowsAffected ?? upd?.changes ?? 1) === 0) {
    throw new Error('Loan request has already been processed.');
  }

  await recordAuditLog(user, 'REVIEW_LOAN_ADVANCE', `${newStatus} loan #${loan_id} (₹${loan.principal_amount})`);
  return { success: true, status: newStatus };
}

// ---------------------------------------------------------------------------
// 6. Assets Inventory, HR Helpdesk, Issued HR Letters & Interactive Org Chart
// ---------------------------------------------------------------------------
export async function listHrmsAssets(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'assets');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user);

  let sql = `
    SELECT a.*, e.name as employee_name, e.department, e.designation
    FROM hrms_assets a
    LEFT JOIN site_employees e ON e.employee_id = a.assigned_to_employee_id
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [user.email, user.email]
    );
    sql += ` AND a.assigned_to_employee_id = ?`;
    args.push(emp?.employee_id ?? '');
  }
  if (f.employee_id) {
    sql += ` AND a.assigned_to_employee_id = ?`;
    args.push(f.employee_id);
  }
  if (f.status && f.status !== 'all') {
    sql += ` AND a.status = ?`;
    args.push(f.status);
  }
  sql += ` ORDER BY a.updated_at DESC, a.id DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function saveHrmsAsset(params, session) {
  const user = requireAuth(session);
  requirePermOrRole(user, session, 'manage_assets', requireHRAuthorized);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.asset_code?.trim() || !d.name?.trim()) {
    throw new Error('Asset code and name are required');
  }
  const isReturnedOrUnassigned = d.status === 'returned' || d.status === 'available' || !d.assigned_to_employee_id;
  const assignedEmp = d.status === 'returned' ? null : (d.assigned_to_employee_id || null);
  const status = d.status || (assignedEmp ? 'assigned' : 'available');
  const returnedDate = isReturnedOrUnassigned && d.id ? (d.returned_date || getISTToday()) : (d.returned_date || null);

  const cleanCode = d.asset_code.trim().toUpperCase();
  const cleanVal = Number.isFinite(Number(d.asset_value)) ? Number(d.asset_value) : 0;

  if (d.id) {
    try {
      await queryRun(`
        UPDATE hrms_assets SET
          asset_code = ?, name = ?, category = ?, serial_no = ?, brand_model = ?, purchase_date = ?,
          asset_value = ?, assigned_to_employee_id = ?, assigned_date = ?, returned_date = ?,
          condition_status = ?, status = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [
        cleanCode, d.name.trim(), d.category || 'IT Equipment',
        d.serial_no || '', d.brand_model || '', d.purchase_date || null, cleanVal,
        assignedEmp, assignedEmp ? (d.assigned_date || getISTToday()) : null, returnedDate,
        d.condition_status || 'good', status, d.notes || '', Number(d.id)
      ]);
    } catch (err) {
      if (/UNIQUE constraint/i.test(err?.message || '')) {
        throw new Error(`Asset code "${cleanCode}" already exists. Please use a unique asset code.`);
      }
      throw err;
    }
    if (status === 'assigned' && assignedEmp) {
      try {
        const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [assignedEmp]);
        if (emp?.notify_email) {
          await createNotification({
            recipientEmail: emp.notify_email,
            type: 'asset_assigned',
            title: `Asset Allocated: ${d.name.trim()} (${cleanCode})`,
            body: `Category: ${d.category || 'IT Equipment'}`,
            recordType: 'Asset',
            recordId: String(d.id),
            actorName: user.name || user.email,
            actorEmail: user.email
          });
        }
      } catch {}
    }
    return { success: true, id: d.id };
  }

  let res;
  try {
    res = await queryRun(`
      INSERT INTO hrms_assets (
        asset_code, name, category, serial_no, brand_model, purchase_date, asset_value,
        assigned_to_employee_id, assigned_date, condition_status, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      cleanCode, d.name.trim(), d.category || 'IT Equipment',
      d.serial_no || '', d.brand_model || '', d.purchase_date || null, cleanVal,
      assignedEmp, assignedEmp ? (d.assigned_date || getISTToday()) : null,
      d.condition_status || 'good', status, d.notes || ''
    ]);
  } catch (err) {
    if (/UNIQUE constraint/i.test(err?.message || '')) {
      throw new Error(`Asset code "${cleanCode}" already exists. Please use a unique asset code.`);
    }
    throw err;
  }
  await recordAuditLog(user, 'SAVE_HRMS_ASSET', `Asset ${cleanCode} (${status}) saved`);
  if (status === 'assigned' && assignedEmp) {
    try {
      const emp = await queryGet(`SELECT COALESCE(NULLIF(user_email, ''), email) AS notify_email FROM site_employees WHERE employee_id = ?`, [assignedEmp]);
      if (emp?.notify_email) {
        await createNotification({
          recipientEmail: emp.notify_email,
          type: 'asset_assigned',
          title: `Asset Allocated: ${d.name.trim()} (${cleanCode})`,
          body: `Category: ${d.category || 'IT Equipment'}`,
          recordType: 'Asset',
          recordId: String(res?.lastInsertRowid || cleanCode),
          actorName: user.name || user.email,
          actorEmail: user.email
        });
      }
    } catch {}
  }
  return { success: true, id: res.lastInsertRowid };
}

export async function listHelpdeskTickets(params, session) {
  const user = requireAuth(session);
  requireHrmsTabNotDenied(user, 'helpdesk');
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user);

  let sql = `
    SELECT t.*, e.name as employee_name, e.department, e.designation
    FROM hrms_helpdesk_tickets t
    JOIN site_employees e ON e.employee_id = t.employee_id
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?)`,
      [user.email, user.email]
    );
    sql += ` AND t.employee_id = ?`;
    args.push(emp?.employee_id ?? '');
  }
  if (f.status && f.status !== 'all') {
    sql += ` AND t.status = ?`;
    args.push(f.status);
  }
  sql += ` ORDER BY CASE WHEN t.status = 'open' THEN 0 WHEN t.status = 'in_progress' THEN 1 ELSE 2 END, t.created_at DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function createHelpdeskTicket(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.subject?.trim() || !d.description?.trim()) {
    throw new Error('Ticket subject and description are required');
  }
  const employeeId = await resolveTargetEmployeeId(d.employee_id, user);
  const ticketNo = `HR-${Date.now().toString().slice(-6)}`;

  const res = await queryRun(`
    INSERT INTO hrms_helpdesk_tickets (ticket_no, employee_id, category, priority, subject, description, status)
    VALUES (?, ?, ?, ?, ?, ?, 'open')
  `, [ticketNo, employeeId, d.category || 'Payroll & Tax', d.priority || 'medium', d.subject.trim(), d.description.trim()]);

  await createNotification({
    recipientRole: 'hr,hr_admin,admin,director',
    type: 'comment',
    title: `New HR Helpdesk Ticket ${ticketNo}`,
    body: `${d.subject.trim()} (${d.category || 'General'})`,
    recordType: 'HR Helpdesk',
    recordId: ticketNo,
    actorName: user.name || '',
    actorEmail: user.email
  });

  return { success: true, id: res.lastInsertRowid, ticket_no: ticketNo };
}

export async function updateHelpdeskTicket(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const { ticket_id, status, resolution_notes, assigned_to } = unwrap(params);
  if (!ticket_id || !['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
    throw new Error('ticket_id and valid status required');
  }
  const existing = await queryGet(`
    SELECT t.*, COALESCE(NULLIF(e.user_email, ''), e.email) as notify_email
    FROM hrms_helpdesk_tickets t
    LEFT JOIN site_employees e ON e.employee_id = t.employee_id
    WHERE t.id = ?
  `, [ticket_id]);
  if (!existing) throw new Error('Ticket not found');

  await queryRun(`
    UPDATE hrms_helpdesk_tickets SET
      status = ?,
      resolution_notes = COALESCE(?, resolution_notes),
      assigned_to = COALESCE(?, assigned_to),
      resolved_by = CASE WHEN ? IN ('resolved', 'closed') THEN ? ELSE resolved_by END,
      resolved_at = CASE WHEN ? IN ('resolved', 'closed') THEN CURRENT_TIMESTAMP ELSE resolved_at END,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `, [status, resolution_notes ?? null, assigned_to ?? null, status, user.email, status, ticket_id]);

  if (existing.notify_email) {
    await createNotification({
      recipientEmail: existing.notify_email,
      type: status === 'resolved' || status === 'closed' ? 'approved' : 'comment',
      title: `Helpdesk Ticket ${existing.ticket_no} ${status.replace('_', ' ')}`,
      body: resolution_notes ? `${existing.subject} — ${resolution_notes}` : existing.subject,
      recordType: 'HR Helpdesk',
      recordId: existing.ticket_no,
      actorName: user.name || '',
      actorEmail: user.email
    });
  }

  return { success: true, status };
}

export async function listGeneratedLetters(params, session) {
  const user = requireAuth(session);
  await initHrmsTables();
  const f = unwrap(params);
  const isHR = isHRAuthorized(user);

  let sql = `
    SELECT l.*, e.name as employee_name, e.department, e.designation, e.joining_date,
           e.confirmation_date, e.exit_date, e.email as employee_email,
           s.basic_salary, s.hra, s.conveyance, s.special_allowance, s.medical_allowance,
           s.other_allowances, s.gross_salary, s.total_deductions, s.net_salary
    FROM hrms_generated_letters l
    JOIN site_employees e ON e.employee_id = l.employee_id
    LEFT JOIN hrms_salary_structures s ON s.employee_id = l.employee_id AND s.is_current = 1
    WHERE 1=1
  `;
  const args = [];
  if (!isHR) {
    const emp = await queryGet(
      `SELECT employee_id FROM site_employees WHERE LOWER(TRIM(COALESCE(email, ''))) = LOWER(TRIM(?)) OR LOWER(TRIM(COALESCE(user_email, ''))) = LOWER(TRIM(?))`,
      [user.email, user.email]
    );
    sql += ` AND l.employee_id = ?`;
    args.push(emp?.employee_id ?? '');
  } else if (f.employee_id) {
    sql += ` AND l.employee_id = ?`;
    args.push(f.employee_id);
  }
  sql += ` ORDER BY l.issued_at DESC, l.id DESC`;
  return (await queryAll(sql, args)) || [];
}

export async function recordGeneratedLetter(params, session) {
  const user = requireHRAuthorized(session);
  await initHrmsTables();
  const d = unwrap(params);
  if (!d.employee_id || !d.letter_type) throw new Error('employee_id and letter_type are required');

  const emp = await queryGet(`SELECT * FROM site_employees WHERE employee_id = ?`, [d.employee_id]);
  if (!emp) throw new Error('Employee not found');
  const struct = await queryGet(`SELECT * FROM hrms_salary_structures WHERE employee_id = ? AND is_current = 1`, [d.employee_id]);

  const refNo = `LWA/HR/${new Date().getFullYear()}/${d.employee_id}/${Date.now().toString().slice(-4)}`;
  const titles = {
    appointment: 'Appointment Letter',
    confirmation: 'Probation Confirmation Letter',
    increment: 'Compensation Revision / Increment Letter',
    relieving: 'Experience & Relieving Letter'
  };
  const title = d.title || titles[d.letter_type] || 'HR Official Letter';
  const effDate = d.effective_date || getISTToday();

  const res = await queryRun(`
    INSERT INTO hrms_generated_letters (employee_id, letter_type, reference_no, title, effective_date, payload_json, issued_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [d.employee_id, d.letter_type, refNo, title, effDate, JSON.stringify(d.customData || {}), user.email]);

  if (emp.email || emp.user_email) {
    await createNotification({
      recipientEmail: emp.user_email || emp.email,
      type: 'comment',
      title: `HR Letter Issued: ${title}`,
      body: `Reference ${refNo} is ready to view & download in your HRMS Portal.`,
      recordType: 'HR Letter',
      recordId: refNo,
      actorEmail: user.email
    });
  }

  await recordAuditLog(user, 'ISSUE_HR_LETTER', `Issued ${title} (${refNo}) for ${d.employee_id}`);
  return { success: true, id: res.lastInsertRowid, reference_no: refNo, title, employee: emp, salaryStructure: struct || null };
}

export async function getOrgChartData(params, session) {
  requireAuth(session);
  await initHrmsTables();
  const rows = (await queryAll(`
    SELECT e.employee_id, e.name, e.department, e.designation, e.email, e.user_email,
           e.reporting_manager, e.status, e.photo_url,
           (SELECT a.project FROM site_project_allocations a WHERE a.employee_id = e.employee_id AND a.is_primary = 1 AND a.status = 'active' LIMIT 1) as primary_project
    FROM site_employees e
    WHERE e.status IN ('active', 'on_leave', 'on_notice')
    ORDER BY e.name ASC
  `)) || [];

  return rows;
}

// Domain: reports
// Auto-extracted from api.js
import { queryAll, queryGet, queryRun } from '../db.js';
import { sendInviteEmail, sendPaymentAdviceEmail, sendPOEmail } from '../email.js';
import { getPOPaymentIneligibilityReason, isPOEligibleForPayment } from '../poEligibility.js';
import { calculateProjectOutflowSnapshots, calculateProjectPaymentSummaryForRequest } from '../paymentCalculations.js';
import { VendorService } from '../../../src/modules/vendors/services/VendorService.ts';
import { POService } from '../../../src/modules/purchase-orders/services/POService.ts';
import { PaymentService } from '../../../src/modules/payments/services/PaymentService.ts';
import { PaymentRepository } from '../../../src/modules/payments/repositories/PaymentRepository.ts';
import { AuthService } from '../../../src/modules/core/services/AuthService.ts';
import { SettingsService } from '../../../src/modules/core/services/SettingsService.ts';
import { AuditService } from '../../../src/modules/core/services/AuditService.ts';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { getPRStatus, ensureSettingsTable } from './core.js';
import { listPaymentRequests } from './payments.js';
import { isSuperAdmin } from '../config.js';
import { hasUserPermission, parseUserPermissions } from '../permissions.js';

function requireAuth(session) {
  AuthService.requireAuth(session);
  return session?.user || session;
}

function requireReportsAccess(session) {
  const user = requireAuth(session);
  const email = user.email || '';
  if (isSuperAdmin(email)) return user;
  const roles = (user.roles || (user.role ? [user.role] : [])).map(r => String(r).toLowerCase().trim());
  const perms = parseUserPermissions(user.permissions);
  if (perms.pts_tabs && perms.pts_tabs.reports === true) return user;
  if (perms.pts_tabs && perms.pts_tabs.reports === false) {
    throw new Error('AUTH: Reports access disabled for your account');
  }
  const allowed = roles.some(r => ['admin', 'director', 'finance', 'accountant'].includes(r))
    || hasUserPermission(user, 'view_pts_finance');
  if (!allowed) {
    throw new Error('AUTH: Financial & Audit Reports access required');
  }
  return user;
}

export async function getAuditLogs(filters = {}, session) {
  requireReportsAccess(session);
  const page = Number(filters.page) || 1;
  const pageSize = Math.min(Math.max(1, Number(filters.pageSize) || Number(filters.limit) || 50), 500);
  const offset = (page - 1) * pageSize;

  let whereClause = '';
  const conditions = [];
  const params = [];

  if (filters.user) {
    conditions.push(`user = ?`);
    params.push(filters.user);
  }
  if (filters.actionType) {
    conditions.push(`action_type = ?`);
    params.push(filters.actionType);
  }
  if (filters.department) {
    conditions.push(`department = ?`);
    params.push(filters.department);
  }
  if (filters.startDate) {
    conditions.push(`timestamp >= ?`);
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    conditions.push(`timestamp <= ?`);
    params.push(filters.endDate);
  }
  if (filters.search) {
    conditions.push(`(user LIKE ? OR action_type LIKE ? OR details LIKE ?)`);
    const searchTerm = `%${filters.search}%`;
    params.push(searchTerm, searchTerm, searchTerm);
  }



  if (conditions.length > 0) {
    whereClause = ` WHERE ${conditions.join(' AND ')}`;
  }

  const sortDir = String(filters.sortDir || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  // Get total count for pagination
  const countResult = await queryGet(`SELECT COUNT(*) as total FROM audit_logs${whereClause}`, params);
  const total = Number(countResult?.total) || 0;
  const rows = await queryAll(
    `SELECT id, timestamp, user, action_type AS actionType, details, department FROM audit_logs${whereClause} ORDER BY timestamp ${sortDir} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize)
  };
}

export { getAuditLogs as listAuditLog };


export async function getPaymentReportRows(filters = {}, session) {
  requireReportsAccess(session);
  try { await queryRun("ALTER TABLE manual_payments ADD COLUMN tds_amount REAL DEFAULT 0"); } catch (e) {}
  try { await queryRun("ALTER TABLE manual_payments ADD COLUMN tds_section TEXT DEFAULT ''"); } catch (e) {}
  try { await queryRun("ALTER TABLE manual_payments ADD COLUMN tds_percentage REAL DEFAULT 0"); } catch (e) {}
  // P0-7: Reports must fetch ALL records — pass limit: 0 to disable the default 100-row cap
  const [prRows, manualRows] = await Promise.all([
    listPaymentRequests({ limit: 0 }, session),
    queryAll(`
      SELECT
        mp.id,
        mp.po_no,
        mp.payment_date,
        mp.amount,
        mp.amount AS amount_requested,
        mp.amount AS approved_amount,
        COALESCE(mp.tds_amount, 0) AS tds_amount,
        COALESCE(mp.tds_section, '') AS tds_section,
        COALESCE(mp.tds_percentage, 0) AS tds_percentage,
        mp.payment_mode,
        mp.utr_ref,
        mp.bank_name,
        mp.reference_no,
        mp.remarks,
        mp.payment_type,
        mp.recorded_by,
        mp.created_at,
        po.project AS po_project,
        po.project,
        po.category AS po_category,
        po.vendor_name,
        po.vendor_code,
        po.vendor_key,
        COALESCE(v.legal_name, po.vendor_name) AS joined_vendor_name
      FROM manual_payments mp
      LEFT JOIN purchase_orders po ON mp.po_no = po.po_no
      LEFT JOIN vendors v ON (v.vendor_code = po.vendor_code OR v.legal_name = po.vendor_name)
      ORDER BY mp.created_at DESC, mp.id DESC
    `)
  ]);

  const formattedManual = (manualRows || []).map(mp => ({
    id: `M-${mp.id}`,
    pr_id: `M-${mp.id}`,
    sNo: `M-${mp.id}`,
    rowNumber: `M-${mp.id}`,
    manual_id: mp.id,
    is_manual: true,
    po_no: mp.po_no || '',
    poNo: mp.po_no || '',
    vendor: mp.joined_vendor_name || mp.vendor_name || 'Direct Vendor',
    vendor_name: mp.joined_vendor_name || mp.vendor_name || 'Direct Vendor',
    joined_vendor_name: mp.joined_vendor_name || mp.vendor_name || 'Direct Vendor',
    vendor_code: mp.vendor_code || mp.vendor_key || '',
    project: mp.project || mp.po_project || 'General',
    po_project: mp.project || mp.po_project || 'General',
    po_category: mp.po_category || '',
    amount: Number(mp.amount || 0),
    amount_requested: Number(mp.amount || 0),
    amountRequested: Number(mp.amount || 0),
    approved_amount: Number(mp.amount || 0),
    approvedAmount: Number(mp.amount || 0),
    tds_amount: Number(mp.tds_amount || 0),
    tdsAmount: Number(mp.tds_amount || 0),
    tds_section: mp.tds_section || '',
    tds_percentage: Number(mp.tds_percentage || 0),
    stage: 'Remitted',
    remittance: 'Remitted',
    remittance_ref: mp.utr_ref || mp.reference_no || '',
    remittance_date: mp.payment_date || mp.created_at || '',
    payment_mode: mp.payment_mode || 'Manual',
    status: 'approved',
    proc_approval: 'Approved',
    finance_approval: 'Approved',
    director_approval: 'Approved',
    recorded_by: mp.recorded_by || 'Admin',
    created_at: mp.created_at || mp.payment_date || '',
    remarks: mp.remarks || 'Manual Payment Entry'
  }));

  const all = [...(prRows || []), ...formattedManual];

  return all.filter(r => {
    const type = String(filters.type || 'All').toLowerCase();
    if (filters.type && filters.type !== 'All') {
      if (type === 'manual') {
        if (!r.is_manual) return false;
      } else {
        if (type === 'approved' && r.status !== 'approved') return false;
        if (type === 'rejected' && r.status !== 'rejected') return false;
        if (type === 'remit') {
          const isReadyToRemit = String(r.stage || '').toLowerCase() === 'ready to remit';
          if (!isReadyToRemit) return false;
        }
        if (type === 'remitted') {
          const isRemitted = String(r.stage || '').toLowerCase().trim() === 'remitted' || String(r.remittance || '').toLowerCase().trim() === 'remitted';
          if (!isRemitted) return false;
        }
      }
    }
    if (filters.vendor) {
      const vFilter = String(filters.vendor).toLowerCase().trim();
      // Match against display vendor name only — code/id matching caused cross-vendor bleed
      const vendorDisplay = String(r.vendor || r.vendor_name || r.joined_vendor_name || '').toLowerCase();
      if (!vendorDisplay.includes(vFilter)) return false;
    }
    if (filters.project && !String(r.project || '').toLowerCase().includes(filters.project.toLowerCase().trim())) return false;

    if (filters.startDate) {
      const createdAt = String(r.created_at || r.date || r.submitted_at || '');
      if (createdAt && createdAt < filters.startDate) return false;
    }
    if (filters.endDate) {
      const createdAt = String(r.created_at || r.date || r.submitted_at || '');
      const endDateInclusive = filters.endDate.includes('T') ? filters.endDate : filters.endDate + 'T23:59:59.999Z';
      if (createdAt && createdAt > endDateInclusive) return false;
    }

    return true;
  });
}

export async function getTDSRegisterReport(startDate, endDate, session) {
  requireReportsAccess(session);
  let query = `SELECT * FROM payment_requests WHERE tds_amount > 0`;
  const params = [];
  if (startDate) {
    query += ` AND created_at >= ?`;
    params.push(startDate);
  }
  if (endDate) {
    // Append end-of-day timestamp so the <= comparison includes
    // all records created ON the endDate (ISO timestamps like
    // '2026-01-15T10:30:00Z' are lexicographically > '2026-01-15').
    const endDateInclusive = endDate.includes('T') ? endDate : endDate + 'T23:59:59.999Z';
    query += ` AND created_at <= ?`;
    params.push(endDateInclusive);
  }
  const rows = await queryAll(query, params);

  const entries = rows.map(r => {
    const gross = Number((r.approved_amount ?? r.amount_requested) || 0);
    const tds = Number(r.tds_amount || 0);
    return {
      id: `TDS-${r.pr_id}`,
      transaction_date: r.created_at || null,
      project_id: r.project || '—',
      po_id: r.po_no || '—',
      vendor_id: r.vendor_name || '—',
      payment_request_id: r.pr_id,
      gross_amount: gross,
      amount_requested: r.amount_requested,
      approved_amount: r.approved_amount,
      tds_amount: tds,
      tds_percentage: Number(r.tds_percentage || 0),
      tds_section: r.tds_section || '194C',
      deducted_by: 'Finance User',
      deducted_at: r.created_at,
      government_payment_status: r.stage === 'Remitted' ? 'paid' : 'pending',
      government_payment_date: r.stage === 'Remitted' ? r.created_at : null,
      remarks: r.remarks || ''
    };
  });

  const summary = {};
  entries.forEach(e => {
    const sec = e.tds_section || 'Other';
    if (!summary[sec]) {
      summary[sec] = {
        section: sec,
        total_gross: 0,
        total_tds: 0,
        count: 0,
        paid: 0,
        pending: 0
      };
    }
    summary[sec].total_gross += e.gross_amount;
    summary[sec].total_tds += e.tds_amount;
    summary[sec].count++;
    if (e.government_payment_status === 'paid') {
      summary[sec].paid += e.tds_amount;
    } else {
      summary[sec].pending += e.tds_amount;
    }
  });

  return {
    entries,
    summary,
    total_entries: entries.length,
    total_tds_deducted: entries.reduce((sum, e) => sum + e.tds_amount, 0),
    total_tds_paid: entries.filter(e => e.government_payment_status === 'paid').reduce((sum, e) => sum + e.tds_amount, 0),
    total_tds_pending: entries.filter(e => e.government_payment_status !== 'paid').reduce((sum, e) => sum + e.tds_amount, 0)
  };
}

export async function getVendorTDSReport(startDate, endDate, session) {
  requireReportsAccess(session);
  const report = await getTDSRegisterReport(startDate, endDate, session);
  const vendorMap = {};
  report.entries.forEach(e => {
    const v = e.vendor_id;
    if (!vendorMap[v]) {
      vendorMap[v] = {
        vendor_id: v,
        total_gross: 0,
        total_tds: 0,
        total_paid: 0,
        total_pending: 0,
        entries: []
      };
    }
    vendorMap[v].total_gross += e.gross_amount;
    vendorMap[v].total_tds += e.tds_amount;
    if (e.government_payment_status === 'paid') {
      vendorMap[v].total_paid += e.tds_amount;
    } else {
      vendorMap[v].total_pending += e.tds_amount;
    }
    vendorMap[v].entries.push(e);
  });
  return { vendors: Object.values(vendorMap) };
}
export async function getProjectTDSReport(startDate, endDate, session) {
  requireReportsAccess(session);
  const report = await getTDSRegisterReport(startDate, endDate, session);
  const projMap = {};
  report.entries.forEach(e => {
    const p = e.project_id;
    if (!projMap[p]) {
      projMap[p] = {
        project_id: p,
        total_gross: 0,
        total_tds: 0,
        total_paid: 0,
        total_pending: 0,
        entries: []
      };
    }
    projMap[p].total_gross += e.gross_amount;
    projMap[p].total_tds += e.tds_amount;
    if (e.government_payment_status === 'paid') {
      projMap[p].total_paid += e.tds_amount;
    } else {
      projMap[p].total_pending += e.tds_amount;
    }
    projMap[p].entries.push(e);
  });
  return { projects: Object.values(projMap) };
}


export async function getApprovalAuditReport(startDate, endDate, session) {
  requireReportsAccess(session);
  // Keep one decision per payment so multi-stage approvals do not multiply the financial totals.
  let query = `WITH decisions AS (
    SELECT entity_id, performed_by, timestamp, action,
      ROW_NUMBER() OVER (PARTITION BY entity_id ORDER BY datetime(timestamp) DESC, id DESC) AS rank
    FROM approval_history_v2 WHERE entity_type='payment_request' AND LOWER(action) IN ('approved','rejected')
  )
  SELECT p.*, h.performed_by AS decision_actor, h.timestamp AS decision_time, h.action AS decision_action
  FROM payment_requests p LEFT JOIN decisions h ON CAST(p.pr_id AS TEXT)=h.entity_id AND h.rank=1
  WHERE 1=1`;
  const params = [];
  if (startDate) { query += ' AND date(h.timestamp,\'+330 minutes\') >= date(?)'; params.push(startDate); }
  if (endDate) { query += ' AND date(h.timestamp,\'+330 minutes\') <= date(?)'; params.push(endDate); }
  query += ' ORDER BY datetime(h.timestamp) DESC';
  const list = await queryAll(query, params);
  
  const summary = { total_count: 0, total_gross: 0, total_tds: 0, total_net: 0 };
  const entries = list.map(r => {
    const gross = Number((r.approved_amount ?? r.amount_requested) || 0);
    const tds = Number(r.tds_amount || 0);
    const net = gross - tds;
    
    // Only count approved or rejected items
    const status = getPRStatus(r.stage, r.remittance);
    if (status === 'pending') return null;

    summary.total_count++;
    summary.total_gross += gross;
    summary.total_tds += tds;
    summary.total_net += net;

    const performedBy = r.decision_actor || 'Not recorded';
    const action = (r.decision_action?.toLowerCase() || status) === 'rejected' ? 'reject' : 'approve';

    return {
      timestamp: r.decision_time ? new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(r.decision_time) ? r.decision_time : r.decision_time.replace(' ', 'T') + 'Z').toISOString() : null,
      action: action,
      performed_by: performedBy,
      project_id: r.project || '—',
      vendor_id: r.vendor_name || '—',
      gross_amount: gross,
      amount_requested: r.amount_requested,
      approved_amount: r.approved_amount,
      tds_amount: tds,
      net_amount: net,
      override_flag: false
    };
  }).filter(Boolean);

  return { entries, summary };
}

export async function getDayWiseApprovalReport(startDate, endDate, session) {
  requireReportsAccess(session);
  const auditReport = await getApprovalAuditReport(startDate, endDate, session);
  const dayMap = {};
  
  (auditReport.entries || []).forEach(e => {
    if (e.action !== 'approve' || !e.timestamp) return;
    const dateStr = new Date(e.timestamp).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (!dateStr) return;
    
    if (!dayMap[dateStr]) {
      dayMap[dateStr] = {
        date: dateStr,
        displayDate: new Date(dateStr).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        count: 0,
        gross: 0,
        tds: 0,
        net: 0,
        entries: []
      };
    }
    
    dayMap[dateStr].count++;
    dayMap[dateStr].gross += e.gross_amount;
    dayMap[dateStr].tds += e.tds_amount;
    dayMap[dateStr].net += e.net_amount;
    dayMap[dateStr].entries.push({
      sNo: e.vendor_id + '-' + e.gross_amount,
      vendor: e.vendor_id,
      project: e.project_id,
      poNo: e.po_id,
      grossAmount: e.gross_amount,
      tdsAmount: e.tds_amount,
      netAmount: e.net_amount,
      approvedBy: e.performed_by,
      bankRef: '—'
    });
  });

  const dates = Object.keys(dayMap).sort().reverse().map(dateKey => dayMap[dateKey]);
  
  const summary = {
    total_count: dates.reduce((sum, d) => sum + d.count, 0),
    total_gross: dates.reduce((sum, d) => sum + d.gross, 0),
    total_tds: dates.reduce((sum, d) => sum + d.tds, 0),
    total_net: dates.reduce((sum, d) => sum + d.net, 0)
  };

  return { dates, summary };
}

export async function updateForm16AStatus(prId, status, refNo, session) {
  requireReportsAccess(session);
  const now = new Date().toISOString();
  await queryRun(
    `UPDATE payment_requests SET form16a_status = ?, form16a_ref = ?, form16a_date = ? WHERE pr_id = ?`,
    [status, refNo || '', now, prId]
  );
  return { ok: true };
}

export async function getTDSChallans281(session) {
  requireReportsAccess(session);
  try {
    await ensureSettingsTable();
    const rows = await queryAll(`SELECT * FROM tds_challan_281 ORDER BY created_at DESC`);
    return rows || [];
  } catch (err) {
    console.error('getTDSChallans281 error, returning empty list:', err.message);
    return [];
  }
}

export async function saveTDSChallan281(payload, session) {
  requireReportsAccess(session);
  await ensureSettingsTable();
  const id = payload.id || `CH281-${Date.now()}`;
  await queryRun(
    `INSERT OR REPLACE INTO tds_challan_281 (
      id, month, tan, minor_head, section_code, itd_code, base_tds, interest, fee_234e,
      total_challan_amount, bsr_code, challan_no, challan_date, bank_name, cin, status, remarks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, payload.month || '', payload.tan || '', payload.minor_head || '200',
      payload.section_code || '194C', payload.itd_code || '94C',
      Number(payload.base_tds || 0), Number(payload.interest || 0), Number(payload.fee_234e || 0),
      Number(payload.total_challan_amount || 0), payload.bsr_code || '', payload.challan_no || '',
      payload.challan_date || '', payload.bank_name || '', payload.cin || '',
      payload.status || 'Deposited', payload.remarks || ''
    ]
  );
  return { ok: true, id };
}
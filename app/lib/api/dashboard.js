import { updatePOPaymentStatus } from './shared.js';
import { aggregatePaymentStages } from '../paymentStatus.js';
// Domain: dashboard
// Auto-extracted from api.js
import { queryAll, queryGet, queryRun, withWriteTransaction } from '../db.js';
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
import { ensureSettingsTable, getSetting } from './core.js';
import { listPaymentRequests } from './payments.js';
import { getFeaturePermissions } from './settings.js';
import { encryptToken, decryptToken, getJwtSecret } from './token.js';
import { isSuperAdmin } from '../config.js';
import { parseUserPermissions } from '../permissions.js';

// P3-4: encryptToken/decryptToken, getJwtSecret removed — now in ./token.js

function invalidateProjectCache(project) {
  return project;
}

const settingsCache = new Map();

// Promise singleton: all concurrent callers await the same migration run.
// A boolean flag is not concurrent-safe — two simultaneous requests would both
// run the expensive v3 backfill before either sets the flag to true.
let _settingsTablePromise = null;

function requireAuth(session) {
  return AuthService.requireAuth(session);
}

function canAccessPtsFeature(session, featurePermissions, feature) {
  if (!session?.email) return false;
  if (isSuperAdmin(session.email)) return true;
  const perms = parseUserPermissions(session.permissions);
  if (perms.pts_tabs && typeof perms.pts_tabs[feature] === 'boolean') {
    return perms.pts_tabs[feature];
  }
  if (typeof perms[feature] === 'boolean') return perms[feature];
  const roles = (session.roles || []).map(r => String(r).toLowerCase().trim());
  if (roles.includes('admin') || roles.includes('director')) return true;
  const ROLE_MAP = { procurement: 'proc', maker: 'proc', proc: 'proc', finance: 'finance', accountant: 'accountant' };
  for (const r of roles) {
    const rk = ROLE_MAP[r] ?? r;
    if (Array.isArray(featurePermissions?.[rk]) && featurePermissions[rk].includes(feature)) {
      return true;
    }
  }
  return false;
}

export async function getBootData(session) {
  requireAuth(session);
  const featurePermissions = await getFeaturePermissions(session);
  const canSeeProjects = canAccessPtsFeature(session, featurePermissions, 'projects')
    || canAccessPtsFeature(session, featurePermissions, 'dashboard')
    || canAccessPtsFeature(session, featurePermissions, 'purchase_orders')
    || canAccessPtsFeature(session, featurePermissions, 'payments');
  const [projRows, companySettings] = await Promise.all([
    canSeeProjects
      ? queryAll(`SELECT DISTINCT project FROM purchase_orders WHERE project IS NOT NULL AND project != '' UNION SELECT DISTINCT project FROM project_financials WHERE project IS NOT NULL AND project != '' ORDER BY project`).catch(() => [])
      : Promise.resolve([]),
    getSetting('company_settings', null).catch(() => null)
  ]);
  return {
    user: session,
    projects: (projRows || []).map(r => r.project).filter(Boolean),
    companySettings
  };
}

export async function getBootBundle(session) {
  requireAuth(session);
  // Ensure schema migrations (e.g. approved_amount column) run BEFORE parallel queries
  await ensureSettingsTable();

  // Track user activity on every boot/refresh so "Last Login" acts as "Last Active"
  if (session && session.email) {
    queryRun(`UPDATE users SET last_login = ? WHERE LOWER(email) = ?`, [new Date().toISOString(), session.email.trim().toLowerCase()]).catch(e => console.error(e));
  }
  const featurePermissions = await getFeaturePermissions(session);
  const canDash = canAccessPtsFeature(session, featurePermissions, 'dashboard');
  const canProj = canAccessPtsFeature(session, featurePermissions, 'projects');
  const canVend = canAccessPtsFeature(session, featurePermissions, 'vendors');
  const canPo = canAccessPtsFeature(session, featurePermissions, 'purchase_orders');
  const canPay = canAccessPtsFeature(session, featurePermissions, 'payments');
  const canRep = canAccessPtsFeature(session, featurePermissions, 'reports');
  const canMaster = canDash || canProj || canVend || canPo || canPay || canRep;

  const [kpis, rawMaster, payments] = await Promise.all([
    canDash ? getDashboardKPIs(session) : Promise.resolve(null),
    canMaster ? getMasterData(session, { limit: 0, offset: 0 }) : Promise.resolve({ projects: [], vendors: [], pos: [], projectDetails: {} }),
    (canPay || canDash || canRep) ? listPaymentRequests({ limit: 100, offset: 0 }, session) : Promise.resolve([])
  ]);

  const master = {
    projects: (canProj || canDash || canPo || canPay || canRep) ? (rawMaster?.projects || []) : [],
    vendors: (canVend || canPo || canPay || canDash || canRep) ? (rawMaster?.vendors || []) : [],
    pos: (canPo || canPay || canDash || canRep) ? (rawMaster?.pos || []) : [],
    projectDetails: (canProj || canDash) ? (rawMaster?.projectDetails || {}) : {},
    hasMoreVendors: rawMaster?.hasMoreVendors || false,
    hasMorePOs: rawMaster?.hasMorePOs || false,
    companySettings: rawMaster?.companySettings || null
  };
  
  return {
    user: session,
    session,
    kpis,
    master,
    payments,
    hasMorePayments: payments.length >= 100,
    featurePermissions
  };
}

export async function clearCacheAndGetMaster(session) {
  requireAuth(session);
  return getMasterData(session);
}

// --- DASHBOARD ---
export async function getDashboardKPIs(session) {
  requireAuth(session);

  const [poSummary, prResult, outflowRow] = await Promise.all([
    queryGet(`SELECT COUNT(*) AS poCount, COALESCE(SUM(po_value), 0) AS totalPOValue FROM purchase_orders`),
    queryAll(`SELECT pr_id, amount_requested, approved_amount, tds_amount, stage, remittance FROM payment_requests`),
    // Authoritative total outflow:
    // system_payments linked to a PR → use Gross Approved PR amount (Vendor Paid + TDS); else use raw sp.amount (manual payments)
    queryGet(
      `SELECT COALESCE(SUM(
         CASE
           WHEN pr.pr_id IS NOT NULL THEN COALESCE(pr.approved_amount, pr.amount_requested, 0)
           ELSE COALESCE(sp.amount, 0)
         END
       ), 0) AS total
       FROM system_payments sp
       LEFT JOIN payment_requests pr ON CAST(pr.pr_id AS TEXT) = CAST(sp.pr_key AS TEXT)`
    ),
  ]);

  const totalPOValue = Number(poSummary?.totalPOValue) || 0;

  const totalPaid   = Number(outflowRow?.total) || 0;


  // Payment stage breakdown for the pipeline chart
  const stageMap = aggregatePaymentStages(prResult);
  const pendingApproval = stageMap.pendingProc + stageMap.pendingFinance + stageMap.pendingDirector + stageMap.readyToRemit;

  return {
    pos: Number(poSummary?.poCount) || 0,
    prs: prResult.length,
    totalPOValue,
    totalPaid,
    pendingRemit: stageMap.readyToRemit,
    pendingApproval,
    payments: {
      total: prResult.length,
      pendingProc:    stageMap.pendingProc,
      pendingFinance: stageMap.pendingFinance,
      pendingDirector: stageMap.pendingDirector,
      readyToRemit:   stageMap.readyToRemit,
      remitted:       stageMap.remitted,
      rejected:       stageMap.rejected,
      sumPending:     pendingApproval,
      sumRemitted:    totalPaid
    }
  };
}



export async function getMasterData(session, options = { limit: 0, offset: 0 }) {
  requireAuth(session);
  const [vendors, pos, totalVendors, totalPOs] = await Promise.all([
    VendorService.getAllVendors(options),
    POService.getAllPOs(options),
    VendorService.getVendorCount(),
    POService.getPOCount()
  ]);
  let tdsSections = [];
  try {
    tdsSections = await queryAll(`SELECT * FROM tds_sections WHERE is_active = 1 ORDER BY sort_order ASC, section_code ASC`);
  } catch (e) {
    console.error('Failed to load TDS sections:', e);
  }
  
  // Extract unique projects and vendors from DB & POs
  const projectSet = new Set();
  try {
    const projRows = await queryAll(`SELECT DISTINCT project FROM purchase_orders WHERE project IS NOT NULL AND project != '' UNION SELECT DISTINCT project FROM project_financials WHERE project IS NOT NULL AND project != ''`);
    projRows.forEach(r => { if (r.project) projectSet.add(r.project); });
  } catch (e) {
    pos.forEach(p => { if (p.project) projectSet.add(p.project); });
  }
  const masterVendors = vendors.map(v => ({ 
    recordId: v.id,
    vendor_id: v.id,
    code: v.vendor_code || '',
    vendorId: v.vendor_code || '', 
    vendor_code: v.vendor_code || '',
    name: v.legal_name || v.name || v.vendor_code, 
    legalName: v.legal_name || v.name || v.vendor_code, 
    tradeName: v.trade_name || '',
    status: v.status || 'Active',
    gstin: v.gstin || '',
    address: v.address || '',
    email: (v.email || v.contact_email || v.primary_contact_email || '').trim()
  }));

  // Ensure all vendors appearing in POs are included in masterVendors
  const existingVendorCodes = new Set(masterVendors.map(v => (v.code || '').toLowerCase().trim()).filter(Boolean));
  const existingVendorNames = new Set(masterVendors.map(v => (v.name || '').toLowerCase().trim()).filter(Boolean));
  const existingVendorIds = new Set(masterVendors.map(v => v.recordId || v.vendor_id).filter(Boolean));
  pos.forEach(p => {
    const vName = String(p.vendor_name || p.vendor || '').trim();
    const vCode = String(p.vendor_code || p.vendor_key || '').trim();
    const vId = p.vendor_id;
    const hasNameMatch = vName && existingVendorNames.has(vName.toLowerCase());
    const hasCodeMatch = vCode && existingVendorCodes.has(vCode.toLowerCase());
    const hasIdMatch = vId && existingVendorIds.has(vId);

    if (vName && !hasNameMatch && !hasCodeMatch && !hasIdMatch) {
      masterVendors.push({
        recordId: p.vendor_id || undefined,
        vendor_id: p.vendor_id || undefined,
        code: vCode || vName,
        vendorId: vCode || vName,
        vendor_code: vCode || '',
        name: vName,
        legalName: vName,
        tradeName: '',
        status: 'Active',
        gstin: '',
        address: '',
        email: ''
      });
      existingVendorNames.add(vName.toLowerCase());
      if (vCode) existingVendorCodes.add(vCode.toLowerCase());
      if (vId) existingVendorIds.add(vId);
    }
  });

  // Build project list & pfMap from project_financials
  const pfMap = {};
  try {
    const pfRows = await queryAll(`SELECT * FROM project_financials`);
    pfRows.forEach(r => {
      if (r.project) {
        projectSet.add(r.project);
        pfMap[r.project] = {
          site_address: r.site_address || '',
          project_ref: r.project_ref || '',
          client: r.client || ''
        };
      }
    });
  } catch (e) { /* table might not exist yet */ }

  pos.forEach(p => { 
    if (p.project) projectSet.add(p.project); 
  });

  // Fetch default PO general terms from in-memory cache
  const defaultGeneralTerms = await getSetting('default_po_general_terms', '');

  const offset = options?.offset ?? 0;
  const isNoLimit = options?.limit === 0;
  return {
    vendors: masterVendors,
    totalVendors,
    hasMoreVendors: isNoLimit ? false : (offset + masterVendors.length < totalVendors),
    defaultGeneralTerms,
    totalPOs,
    hasMorePOs: isNoLimit ? false : (offset + pos.length < totalPOs),
    pos: pos.map(p => ({
      po_no: p.po_no,
      vendor_id: p.vendor_id,
      vendor_code: p.vendor_code || p.vendor_key || '',
      vendor_name: p.vendor_name,
      project: p.project,
      po_date: p.po_date || '',
      expected_delivery_date: p.expected_delivery_date || '',
      category: p.category || '',
      po_value: p.po_value,
      paid: p.legacy_paid || p.paid || 0,
      balance: (Number(p.po_value) || 0) - (Number(p.legacy_paid || p.paid) || 0),
      total_invoiced: Number(p.total_invoiced || 0),
      invoice_count: Number(p.invoice_count || 0),
      status: p.approval_status || p.status || 'Draft',
      approval_status: p.approval_status || p.status || 'Draft',
      payment_status: p.payment_status || 'Unpaid',
      payment_eligible: isPOEligibleForPayment(p),
      terms: p.terms || '',
      payment_delivery_terms: p.payment_delivery_terms || '',
      general_terms: p.general_terms || '',
      tds_section: p.tds_section || '',
      tds_pct: Number(p.tds_pct) || 0,
      tds_amount: Number(p.tds_amount) || 0,
      gst_total: Number(p.gst_total) || 0,
      gst_mode: p.gst_mode || 'inter',
      vendor_key: p.vendor_key || ''
    })),
    projects: Array.from(projectSet).map(p => ({
      name: p,
      site_address: pfMap[p]?.site_address || '',
      project_ref: pfMap[p]?.project_ref || '',
      client: pfMap[p]?.client || ''
    })).sort((a, b) => a.name.localeCompare(b.name)),
    tdsSections,
    categories: ['Goods', 'Services', 'Consulting', 'IT', 'Marketing', 'Admin', 'Capex', 'Opex', 'Other']
  };
}

// ── Financial Diagnostics: raw DB audit per project ─────────────────────────
export async function getFinancialDiagnostics(session) {
  requireAuth(session);
  const [spRows, prRows, poRows, mpRows] = await Promise.all([
    queryAll(
      `SELECT po.project,
              COUNT(sp.id) AS payment_count,
              COALESCE(SUM(sp.amount),0) AS sp_total_amount
       FROM system_payments sp
       JOIN purchase_orders po ON po.po_no = sp.po_no
       GROUP BY po.project ORDER BY sp_total_amount DESC`
    ),
    queryAll(
      `SELECT po.project,
              COUNT(pr.pr_id) AS pr_count,
              COALESCE(SUM(COALESCE(pr.approved_amount, pr.amount_requested)),0) AS pr_gross,
              COALESCE(SUM(COALESCE(pr.approved_amount, pr.amount_requested,0)-COALESCE(pr.tds_amount,0)),0) AS pr_net
       FROM payment_requests pr
       JOIN purchase_orders po ON po.po_no = pr.po_no
       WHERE (pr.stage='Remitted' OR pr.remittance='Remitted')
       GROUP BY po.project ORDER BY pr_gross DESC`
    ),
    queryAll(
      `SELECT project,
              COALESCE(SUM(po_value),0) AS po_value_total,
              COALESCE(SUM(legacy_paid),0) AS legacy_paid_total
       FROM purchase_orders WHERE project IS NOT NULL AND project != ''
       GROUP BY project ORDER BY legacy_paid_total DESC`
    ),
    // manual_payments count & sum per project
    queryAll(
      `SELECT po.project,
              COUNT(mp.id) AS mp_count,
              COALESCE(SUM(mp.amount),0) AS mp_total
       FROM manual_payments mp
       JOIN purchase_orders po ON po.po_no = mp.po_no
       GROUP BY po.project ORDER BY mp_total DESC`
    )
  ]);

  const projects = {};
  for (const r of spRows)  { projects[r.project] = { project: r.project, sp_count: r.payment_count, sp_amount: r.sp_total_amount, pr_count:0, pr_net:0, legacy_paid:0, po_value:0, mp_count:0, mp_amount:0 }; }
  for (const r of prRows)  { if (!projects[r.project]) projects[r.project] = { project:r.project, sp_count:0, sp_amount:0, mp_count:0, mp_amount:0 }; projects[r.project].pr_count=r.pr_count; projects[r.project].pr_net=r.pr_net; }
  for (const r of poRows)  { if (!projects[r.project]) projects[r.project] = { project:r.project, sp_count:0, sp_amount:0, mp_count:0, mp_amount:0 }; projects[r.project].legacy_paid=r.legacy_paid_total; projects[r.project].po_value=r.po_value_total; }
  for (const r of mpRows)  { if (!projects[r.project]) projects[r.project] = { project:r.project, sp_count:0, sp_amount:0, mp_count:0, mp_amount:0 }; projects[r.project].mp_count=r.mp_count; projects[r.project].mp_amount=r.mp_total; }

  return Object.values(projects).map(p => ({
    project: p.project,
    sp_count: p.sp_count || 0,
    sp_amount: p.sp_amount || 0,        // → current dashboard value
    mp_count: p.mp_count || 0,          // manual_payments rows
    mp_amount: p.mp_amount || 0,        // manual_payments total
    pr_net: p.pr_net || 0,
    legacy_paid: p.legacy_paid || 0,    // → export value
    sp_vs_mp_ratio: p.mp_amount > 0 ? ((p.sp_amount||0)/p.mp_amount).toFixed(3) : 'N/A',
    sp_vs_legacy_ratio: p.legacy_paid > 0 ? ((p.sp_amount||0)/p.legacy_paid).toFixed(3) : 'N/A'
  }));
}

export async function getSystemPaymentsDetail(project, session) {
  requireAuth(session);
  const rows = await queryAll(
    `SELECT sp.id, sp.po_no, sp.pr_key, sp.amount, sp.remitted_by, sp.created_at
     FROM system_payments sp
     JOIN purchase_orders po ON po.po_no = sp.po_no
     WHERE po.project LIKE ?
     ORDER BY sp.po_no, sp.pr_key, sp.id`,
    [`%${project || ''}%`]
  );
  const keyCount = {};
  for (const r of rows) {
    const k = `${r.po_no}|${r.pr_key}`;
    keyCount[k] = (keyCount[k] || 0) + 1;
  }
  return rows.map(r => ({
    id: r.id, po_no: r.po_no, pr_key: r.pr_key,
    amount: r.amount, remitted_by: r.remitted_by, created_at: r.created_at,
    is_duplicate: keyCount[`${r.po_no}|${r.pr_key}`] > 1
  }));
}

export async function deduplicateSystemPayments(session) {
  requireAuth(session);
  await ensureSettingsTable();
  return withWriteTransaction(async () => {
    const dupes = await queryAll(
      `SELECT po_no, pr_key, COUNT(*) as cnt, MIN(id) as keep_id
       FROM system_payments
       WHERE pr_key IS NOT NULL AND pr_key NOT LIKE 'MANUAL-%'
       GROUP BY po_no, pr_key
       HAVING COUNT(*) > 1`
    );
    let deletedCount = 0;
    for (const d of dupes) {
      const res = await queryRun(
        `DELETE FROM system_payments WHERE po_no = ? AND pr_key = ? AND id != ?`,
        [d.po_no, d.pr_key, d.keep_id]
      );
      deletedCount += (d.cnt - 1);
    }
    const affectedPOs = [...new Set(dupes.map(d => d.po_no))];
    for (const poNo of affectedPOs) {
      await updatePOPaymentStatus(poNo);
    }
    return {
      ok: true, duplicateGroups: dupes.length, rowsDeleted: deletedCount,
      posRecalculated: affectedPOs.length,
      summary: dupes.slice(0, 20).map(d => ({ po_no: d.po_no, pr_key: d.pr_key, dupeCount: d.cnt }))
    };
  });
}

export async function getMasterHealth(session) {
  requireAuth(session);
  return { status: 'OK' };
}

export async function getVendorsOnly(options, session) {
  requireAuth(session);
  const [vendors, total] = await Promise.all([
    VendorService.getAllVendors(options),
    VendorService.getVendorCount()
  ]);
  const limit = options?.limit === 0 ? 100000 : (options?.limit ?? 100);
  const offset = options?.offset ?? 0;
  const masterVendors = vendors.map(v => ({
    recordId: v.id,
    code: v.vendor_code,
    vendorId: v.vendor_code,
    name: v.legal_name || v.name || v.vendor_code,
    legalName: v.legal_name || v.name || v.vendor_code,
    status: v.status,
    gstin: v.gstin || '',
    address: v.address || '',
    email: v.email || v.contact_email || ''
  }));
  return { vendors: masterVendors, total, hasMore: (offset + masterVendors.length) < total };
}

export async function getPOsOnly(options, session) {
  requireAuth(session);
  const [pos, total] = await Promise.all([
    POService.getAllPOs(options),
    POService.getPOCount()
  ]);
  const limit = options?.limit === 0 ? 100000 : (options?.limit ?? 100);
  const offset = options?.offset ?? 0;
  const mappedPOs = pos.map(p => ({
    po_no: p.po_no,
    vendor_name: p.vendor_name,
    project: p.project,
    po_date: p.po_date || '',
    expected_delivery_date: p.expected_delivery_date || '',
    category: p.category || '',
    po_value: p.po_value,
    paid: p.legacy_paid || p.paid || 0,
    balance: (Number(p.po_value) || 0) - (Number(p.legacy_paid || p.paid) || 0),
    total_invoiced: Number(p.total_invoiced || 0),
    invoice_count: Number(p.invoice_count || 0),
    status: p.approval_status || p.status || 'Draft',
    approval_status: p.approval_status || p.status || 'Draft',
    payment_status: p.payment_status || 'Unpaid',
    payment_eligible: isPOEligibleForPayment(p),
    terms: p.terms || '',
    payment_delivery_terms: p.payment_delivery_terms || '',
    general_terms: p.general_terms || '',
    tds_section: p.tds_section || '',
    tds_pct: Number(p.tds_pct) || 0,
    tds_amount: Number(p.tds_amount) || 0,
    gst_total: Number(p.gst_total) || 0,
    gst_mode: p.gst_mode || 'inter',
    vendor_code: p.vendor_code || p.vendor_key || '',
    vendor_key: p.vendor_key || p.vendor_code || '',
    vendor: p.vendor_name || '',
    vendor_id: p.vendor_id || ''
  }));
  return { pos: mappedPOs, total, hasMore: (offset + mappedPOs.length) < total };
}

export async function getPaymentsOnly(options, session) {
  requireAuth(session);
  const payments = await listPaymentRequests(options, session);
  const limit = options?.limit === 0 ? 100000 : (options?.limit ?? 100);
  const offset = options?.offset ?? 0;
  return { payments, hasMore: payments.length >= limit };
}
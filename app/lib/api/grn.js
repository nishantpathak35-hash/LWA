// Domain: Goods Receipt Notes (GRN) -> Finance Approve & Convert to Invoice
import { queryAll, queryGet, queryRun } from '../db.js';
import { AuthService } from '../../../src/modules/core/services/AuthService.ts';
import { InvoiceRepository } from '../../../src/modules/invoices/repositories/InvoiceRepository.ts';
import { PORepository } from '../../../src/modules/purchase-orders/repositories/PORepository.ts';
import { isPOAcceptingInvoices } from '../../../src/modules/invoices/services/InvoiceService.ts';
import { uploadAttachment } from './attachments.js';
import { createNotifications } from './notifications.js';
import { logAudit } from './core.js';
import { isSuperAdmin } from '../config.js';
import { hasUserPermission } from '../permissions.js';

function getISTToday() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
}

function makeCode(prefix) {
  const yr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).getUTCFullYear();
  const rnd = Math.floor(1000 + Math.random() * 9000);
  const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${prefix}-${yr}-${rnd}${tag}`;
}

function isFinanceReviewer(session) {
  if (!session?.email) return false;
  if (isSuperAdmin(session.email)) return true;
  const roles = (session.roles || []).map(r => String(r || '').toLowerCase().trim());
  return roles.some(r => ['admin', 'director', 'finance', 'accountant'].includes(r));
}

function requireFinanceReviewer(session) {
  AuthService.requireAuth(session);
  if (!isFinanceReviewer(session)) {
    throw new Error('AUTH: Only Finance, Accountant, Director, or Admin can perform this GRN action.');
  }
}

let _grnInitPromise = null;
export async function ensureGrnTables() {
  if (_grnInitPromise) return _grnInitPromise;
  _grnInitPromise = (async () => {
    const ddl = [
      `CREATE TABLE IF NOT EXISTS goods_receipts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        grn_no TEXT UNIQUE NOT NULL,
        po_no TEXT NOT NULL,
        project TEXT,
        vendor_code TEXT,
        vendor_name TEXT,
        received_date TEXT NOT NULL,
        challan_no TEXT,
        invoice_number TEXT,
        invoice_photo_url TEXT,
        invoice_photo_name TEXT,
        material_photo_url TEXT,
        material_photo_name TEXT,
        remarks TEXT,
        status TEXT DEFAULT 'pending',
        submitted_by TEXT,
        submitted_at TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        review_remarks TEXT,
        converted_invoice_id TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS goods_receipt_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        grn_id INTEGER NOT NULL,
        po_item_id INTEGER,
        description TEXT NOT NULL,
        unit TEXT,
        ordered_qty REAL DEFAULT 0,
        received_qty REAL NOT NULL,
        condition TEXT DEFAULT 'good'
      )`,
      `CREATE INDEX IF NOT EXISTS idx_grn_status_date ON goods_receipts(status, received_date DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_grn_po ON goods_receipts(po_no, status)`,
      `CREATE INDEX IF NOT EXISTS idx_grn_items_grn ON goods_receipt_items(grn_id)`
    ];
    for (const sql of ddl) {
      await queryRun(sql).catch(() => {});
    }
  })();
  return _grnInitPromise;
}

async function getCumulativeReceivedMap(poNo, excludeGrnId = null) {
  const rows = (await queryAll(
    `SELECT gi.po_item_id, LOWER(TRIM(gi.description)) as desc_key, COALESCE(SUM(gi.received_qty), 0) as total_received
     FROM goods_receipt_items gi
     JOIN goods_receipts g ON g.id = gi.grn_id
     WHERE LOWER(TRIM(g.po_no)) = LOWER(TRIM(?))
       AND g.status != 'rejected'
       ${excludeGrnId ? 'AND g.id != ?' : ''}
     GROUP BY gi.po_item_id, LOWER(TRIM(gi.description))`,
    excludeGrnId ? [poNo, Number(excludeGrnId)] : [poNo]
  )) || [];

  const byId = new Map();
  const byDesc = new Map();
  for (const r of rows) {
    if (r.po_item_id != null) byId.set(Number(r.po_item_id), Number(r.total_received || 0));
    if (r.desc_key) byDesc.set(String(r.desc_key), Number(r.total_received || 0));
  }
  return { byId, byDesc };
}

export async function listPOOptionsForGRN(session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  // Intentionally returns ONLY non-financial PO identifiers for site GRN capture
  const rows = (await queryAll(
    `SELECT po_no, vendor_name, project, COALESCE(approval_status, status, 'Open') as status
     FROM purchase_orders
     WHERE LOWER(COALESCE(approval_status, status, '')) NOT IN ('draft', 'rejected', 'cancelled', 'canceled')
     ORDER BY COALESCE(po_date, created_at) DESC
     LIMIT 300`
  )) || [];
  return rows.map(r => ({
    po_no: r.po_no || '',
    vendor_name: r.vendor_name || '',
    project: r.project || '',
    status: r.status || 'Open'
  }));
}

export async function getPOItemsForGRN(poNo, session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  const cleanPoNo = String(poNo || '').trim();
  if (!cleanPoNo) return { po: null, items: [] };

  const po = await PORepository.findById(cleanPoNo);
  if (!po) throw new Error(`Purchase Order "${cleanPoNo}" not found.`);

  const canSeeRates = isFinanceReviewer(session) ||
    (session?.roles || []).some(r => ['proc', 'procurement'].includes(String(r || '').toLowerCase().trim()));

  const rawItems = (await PORepository.findItemsByPoNo(po.po_no)) || [];
  const { byId, byDesc } = await getCumulativeReceivedMap(po.po_no);

  const items = rawItems.map(it => {
    const ordered = Number(it.qty || 0);
    const already = it.id != null && byId.has(Number(it.id))
      ? byId.get(Number(it.id))
      : (byDesc.get(String(it.description || '').trim().toLowerCase()) || 0);
    const base = {
      po_item_id: it.id ?? null,
      description: it.description || '',
      unit: it.unit || 'Nos',
      ordered_qty: ordered,
      already_received_qty: already,
      remaining_qty: Math.max(0, Math.round((ordered - already) * 1000) / 1000)
    };
    if (canSeeRates) {
      base.rate = Number(it.rate || 0);
      base.tax_pct = Number(it.tax_pct || 0);
    }
    return base;
  });

  const safePo = canSeeRates ? po : {
    po_no: po.po_no,
    vendor_name: po.vendor_name,
    project: po.project,
    status: po.approval_status || po.status
  };

  return { po: safePo, items };
}

export async function listGRNs(filters = {}, session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  const f = filters || {};
  const canAll = isFinanceReviewer(session) || hasUserPermission(session, 'purchase_orders');

  let sql = `
    SELECT g.*,
           COUNT(gi.id) as item_count,
           COALESCE(SUM(gi.received_qty), 0) as total_received_qty
    FROM goods_receipts g
    LEFT JOIN goods_receipt_items gi ON gi.grn_id = g.id
    WHERE 1=1
  `;
  const args = [];

  if (!canAll) {
    sql += ` AND LOWER(TRIM(COALESCE(g.submitted_by, ''))) = LOWER(TRIM(?))`;
    args.push(session.email);
  }
  if (f.status && f.status !== 'all') {
    sql += ` AND g.status = ?`;
    args.push(f.status);
  }
  if (f.po_no) {
    sql += ` AND LOWER(TRIM(g.po_no)) = LOWER(TRIM(?))`;
    args.push(f.po_no);
  }
  if (f.project && f.project !== 'all') {
    sql += ` AND LOWER(TRIM(COALESCE(g.project, ''))) = LOWER(TRIM(?))`;
    args.push(f.project);
  }
  if (f.search && String(f.search).trim()) {
    const q = `%${String(f.search).trim().toLowerCase()}%`;
    sql += ` AND (LOWER(g.grn_no) LIKE ? OR LOWER(g.po_no) LIKE ? OR LOWER(COALESCE(g.vendor_name, '')) LIKE ? OR LOWER(COALESCE(g.challan_no, '')) LIKE ? OR LOWER(COALESCE(g.invoice_number, '')) LIKE ? OR LOWER(COALESCE(g.project, '')) LIKE ?)`;
    args.push(q, q, q, q, q, q);
  }

  const limit = Math.min(300, Math.max(1, Number(f.limit || 100)));
  const offset = Math.max(0, Number(f.offset || 0));
  sql += ` GROUP BY g.id ORDER BY CASE WHEN g.status = 'pending' THEN 0 WHEN g.status = 'sent_back' THEN 1 ELSE 2 END, g.created_at DESC LIMIT ? OFFSET ?`;
  args.push(limit, offset);

  return (await queryAll(sql, args)) || [];
}

export async function getGRNDetail(grnId, session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  const grn = await queryGet(`SELECT * FROM goods_receipts WHERE id = ? OR grn_no = ?`, [Number(grnId) || -1, String(grnId || '')]);
  if (!grn) throw new Error('GRN not found');

  const canView = isFinanceReviewer(session) ||
    hasUserPermission(session, 'purchase_orders') ||
    String(grn.submitted_by || '').trim().toLowerCase() === String(session.email || '').trim().toLowerCase();
  if (!canView) {
    throw new Error('AUTH: Unauthorized access to this GRN.');
  }

  const [items, poRaw] = await Promise.all([
    queryAll(`SELECT * FROM goods_receipt_items WHERE grn_id = ? ORDER BY id ASC`, [grn.id]),
    PORepository.findById(grn.po_no).catch(() => null)
  ]);

  const canSeeFinancials = isFinanceReviewer(session) ||
    (session?.roles || []).some(r => ['proc', 'procurement'].includes(String(r || '').toLowerCase().trim()));

  const po = !poRaw ? null : (canSeeFinancials ? poRaw : {
    po_no: poRaw.po_no,
    vendor_name: poRaw.vendor_name,
    project: poRaw.project,
    status: poRaw.approval_status || poRaw.status
  });

  return { grn, items: items || [], po };
}

export async function submitGRN(payload, session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  const d = payload || {};
  const poNo = String(d.po_no || '').trim();
  if (!poNo) throw new Error('Purchase Order is required.');

  const po = await PORepository.findById(poNo);
  if (!po) throw new Error(`Purchase Order "${poNo}" not found.`);
  if (!isPOAcceptingInvoices(po)) {
    throw new Error(`GRN can only be submitted against Open, Approved, or Active POs. PO "${poNo}" status is "${po.approval_status || po.status}".`);
  }

  if (!d.invoicePhotoData || !d.invoicePhotoName) {
    throw new Error('Vendor invoice / challan photo is required.');
  }

  // Per approved plan: PO line items are REQUIRED when the PO has items
  const poItems = (await PORepository.findItemsByPoNo(po.po_no)) || [];
  const rawLines = Array.isArray(d.items) ? d.items : [];
  const validLines = rawLines
    .map(it => ({
      po_item_id: it.po_item_id != null ? Number(it.po_item_id) : null,
      description: String(it.description || '').trim(),
      unit: String(it.unit || 'Nos').trim(),
      ordered_qty: Number(it.ordered_qty || 0),
      received_qty: Number(it.received_qty || 0),
      condition: ['good', 'damaged', 'short'].includes(it.condition) ? it.condition : 'good'
    }))
    .filter(it => it.description && it.received_qty > 0);

  if (poItems.length > 0 && validLines.length === 0) {
    throw new Error('Please enter received quantity for at least one PO line item.');
  }
  if (validLines.length === 0) {
    throw new Error('At least one received line item with quantity > 0 is required.');
  }

  const grnNo = makeCode('GRN');
  const receivedDate = d.received_date || getISTToday();

  // Upload invoice photo (required) & material photo (optional) to Cloudinary
  const invUpload = await uploadAttachment({
    entityType: 'grn',
    entityId: grnNo,
    fileName: d.invoicePhotoName,
    fileType: d.invoicePhotoType || 'image/jpeg',
    fileSize: d.invoicePhotoSize || Math.ceil(String(d.invoicePhotoData).length * 0.75),
    fileData: d.invoicePhotoData
  }, session);

  let matUrl = null;
  let matName = null;
  if (d.materialPhotoData && d.materialPhotoName) {
    const matUpload = await uploadAttachment({
      entityType: 'grn',
      entityId: grnNo,
      fileName: d.materialPhotoName,
      fileType: d.materialPhotoType || 'image/jpeg',
      fileSize: d.materialPhotoSize || Math.ceil(String(d.materialPhotoData).length * 0.75),
      fileData: d.materialPhotoData
    }, session);
    matUrl = matUpload.url;
    matName = d.materialPhotoName;
  }

  const nowIso = new Date().toISOString();
  const res = await queryRun(
    `INSERT INTO goods_receipts (
      grn_no, po_no, project, vendor_code, vendor_name, received_date,
      challan_no, invoice_number, invoice_photo_url, invoice_photo_name,
      material_photo_url, material_photo_name, remarks, status,
      submitted_by, submitted_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    [
      grnNo,
      po.po_no,
      po.project || '',
      po.vendor_code || po.vendor_key || '',
      po.vendor_name || '',
      receivedDate,
      String(d.challan_no || '').trim() || null,
      String(d.invoice_number || '').trim() || null,
      invUpload.url,
      d.invoicePhotoName,
      matUrl,
      matName,
      String(d.remarks || '').trim() || null,
      session.email,
      nowIso,
      nowIso,
      nowIso
    ]
  );

  const grnId = res.lastInsertRowid;
  for (const line of validLines) {
    await queryRun(
      `INSERT INTO goods_receipt_items (grn_id, po_item_id, description, unit, ordered_qty, received_qty, condition)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [grnId, line.po_item_id, line.description, line.unit, line.ordered_qty, line.received_qty, line.condition]
    );
  }

  await logAudit(session.email, 'GRN Submitted', `${grnNo} submitted for PO ${po.po_no} (${validLines.length} item(s))`, 'GRN');

  // Notify finance/admin team (non-blocking)
  try {
    const reviewers = (await queryAll(
      `SELECT email FROM users WHERE COALESCE(active, 1) = 1 AND (LOWER(COALESCE(roles, '')) LIKE '%finance%' OR LOWER(COALESCE(roles, '')) LIKE '%accountant%' OR LOWER(COALESCE(roles, '')) LIKE '%admin%')`
    )) || [];
    const recipients = Array.from(new Set(reviewers.map(r => r.email).filter(e => e && e.toLowerCase() !== session.email.toLowerCase())));
    if (recipients.length > 0) {
      await createNotifications({
        recipients,
        type: 'grn_submitted',
        title: `New Site GRN: ${grnNo}`,
        body: `${po.po_no} (${po.vendor_name || 'Vendor'}) — ${validLines.length} item(s) received on ${receivedDate}. Ready for invoice conversion.`,
        recordType: 'GRN',
        recordId: String(grnId),
        actorEmail: session.email,
        actorName: session.name || session.email
      });
    }
  } catch {}

  return { ok: true, id: grnId, grn_no: grnNo, invoice_photo_url: invUpload.url };
}

export async function updateGRN(grnId, payload, session) {
  AuthService.requireAuth(session);
  await ensureGrnTables();
  const grn = await queryGet(`SELECT * FROM goods_receipts WHERE id = ?`, [Number(grnId)]);
  if (!grn) throw new Error('GRN not found');

  const isOwner = String(grn.submitted_by || '').trim().toLowerCase() === String(session.email || '').trim().toLowerCase();
  if (!isOwner && !isFinanceReviewer(session)) {
    throw new Error('AUTH: Only the submitter or Finance can update this GRN.');
  }
  if (!['pending', 'sent_back'].includes(grn.status)) {
    throw new Error(`Cannot edit GRN in "${grn.status}" status.`);
  }

  const d = payload || {};
  let invUrl = grn.invoice_photo_url;
  let invName = grn.invoice_photo_name;
  if (d.invoicePhotoData && d.invoicePhotoName) {
    const invUpload = await uploadAttachment({
      entityType: 'grn',
      entityId: grn.grn_no,
      fileName: d.invoicePhotoName,
      fileType: d.invoicePhotoType || 'image/jpeg',
      fileSize: d.invoicePhotoSize || Math.ceil(String(d.invoicePhotoData).length * 0.75),
      fileData: d.invoicePhotoData
    }, session);
    invUrl = invUpload.url;
    invName = d.invoicePhotoName;
  }

  let matUrl = grn.material_photo_url;
  let matName = grn.material_photo_name;
  if (d.materialPhotoData && d.materialPhotoName) {
    const matUpload = await uploadAttachment({
      entityType: 'grn',
      entityId: grn.grn_no,
      fileName: d.materialPhotoName,
      fileType: d.materialPhotoType || 'image/jpeg',
      fileSize: d.materialPhotoSize || Math.ceil(String(d.materialPhotoData).length * 0.75),
      fileData: d.materialPhotoData
    }, session);
    matUrl = matUpload.url;
    matName = d.materialPhotoName;
  }

  await queryRun(
    `UPDATE goods_receipts
     SET received_date = ?, challan_no = ?, invoice_number = ?, remarks = ?,
         invoice_photo_url = ?, invoice_photo_name = ?, material_photo_url = ?, material_photo_name = ?,
         status = 'pending', updated_at = ?
     WHERE id = ?`,
    [
      d.received_date || grn.received_date,
      d.challan_no !== undefined ? (String(d.challan_no || '').trim() || null) : grn.challan_no,
      d.invoice_number !== undefined ? (String(d.invoice_number || '').trim() || null) : grn.invoice_number,
      d.remarks !== undefined ? (String(d.remarks || '').trim() || null) : grn.remarks,
      invUrl, invName, matUrl, matName,
      new Date().toISOString(),
      grn.id
    ]
  );

  if (Array.isArray(d.items)) {
    const validLines = d.items
      .map(it => ({
        po_item_id: it.po_item_id != null ? Number(it.po_item_id) : null,
        description: String(it.description || '').trim(),
        unit: String(it.unit || 'Nos').trim(),
        ordered_qty: Number(it.ordered_qty || 0),
        received_qty: Number(it.received_qty || 0),
        condition: ['good', 'damaged', 'short'].includes(it.condition) ? it.condition : 'good'
      }))
      .filter(it => it.description && it.received_qty > 0);
    if (validLines.length === 0) throw new Error('At least one received line item with quantity > 0 is required.');
    await queryRun(`DELETE FROM goods_receipt_items WHERE grn_id = ?`, [grn.id]);
    for (const line of validLines) {
      await queryRun(
        `INSERT INTO goods_receipt_items (grn_id, po_item_id, description, unit, ordered_qty, received_qty, condition)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [grn.id, line.po_item_id, line.description, line.unit, line.ordered_qty, line.received_qty, line.condition]
      );
    }
  }

  await logAudit(session.email, 'GRN Resubmitted', `${grn.grn_no} updated and resubmitted`, 'GRN');
  return { ok: true, id: grn.id, status: 'pending' };
}

export async function reviewGRN(grnId, action, remarks = '', session) {
  requireFinanceReviewer(session);
  await ensureGrnTables();
  if (!['send_back', 'reject'].includes(action)) {
    throw new Error('Action must be "send_back" or "reject". Use convertGRNToInvoice to approve & convert.');
  }
  const grn = await queryGet(`SELECT * FROM goods_receipts WHERE id = ?`, [Number(grnId)]);
  if (!grn) throw new Error('GRN not found');
  if (grn.status !== 'pending') {
    throw new Error(`GRN is already "${grn.status}".`);
  }

  const nextStatus = action === 'send_back' ? 'sent_back' : 'rejected';
  const upd = await queryRun(
    `UPDATE goods_receipts SET status = ?, reviewed_by = ?, reviewed_at = ?, review_remarks = ?, updated_at = ?
     WHERE id = ? AND status = 'pending'`,
    [nextStatus, session.email, new Date().toISOString(), String(remarks || '').trim(), new Date().toISOString(), grn.id]
  );
  if ((upd?.rowsAffected ?? upd?.changes ?? 1) === 0) {
    throw new Error('GRN has already been processed.');
  }

  await logAudit(session.email, nextStatus === 'sent_back' ? 'GRN Sent Back' : 'GRN Rejected', `${grn.grn_no}: ${remarks || ''}`, 'GRN');

  if (grn.submitted_by) {
    try {
      await createNotifications({
        recipients: [grn.submitted_by],
        type: nextStatus === 'sent_back' ? 'grn_sent_back' : 'grn_rejected',
        title: `GRN ${nextStatus === 'sent_back' ? 'Sent Back' : 'Rejected'}: ${grn.grn_no}`,
        body: remarks?.trim() || `PO ${grn.po_no} — please review.`,
        recordType: 'GRN',
        recordId: String(grn.id),
        actorEmail: session.email,
        actorName: session.name || session.email
      });
    } catch {}
  }

  return { ok: true, status: nextStatus };
}

export async function convertGRNToInvoice(grnId, invoicePayload = {}, session) {
  requireFinanceReviewer(session);
  await ensureGrnTables();

  const grn = await queryGet(`SELECT * FROM goods_receipts WHERE id = ?`, [Number(grnId)]);
  if (!grn) throw new Error('GRN not found');
  if (grn.status === 'converted' || grn.converted_invoice_id) {
    throw new Error(`GRN ${grn.grn_no} has already been converted to invoice ${grn.converted_invoice_id}.`);
  }
  if (grn.status !== 'pending') {
    throw new Error(`Only pending GRNs can be converted. Current status: "${grn.status}".`);
  }

  const invNumber = String(invoicePayload.invoiceNumber || grn.invoice_number || '').trim();
  const invDate = String(invoicePayload.invoiceDate || grn.received_date || getISTToday()).trim();
  const subtotal = Number(invoicePayload.subtotal || 0);
  const cgst = Number(invoicePayload.cgstAmount || 0);
  const sgst = Number(invoicePayload.sgstAmount || 0);
  const igst = Number(invoicePayload.igstAmount || 0);
  const taxAmount = invoicePayload.taxAmount !== undefined ? Number(invoicePayload.taxAmount || 0) : (cgst + sgst + igst);
  const invoiceTotal = Number(invoicePayload.invoiceTotal || (subtotal + taxAmount));

  if (!invNumber) throw new Error('Invoice Number is required to convert GRN.');
  if (!Number.isFinite(invoiceTotal) || invoiceTotal <= 0) throw new Error('Valid Invoice Total amount is required.');

  const duplicate = await InvoiceRepository.checkDuplicateInvoice(grn.vendor_code, invNumber);
  if (duplicate) {
    throw new Error(`Invoice Number "${invNumber}" already exists for vendor "${grn.vendor_name}".`);
  }

  const po = await PORepository.findById(grn.po_no);
  const invoiceId = makeCode('INV');

  // Reuse existing Cloudinary attachment row without re-uploading (saves storage & bandwidth!)
  const existingAttIdMatch = String(grn.invoice_photo_url || '').match(/\/api\/attachments\/(\d+)/);
  if (existingAttIdMatch) {
    const srcAtt = await queryGet(`SELECT file_name, file_type, file_size, file_data FROM attachments WHERE id = ?`, [Number(existingAttIdMatch[1])]);
    if (srcAtt?.file_data) {
      await queryRun(
        `INSERT INTO attachments (entity_type, entity_id, file_name, file_type, file_size, file_data, uploaded_by)
         VALUES ('invoice', ?, ?, ?, ?, ?, ?)`,
        [invoiceId, srcAtt.file_name, srcAtt.file_type || 'image/jpeg', srcAtt.file_size || 0, srcAtt.file_data, session.email]
      );
    }
  }

  const combinedRemarks = [
    invoicePayload.remarks ? String(invoicePayload.remarks).trim() : '',
    `Converted from ${grn.grn_no}${grn.challan_no ? ` (Challan: ${grn.challan_no})` : ''}`
  ].filter(Boolean).join(' • ');

  // Per user choice #3: Converted invoice starts as 'Submitted'
  await InvoiceRepository.create({
    invoice_id: invoiceId,
    invoice_number: invNumber,
    invoice_date: invDate,
    vendor_id: po?.vendor_id || null,
    vendor_code: grn.vendor_code || po?.vendor_code || po?.vendor_key || '',
    vendor_name: grn.vendor_name || po?.vendor_name || '',
    po_no: grn.po_no,
    project: grn.project || po?.project || '',
    subtotal,
    tax_amount: taxAmount,
    cgst_amount: cgst,
    sgst_amount: sgst,
    igst_amount: igst,
    place_of_supply: String(invoicePayload.placeOfSupply || '').trim(),
    invoice_total: invoiceTotal,
    status: 'Submitted',
    source: 'grn_conversion',
    uploaded_by: session.email,
    uploaded_by_type: 'internal',
    remarks: combinedRemarks,
    submitted_at: new Date().toISOString()
  });

  const nowIso = new Date().toISOString();
  await queryRun(
    `UPDATE goods_receipts
     SET status = 'converted', converted_invoice_id = ?, invoice_number = ?,
         reviewed_by = ?, reviewed_at = ?, review_remarks = ?, updated_at = ?
     WHERE id = ?`,
    [invoiceId, invNumber, session.email, nowIso, String(invoicePayload.remarks || 'Converted to Invoice').trim(), nowIso, grn.id]
  );

  await logAudit(session.email, 'GRN Converted to Invoice', `${grn.grn_no} -> Invoice ${invNumber} (${invoiceId}, ₹${invoiceTotal})`, 'GRN');

  if (grn.submitted_by) {
    try {
      await createNotifications({
        recipients: [grn.submitted_by],
        type: 'grn_converted',
        title: `GRN Converted: ${grn.grn_no}`,
        body: `Converted to Invoice ${invNumber} (₹${invoiceTotal.toLocaleString('en-IN')}) — status: Submitted.`,
        recordType: 'GRN',
        recordId: String(grn.id),
        actorEmail: session.email,
        actorName: session.name || session.email
      });
    } catch {}
  }

  return { ok: true, grn_id: grn.id, grn_no: grn.grn_no, invoice_id: invoiceId, invoice_number: invNumber, status: 'Submitted' };
}

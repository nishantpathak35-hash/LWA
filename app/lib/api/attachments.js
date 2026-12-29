// Domain: attachments
import { queryAll, queryGet, queryRun, withWriteTransaction } from '../db.js';
import { AuthService } from '../../../src/modules/core/services/AuthService';
import { logAudit } from './core.js';
import { isSuperAdmin } from '../config.js';
import { hasUserPermission } from '../permissions.js';
import { v2 as cloudinary } from 'cloudinary';

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

function requireAuth(session) {
  AuthService.requireAuth(session);
}

function cloudinaryAsset(value) {
  if (typeof value !== 'string' || !value.startsWith('https://res.cloudinary.com/')) return null;
  const url = new URL(value);
  const match = url.pathname.match(/^\/([^/]+)\/(image|video|raw)\/(authenticated|upload)(?:\/s--[^/]+--)?\/v(\d+)\/(.+)$/);
  if (!match || match[1] !== process.env.CLOUDINARY_CLOUD_NAME) return null;
  const [, , resourceType, type, version, path] = match;
  const name = decodeURIComponent(path);
  const publicId = resourceType === 'raw' ? name : name.replace(/\.[^./]+$/, '');
  return { publicId, path: name, resourceType, type, version };
}

export function attachmentDeliveryUrl(value) {
  const asset = cloudinaryAsset(value);
  if (!asset) throw new Error('Unsupported attachment storage location');
  return cloudinary.url(asset.path, {
    secure: true, sign_url: true, resource_type: asset.resourceType, type: asset.type, version: asset.version
  });
}

export function attachmentPrivateDownloadUrl(value) {
  const asset = cloudinaryAsset(value);
  if (!asset) throw new Error('Unsupported attachment storage location');
  const extMatch = asset.path.match(/\.([^./]+)$/);
  const format = asset.resourceType === 'raw' ? '' : (extMatch ? extMatch[1] : '');
  return cloudinary.utils.private_download_url(asset.publicId, format, {
    resource_type: asset.resourceType,
    type: asset.type
  });
}

async function deleteStoredAsset(value) {
  const asset = cloudinaryAsset(value);
  if (asset) await cloudinary.uploader.destroy(asset.publicId, {
    resource_type: asset.resourceType, type: asset.type, invalidate: true
  });
}

export async function deleteEntityAttachments(entityType, entityId) {
  await ensureAttachmentsTable();
  const attachments = await queryAll(
    `SELECT id, file_data, file_name FROM attachments WHERE entity_type = ? AND entity_id = ?`,
    [entityType, entityId]
  );
  for (const att of attachments) {
    await deleteStoredAsset(att.file_data);
    await queryRun(`DELETE FROM attachments WHERE id = ?`, [att.id]);
  }
}

let _attachmentsTablePromise = null;
async function ensureAttachmentsTable() {
  if (_attachmentsTablePromise) return _attachmentsTablePromise;
  _attachmentsTablePromise = (async () => {
    try {
      await queryRun(`
        CREATE TABLE IF NOT EXISTS attachments (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT    NOT NULL,
          entity_id   TEXT    NOT NULL,
          file_name   TEXT    NOT NULL,
          file_type   TEXT,
          file_size   INTEGER DEFAULT 0,
          file_data   TEXT,
          uploaded_by TEXT,
          created_at  TEXT    DEFAULT (datetime('now'))
        )
      `);
    } catch (err) {
      // Table already exists or DB read-only
    }
  })();
  return _attachmentsTablePromise;
}

async function prepareAttachment(payload, session) {
  requireAuth(session);
  const { entityType, entityId, fileName, fileType, fileSize, fileData } = payload;
  if (!entityType || !entityId || !fileName || !fileData) {
    throw new Error('Missing required attachment fields: entityType, entityId, fileName, fileData are all required.');
  }
  if (fileSize > 3.5 * 1024 * 1024) {
    throw new Error('File exceeds 3.5 MB limit. Please select a smaller file.');
  }

  await ensureAttachmentsTable();

  // Strip redundant Data URI header (e.g. "data:application/pdf;base64,") if present
  let cleanFileData = fileData;
  if (typeof cleanFileData === 'string' && cleanFileData.includes(',')) {
    cleanFileData = cleanFileData.split(',')[1];
  }

  if (typeof cleanFileData !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanFileData)) throw new Error('Invalid file data');
  const bytes = Buffer.from(cleanFileData, 'base64');
  if (!bytes.length || bytes.length > 3.5 * 1024 * 1024) throw new Error('File must be between 1 byte and 3.5 MB');
  let dataToStore = cleanFileData; // Default to raw fileData if Cloudinary is not configured

  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    try {
      const dataUri = `data:${fileType || 'application/octet-stream'};base64,${cleanFileData}`;
      const uploadResult = await cloudinary.uploader.upload(dataUri, {
        folder: `erp_attachments/${entityType}/${entityId}`,
        resource_type: 'raw',
        type: 'authenticated'
      });
      dataToStore = uploadResult.secure_url;
    } catch (err) {
      throw new Error('Failed to upload file to Cloudinary: ' + err.message);
    }
  }

  return { entityType, entityId, fileName, fileType, size: bytes.length, dataToStore };
}

async function insertAttachment(file, session) {
  const { entityType, entityId, fileName, fileType, size, dataToStore } = file;
  const inserted = await queryRun(
    `INSERT INTO attachments (entity_type, entity_id, file_name, file_type, file_size, file_data, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [entityType, entityId, fileName, fileType || '', size, dataToStore, session.email]
  );

  await logAudit(session.email, 'Attachment Uploaded', `Uploaded "${fileName}" to ${entityType}/${entityId}`);
  return { ok: true, url: `/api/attachments/${inserted.lastInsertRowid}` };
}

export async function uploadAttachment(payload, session) {
  return insertAttachment(await prepareAttachment(payload, session), session);
}

export async function replaceInvoiceAttachment(payload, session, updateInvoice) {
  const file = await prepareAttachment(payload, session);
  const previous = await withWriteTransaction(async () => {
    const oldFiles = await queryAll('SELECT id, file_data FROM attachments WHERE entity_type = ? AND entity_id = ?', [file.entityType, file.entityId]);
    await updateInvoice();
    await insertAttachment(file, session);
    for (const old of oldFiles) await queryRun('DELETE FROM attachments WHERE id = ?', [old.id]);
    return oldFiles;
  });
  for (const old of previous) {
    try { await deleteStoredAsset(old.file_data); }
    catch { console.warn('Storage cleanup pending for replaced attachment', old.id); }
  }
}

export async function attachmentAccess(session, type, id) {
  const roles = session?.roles || [];
  const vendor = session?.user_type === 'vendor';
  if (!session?.email) return null;
  if (!vendor && (isSuperAdmin(session.email) || roles.some(r => ['admin', 'director'].includes(r)))) return 'manage';
  const po = type === 'po' || type === 'purchase_order';
  const financeDoc = po || ['invoice', 'credit_note', 'grn'].includes(type);
  const procurement = roles.some(r => ['proc', 'procurement'].includes(r));
  const hrAllowed = roles.some(r => ['hr', 'hr_admin', 'operations'].includes(r));
  const financeAllowed = roles.some(r => ['finance', 'accountant'].includes(r));
  if (!vendor && type === 'grn') {
    if (financeAllowed || procurement || hrAllowed) return 'manage';
    const grnRow = await queryGet('SELECT submitted_by, project FROM goods_receipts WHERE grn_no = ?', [id]).catch(() => null);
    if (grnRow?.submitted_by?.toLowerCase() === session.email.toLowerCase()) return 'project';
    return null;
  }
  if (!vendor && ['hrms_document', 'hrms_expense', 'hrms_tax'].includes(type)) {
    if (hrAllowed) return 'manage';
    if (
      type === 'hrms_expense' &&
      (financeAllowed || hasUserPermission(session, 'expense_approve') || hasUserPermission(session, 'expense_mark_paid'))
    ) {
      return 'manage';
    }
    if (type === 'hrms_tax' && (financeAllowed || hasUserPermission(session, 'view_tax_compliance'))) {
      return 'manage';
    }
    const empScope = await queryGet(
      `SELECT employee_id FROM site_employees
       WHERE employee_id = ?
         AND (LOWER(email) = LOWER(?) OR LOWER(user_email) = LOWER(?) OR LOWER(reporting_manager) = LOWER(?))`,
      [id, session.email, session.email, session.email]
    );
    return empScope ? 'project' : null;
  }
  if (!vendor && (financeDoc || ['vendor', 'vendor_onboarding'].includes(type)) &&
      (procurement || (financeDoc && roles.some(r => ['finance', 'accountant'].includes(r))))) return 'manage';

  let parent;
  if (po) parent = await queryGet('SELECT vendor_code, vendor_key, project FROM purchase_orders WHERE po_no = ?', [id]);
  else if (type === 'invoice') parent = await queryGet(
    'SELECT i.vendor_code, i.uploaded_by, p.project FROM invoices i LEFT JOIN purchase_orders p ON p.po_no = i.po_no WHERE i.invoice_id = ?', [id]);
  if (vendor) {
    const code = String(parent?.vendor_code || parent?.vendor_key || '').trim().toLowerCase();
    return code && code === String(session.vendor_code || '').trim().toLowerCase() ? 'read' : null;
  }
  if (parent?.uploaded_by?.toLowerCase() === session.email.toLowerCase()) return 'project';
  const project = ['dpr_photos', 'wpr_photos', 'schedule_renders'].includes(type) ? id : parent?.project;
  if (!project) return null;
  const allocation = await queryGet(
    `SELECT 1 FROM site_employees e JOIN site_project_allocations a ON a.employee_id = e.employee_id
     WHERE LOWER(COALESCE(NULLIF(e.user_email, ''), e.email)) = LOWER(?) AND a.project = ?
     AND e.status = 'active' AND a.status = 'active' AND a.start_date <= date('now')
     AND (NULLIF(a.end_date, '') IS NULL OR a.end_date >= date('now')) LIMIT 1`, [session.email, project]);
  return allocation ? 'project' : null;
}

export async function uploadScopedAttachment(payload, session) {
  if (!await attachmentAccess(session, payload?.entityType, payload?.entityId)) throw new Error('AUTH: Attachment access denied');
  return uploadAttachment(payload, session);
}

export async function getAttachments(payload, session) {
  if (session?.user_type !== 'vendor') requireAuth(session);
  const { entityType, entityId } = payload;
  if (!entityType || !entityId) throw new Error('Missing entity details: entityType and entityId are required.');

  await ensureAttachmentsTable();

  if (!await attachmentAccess(session, entityType, entityId)) throw new Error('AUTH: Attachment access denied');

  return queryAll(
    `SELECT id, entity_type, entity_id, file_name, file_type, file_size, uploaded_by, created_at
     FROM attachments
     WHERE entity_type = ? AND entity_id = ?
     ORDER BY created_at DESC`,
    [entityType, entityId]
  );
}

export async function deleteAttachment(attachmentId, session) {
  requireAuth(session);
  if (!attachmentId) throw new Error('Missing attachment ID.');

  await ensureAttachmentsTable();

  const existing = await queryGet(`SELECT * FROM attachments WHERE id = ?`, [attachmentId]);
  if (!existing) throw new Error('Attachment not found.');

  const access = await attachmentAccess(session, existing.entity_type, existing.entity_id);
  if (access !== 'manage' && !(access === 'project' && existing.uploaded_by?.toLowerCase() === session.email.toLowerCase())) {
    throw new Error('AUTH: Attachment deletion denied');
  }

  await deleteStoredAsset(existing.file_data);
  await queryRun(`DELETE FROM attachments WHERE id = ?`, [attachmentId]);

  await logAudit(
    session.email,
    'Attachment Deleted',
    `Deleted "${existing.file_name}" from ${existing.entity_type}/${existing.entity_id}`
  );

  return { ok: true };
}

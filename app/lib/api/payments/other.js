// Domain: payments
import { queryAll, queryGet, queryRun } from '../../db.js';
import { sendPaymentAdviceEmail } from '../../email.js';
import { PaymentService } from '../../../../src/modules/payments/services/PaymentService';
import { AuthService } from '../../../../src/modules/core/services/AuthService';
import { logAudit } from '../core.js';
import { SYSTEM_FALLBACK_EMAIL, isSuperAdmin } from '../../config.js';
import { hasUserPermission } from '../../permissions.js';
import { listPaymentRequests } from './read.js';
import { getDefaultCCRecipients } from '../settings.js';
import { emitBroadcast } from '../../broadcast.js';
import { createNotification, createNotifications } from '../../api/notifications.js';

function invalidateProjectCache(project) {
  // no-op — kept for call-site compatibility
  return project;
}

function requireAuth(session) {
  AuthService.requireAuth(session);
}


export async function sendPaymentAdvice(rowNumberOrId, emailOverride, session) {
  if (typeof emailOverride === 'string' && emailOverride.toLowerCase() === 'email' && typeof session === 'string') {
    const actualEmail = session;
    session = arguments[3];
    emailOverride = actualEmail;
  } else if (!session && typeof emailOverride === 'object' && emailOverride !== null) {
    session = emailOverride;
    emailOverride = null;
  }
  requireAuth(session);

  let targetId = typeof rowNumberOrId === 'object' && rowNumberOrId !== null
    ? (rowNumberOrId.payment_request_id || rowNumberOrId.pr_id || rowNumberOrId.prId || rowNumberOrId.id)
    : rowNumberOrId;

  if (typeof targetId === 'string') {
    targetId = targetId.replace(/^(TDS|PR)-/i, '').trim();
  }

  let pr = await queryGet(
    `SELECT * FROM payment_requests WHERE pr_id = ? OR CAST(pr_id AS TEXT) = ?`,
    [targetId, String(targetId)]
  );

  if (!pr && !isNaN(Number(targetId))) {
    pr = await queryGet(`SELECT * FROM payment_requests WHERE pr_id = ?`, [Number(targetId)]);
  }

  if (!pr) {
    // Legacy fallback: targetId is a 1-based row index
    const rows = await queryAll(`SELECT * FROM payment_requests ORDER BY pr_id ASC`);
    const idx = Number(targetId) - 1;
    if (idx >= 0 && idx < rows.length) {
      pr = rows[idx];
    }
  }

  if (!pr && typeof targetId === 'string' && targetId.toUpperCase().startsWith('M-')) {
    const mId = Number(targetId.replace(/^[Mm]-/, ''));
    const mp = await queryGet(`
      SELECT mp.*, po.project, po.vendor_name, po.vendor_code
      FROM manual_payments mp
      LEFT JOIN purchase_orders po ON mp.po_no = po.po_no
      WHERE mp.id = ?
    `, [mId]);
    if (mp) {
      pr = {
        pr_id: `M-${mp.id}`,
        po_no: mp.po_no,
        vendor_name: mp.vendor_name,
        vendor_code: mp.vendor_code,
        project: mp.project || 'General',
        approved_amount: mp.amount,
        amount_requested: mp.amount,
        tds_amount: mp.tds_amount || 0,
        stage: 'Remitted',
        remittance: 'Remitted',
        remittance_ref: mp.utr_ref || mp.reference_no || '',
        remittance_date: mp.payment_date || mp.created_at || ''
      };
    }
  }

  if (!pr) throw new Error(`Payment request not found (ID: ${rowNumberOrId})`);

  // CRITICAL: Block Payment Advice for Rejected payouts
  const stage = String(pr.stage || '').toLowerCase();
  if (stage === 'rejected') {
    throw new Error('Payment Advice cannot be generated for rejected payment requests.');
  }
  // Allow for remitted / paid payments
  const isRemitted = stage.includes('remitted') || String(pr.remittance || '').toLowerCase().includes('remitted') || String(pr.government_payment_status || '').toLowerCase() === 'paid';
  if (!isRemitted) {
    throw new Error('Payment Advice can only be sent for successfully remitted payments.');
  }

  // Get vendor email from vendors table
  const vCode = String(pr.vendor_code || pr.vendor_id || '').trim();
  const vName = String(pr.vendor_name || pr.vendor || '').trim();

  const matches = vCode
    ? await queryAll("SELECT * FROM vendors WHERE LOWER(TRIM(vendor_code)) = LOWER(?) LIMIT 2", [vCode])
    : vName ? await queryAll("SELECT * FROM vendors WHERE LOWER(TRIM(legal_name)) = LOWER(?) OR LOWER(TRIM(trade_name)) = LOWER(?) LIMIT 2", [vName, vName]) : [];
  const vendor = matches.length === 1 ? matches[0] : null;
  const toEmail = emailOverride || (vendor?.email || vendor?.contact_email || vendor?.primary_contact_email || pr.vendor_email || '').trim();
  if (!toEmail) throw new Error('No email address found for vendor: ' + (pr.vendor_name || ''));

  const baseAmt = Number((pr.approved_amount ?? pr.amount_requested) || 0);
  const tdsAmt = Number(pr.tds_amount || 0);
  const netAmt = Math.max(0, baseAmt - tdsAmt);

  const cc = await getDefaultCCRecipients(session);

  await sendPaymentAdviceEmail({
    toEmail,
    cc,
    vendorName: pr.vendor_name || 'Vendor',
    poNo: pr.po_no,
    project: pr.project,
    amount: netAmt,
    grossAmount: baseAmt,
    tdsAmount: tdsAmt,
    remittanceRef: pr.remittance_ref || pr.utr || '',
    paymentDate: pr.remittance_date || new Date().toLocaleDateString('en-IN')
  });

  return { ok: true, vendorEmail: toEmail };
}




export async function bulkApprovePayments(ids, approvalData, session) {
  requireAuth(session);
  if (session?.permissions?.pts_payment_approve === false && !isSuperAdmin(session?.email)) {
    throw new Error('AUTH: Payment approval permission is disabled for your account.');
  }
  const effectiveRoles = session?.permissions?.pts_payment_approve === true
    ? Array.from(new Set([...(session?.roles || []), 'admin']))
    : (session?.roles || []);
  const approvedIds = [];
  const failedIds = [];
  const errors = [];

  for (const id of ids) {
    try {
      await PaymentService.approvePaymentRequest(id, session?.email || SYSTEM_FALLBACK_EMAIL, effectiveRoles, approvalData?.tds_configs?.[id] || {});
      approvedIds.push(id);
    } catch (e) {
      failedIds.push(id);
      errors.push(e.message);
    }
  }

  if (approvedIds.length > 0) {
    await emitBroadcast('payment', 'updated', approvedIds.join(','));
    // Async non-blocking notifications
    Promise.resolve().then(async () => {
      const actorName = session?.name || session?.email?.split('@')[0] || 'Approver';
      const actorEmail = session?.email || '';
      for (const id of approvedIds) {
        try {
          const pr = await queryGet(`SELECT * FROM payment_requests WHERE pr_id = ?`, [id]);
          if (pr) {
            const stage = String(pr.stage || '').toLowerCase();
            let nextRole = '';
            if (stage.includes('finance')) nextRole = 'director';
            else if (stage.includes('proc') || stage.includes('maker')) nextRole = 'finance';
            
            await createNotification({
              recipientRole: 'procurement',
              type: 'approved',
              title: `PR #${id} Approved`,
              body: `${actorName} approved payment of ₹${Number(pr.approved_amount || pr.amount_requested || 0).toLocaleString('en-IN')} for ${pr.vendor_name || 'vendor'}`,
              recordType: 'Payment Request',
              recordId: String(id),
              actorName,
              actorEmail
            });

            if (nextRole) {
              await createNotification({
                recipientRole: nextRole,
                type: 'approval_needed',
                title: `PR #${id} Needs Your Approval`,
                body: `₹${Number(pr.approved_amount || pr.amount_requested || 0).toLocaleString('en-IN')} for ${pr.vendor_name || 'vendor'} (${pr.po_no || 'N/A'})`,
                recordType: 'Payment Request',
                recordId: String(id),
                actorName,
                actorEmail
              });
            }
          }
        } catch (nErr) {
          console.warn('Notification error (approve):', nErr.message);
        }
      }
    });
  }

  return {
    ok: failedIds.length === 0,
    approved: approvedIds.map(id => ({ id, ok: true })),
    failed: failedIds.map((id, idx) => ({ id, error: errors[idx] })),
    errors: errors,
    total_approved: approvedIds.length,
    total_failed: failedIds.length
  };
}


export async function bulkRejectPayments(ids, rejectionData, session) {
  requireAuth(session);
  const rejectedIds = [];
  const failedIds = [];
  const errors = [];

  for (const id of ids) {
    try {
      await PaymentService.rejectPaymentRequest(id, session?.email || SYSTEM_FALLBACK_EMAIL, session?.roles || [], rejectionData?.remarks || '');
      rejectedIds.push(id);
    } catch (e) {
      failedIds.push(id);
      errors.push(e.message);
    }
  }

  if (rejectedIds.length > 0) {
    await emitBroadcast('payment', 'updated', rejectedIds.join(','));
    // Notify procurement that their payment was rejected
    const actorName = session?.name || session?.email?.split('@')[0] || 'Approver';
    const actorEmail = session?.email || '';
    for (const id of rejectedIds) {
      await createNotification({
        recipientRole: 'procurement',
        type: 'rejected',
        title: `PR #${id} Rejected`,
        body: `${actorName} rejected the payment request${rejectionData?.remarks ? ': "' + rejectionData.remarks.substring(0, 60) + '"' : ''}`,
        recordType: 'Payment Request',
        recordId: String(id),
        actorName,
        actorEmail
      });
    }
  }

  return {
    ok: failedIds.length === 0,
    rejected: rejectedIds.map(id => ({ id, ok: true })),
    failed: failedIds.map((id, idx) => ({ id, error: errors[idx] })),
    errors: errors,
    total_rejected: rejectedIds.length,
    total_failed: failedIds.length
  };
}


export async function bulkRemitPayments(requestIds, remittanceData, session) {
  requireAuth(session);
  if (session?.permissions?.pts_payment_remit === false && !isSuperAdmin(session?.email)) {
    throw new Error('AUTH: Payment remittance permission is disabled for your account.');
  }
  if (!hasUserPermission(session, 'pts_payment_remit')) {
    PaymentService.requireFinance(session);
  }
  const remittedIds = [];
  const failedIds = [];
  const errors = [];
  const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
  const affectedPoNos = [];

  const utrRef = remittanceData?.utr_ref || '';
  const today = remittanceData?.payment_date || new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  for (const id of ids) {
    try {
      const pr = await queryGet(`SELECT * FROM payment_requests WHERE pr_id = ?`, [id]);
      if (!pr) throw new Error(`Payment request not found: ${id}`);
      
      if (pr.po_no) affectedPoNos.push(pr.po_no);
      
      const paidAmount = Math.max(0, Number((pr.approved_amount ?? pr.amount_requested) || 0) - Number(pr.tds_amount || 0));
      
      await PaymentService.remitPaymentRequest(id, {
        amount: paidAmount,
        utrRef: utrRef,
        paymentDate: today,
        paymentMode: remittanceData?.payment_mode || pr.payment_mode || 'Bank Transfer',
        remarks: remittanceData?.remarks || '',
        expectedVersion: pr.version ?? 1
      }, session);

      remittedIds.push(id);
      invalidateProjectCache(pr.project);
    } catch (e) {
      failedIds.push(id);
      errors.push(e.message);
    }
  }

  if (remittedIds.length > 0) {
    await logAudit(
      session?.email || SYSTEM_FALLBACK_EMAIL,
      'Bulk Remittance',
      'Completed bulk remittance of ' + remittedIds.length + ' payment(s)',
      'Finance'
    );
  }

  if (remittedIds.length > 0) {
    await emitBroadcast('payment', 'updated', remittedIds.join(','));
    // Async non-blocking notifications & auto-dispatch
    Promise.resolve().then(async () => {
      const actorName = session?.name || session?.email?.split('@')[0] || 'Finance';
      const actorEmail = session?.email || '';
      for (const id of remittedIds) {
        try {
          const pr = await queryGet(`SELECT * FROM payment_requests WHERE pr_id = ?`, [id]);
          if (pr) {
            await createNotification({
              recipientRole: 'procurement',
              type: 'remitted',
              title: `Payment Remitted — PR #${id}`,
              body: `₹${Number((pr.approved_amount ?? pr.amount_requested) || 0).toLocaleString('en-IN')} to ${pr.vendor_name || 'vendor'} has been remitted`,
              recordType: 'Payment Request',
              recordId: String(id),
              actorName,
              actorEmail
            });
          }
        } catch (nErr) {
          console.error('Notification error (remit):', nErr.message);
        }
      }

      // Auto-dispatch free Payment Advice email to vendor via Brevo
      for (const id of remittedIds) {
        sendPaymentAdvice(id, null, session).catch(err => {
          console.warn(`[Auto-Advice] Vendor email dispatch for PR #${id}:`, err.message);
        });
      }
    });
  }

  return {
    ok: failedIds.length === 0,
    remitted: remittedIds.length,
    failed: failedIds,
    errors: errors
  };
}

export async function remitPaymentRequest(prId, utrRef = '', remarks = '', session) {
  requireAuth(session);
  const result = await bulkRemitPayments([prId], { utr_ref: utrRef, remarks }, session);
  if (!result.ok && result.errors && result.errors.length > 0) {
    throw new Error(result.errors.join('; '));
  }
  return { ok: true, message: 'Payment remitted successfully' };
}



export async function transitionPaymentWorkflow(payload, session) {
  requireAuth(session);
  const rowNumber = payload.rowNumber || payload.paymentId;
  const action = payload.action || 'approve';
  let result;
  if (action === 'reject') {
    result = await bulkRejectPayments([rowNumber], payload, session);
  } else {
    result = await bulkApprovePayments([rowNumber], payload, session);
  }

  // Fix Bug #3: listPaymentRequests is now properly imported from ./read.js
  const all = await listPaymentRequests({}, session);
  const updated = all.find(p => String(p.id) === String(rowNumber));

  return {
    success: result.ok,
    payment: updated,
    previousState: '',
    newState: updated ? updated.stage : ''
  };
}


export async function setPaymentHold(payload, session) {
  requireAuth(session);
  PaymentService.requireFinance(session);
  const rowNumber = payload.rowNumber || payload.paymentId;
  const incomingHold = String(payload.holdRemarks || '').trim();
  const existing = await queryGet(`SELECT remarks FROM payment_requests WHERE pr_id = ?`, [rowNumber]);
  const prevRemarks = String(existing?.remarks || '').trim();
  const nextRemarks = incomingHold
    ? (prevRemarks ? `${prevRemarks}\n[Hold] ${incomingHold}` : incomingHold)
    : prevRemarks;
  await queryRun(
    `UPDATE payment_requests SET 
      tds_amount = ?, 
      remarks = ? 
     WHERE pr_id = ?`,
    [
      payload.tdsAmount || 0,
      nextRemarks,
      rowNumber
    ]
  );
  await emitBroadcast('payment', 'updated', rowNumber);
  return { ok: true };
}


export async function reconcileRemittedPaymentsToPOLedger(session, targetPoNo = null) {
  PaymentService.requireFinance(session);
  // Fetch all or specific purchase orders
  let pos = [];
  if (targetPoNo) {
    pos = await queryAll(`SELECT po_no, revised_po_value, po_value FROM purchase_orders WHERE po_no = ?`, [targetPoNo]);
  } else {
    pos = await queryAll(`SELECT po_no, revised_po_value, po_value FROM purchase_orders`);
  }
  let reconciledCount = 0;

  for (const po of pos) {
    const poNo = po.po_no;
    
    // Gross PO paid amount = Gross approved amount of remitted PRs (including TDS) + Manual Payments
    const prSumRow = await queryGet(
      `SELECT COALESCE(SUM(COALESCE(pr.approved_amount, pr.amount_requested, 0)), 0) AS total
       FROM payment_requests pr
       WHERE pr.po_no = ? AND (LOWER(pr.stage) = 'remitted' OR LOWER(pr.remittance) = 'remitted')`,
      [poNo]
    );
    const manualSumRow = await queryGet(
      `SELECT COALESCE(SUM(COALESCE(sp.amount, 0)), 0) AS total
       FROM system_payments sp
       WHERE sp.po_no = ? AND (sp.pr_key IS NULL OR sp.pr_key LIKE 'MANUAL-%')`,
      [poNo]
    );
    const totalPaid = (Number(prSumRow?.total) || 0) + (Number(manualSumRow?.total) || 0);
    const poVal = Number(po.revised_po_value || po.po_value || 0);
    const finalPayable = poVal - totalPaid;

    let paymentStatus = 'Unpaid';
    if (totalPaid >= poVal && poVal > 0) paymentStatus = 'Fully Paid';
    else if (totalPaid > 0) paymentStatus = 'Partially Paid';

    // Update PO ledger
    await queryRun(
      `UPDATE purchase_orders SET legacy_paid = ?, final_payable = ?, payment_status = ? WHERE po_no = ?`,
      [totalPaid, finalPayable, paymentStatus, poNo]
    );
    
    reconciledCount++;
  }

  const remittedPRs = await queryAll(`SELECT pr_id FROM payment_requests WHERE stage = 'Remitted' OR remittance = 'Remitted'`);

  return {
    ok: true,
    reconciled: reconciledCount,
    total_posted: remittedPRs.length,
    total_reused: 0
  };
}

import { Resend } from 'resend';

let resend;
if (process.env.RESEND_API_KEY) {
  resend = new Resend(process.env.RESEND_API_KEY);
}

const FROM = process.env.RESEND_FROM_EMAIL || 'Luxeworx Finance <onboarding@resend.dev>';
const COMPANY = 'Luxeworx Atelier Interiors Pvt Ltd';
const APP_URL = 'https://lwa-iota.vercel.app';

function handleResendError(error, defaultMsg) {
  if (!error) return;
  let msg = error.message || defaultMsg;
  if (
    /sandbox|verify|restriction|permission|onboarding|domain|authenticate/i.test(msg) ||
    error.statusCode === 403 ||
    error.status === 403
  ) {
    msg += ' (Tip: In Resend sandbox mode, you can only send to your verified account email. Verify your domain in Resend to send to anyone)';
  }
  throw new Error(msg);
}

export function sanitizeEmail(email) {
  if (!email || typeof email !== 'string') return null;
  const clean = email.trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(clean) ? clean : null;
}

export function normalizeEmailList(input) {
  if (!input) return [];
  let rawList = [];
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) rawList = parsed;
      else rawList = [input];
    } catch {
      rawList = [input];
    }
  } else if (Array.isArray(input)) {
    rawList = input;
  }

  const validEmails = [];
  for (const item of rawList) {
    if (!item) continue;
    let str = typeof item === 'string' ? item : (typeof item === 'object' && item !== null ? item.email || '' : '');
    if (!str || typeof str !== 'string') continue;

    const parts = str.split(/[,;\s]+/);
    for (const part of parts) {
      const sanitized = sanitizeEmail(part);
      if (sanitized && !validEmails.includes(sanitized)) {
        validEmails.push(sanitized);
      }
    }
  }
  return validEmails;
}

async function sendEmailData({ toEmail, cc, subject, html, attachments }) {
  const sanitizedTo = sanitizeEmail(toEmail);
  if (!sanitizedTo) {
    throw new Error(`Invalid recipient email address: "${toEmail || ''}"`);
  }
  const sanitizedCc = normalizeEmailList(cc);

  if (process.env.BREVO_API_KEY) {
    const brevoPayload = {
      sender: { name: COMPANY, email: process.env.BREVO_FROM_EMAIL || 'accounts@luxeworxatelier.com' },
      to: [{ email: sanitizedTo }],
      subject: subject,
      htmlContent: html
    };
    if (sanitizedCc.length > 0) {
      brevoPayload.cc = sanitizedCc.map(email => ({ email }));
    }
    if (attachments && attachments.length > 0) {
      brevoPayload.attachment = attachments.map(att => ({
        name: att.filename,
        content: att.content // Base64 string
      }));
    }
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'api-key': process.env.BREVO_API_KEY,
        'content-type': 'application/json'
      },
      body: JSON.stringify(brevoPayload)
    });
    if (!response.ok) {
      const errTxt = await response.text();
      throw new Error(`Brevo API failed: ${errTxt}`);
    }
    const data = await response.json();
    return { sent: true, id: data.messageId };
  } else if (resend) {
    const payload = {
      from: FROM,
      to: [sanitizedTo],
      subject: subject,
      html
    };
    if (sanitizedCc.length > 0) {
      payload.cc = sanitizedCc;
    }
    if (attachments && attachments.length > 0) {
      payload.attachments = attachments.map(att => ({
        filename: att.filename,
        content: att.content // Base64 string or Buffer
      }));
    }
    const { data, error } = await resend.emails.send(payload);
    if (error) handleResendError(error, 'Failed to send email via Resend');
    return { sent: true, id: data?.id };
  } else {
    throw new Error('Email configuration missing: Neither BREVO_API_KEY nor RESEND_API_KEY is defined in environment variables.');
  }
}

// ── User Invite Email ────────────────────────────────────────────────────────
export async function sendInviteEmail({ toEmail, toName, inviteUrl, roles }) {
  const roleList = (roles || []).join(', ') || 'User';
  const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#0a0b0f;color:#e2e8f0;border-radius:12px;overflow:hidden">
    <div style="background:linear-gradient(135deg,#c8a45a,#a07840);padding:32px;text-align:center">
      <h1 style="margin:0;color:#fff;font-size:22px;letter-spacing:0.5px">${COMPANY}</h1>
      <p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px">Finance Operations Platform</p>
    </div>
    <div style="padding:32px">
      <h2 style="color:#c8a45a;font-size:18px;margin:0 0 16px">You've been invited!</h2>
      <p style="color:#94a3b8;line-height:1.6;margin:0 0 12px">Hello ${toName || toEmail},</p>
      <p style="color:#94a3b8;line-height:1.6;margin:0 0 24px">
        You've been added to the <strong style="color:#e2e8f0">${COMPANY}</strong> Finance Operations platform with the following access: <strong style="color:#c8a45a">${roleList}</strong>.
      </p>
      <div style="text-align:center;margin:32px 0">
        <a href="${inviteUrl}" style="background:linear-gradient(135deg,#c8a45a,#a07840);color:#fff;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;display:inline-block">
          Set Your Password & Login
        </a>
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.6;margin:24px 0 0">
        If the button doesn't work, copy this link:<br>
        <a href="${inviteUrl}" style="color:#c8a45a;word-break:break-all">${inviteUrl}</a>
      </p>
      <p style="color:#64748b;font-size:12px;margin:16px 0 0">This invite link is valid for 7 days.</p>
    </div>
    <div style="background:#0d0e14;padding:16px 32px;border-top:1px solid #1e2330;text-align:center">
      <p style="color:#475569;font-size:11px;margin:0">${COMPANY} · Finance Operations Platform</p>
    </div>
  </div>`;

  return sendEmailData({
    toEmail,
    subject: `You've been invited to ${COMPANY} Finance Platform`,
    html
  });
}

// ── Payment Advice Email ─────────────────────────────────────────────────────
export async function sendPaymentAdviceEmail({ toEmail, cc, vendorName, poNo, project, amount, grossAmount, tdsAmount, remittanceRef, paymentDate }) {
  const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#0a0b0f;color:#e2e8f0;border-radius:12px;overflow:hidden">
    <div style="background:linear-gradient(135deg,#c8a45a,#a07840);padding:32px;text-align:center">
      <h1 style="margin:0;color:#fff;font-size:22px">${COMPANY}</h1>
      <p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px">Payment Advice Note</p>
    </div>
    <div style="padding:32px">
      <h2 style="color:#c8a45a;font-size:18px;margin:0 0 8px">Payment Advice</h2>
      <p style="color:#94a3b8;margin:0 0 24px">Dear <strong style="color:#e2e8f0">${vendorName}</strong>,</p>
      <p style="color:#94a3b8;line-height:1.6;margin:0 0 24px">
        This is to inform you that a payment has been processed against your account. Please find the details below:
      </p>
      <table style="width:100%;border-collapse:collapse;background:#0d0e14;border-radius:8px;overflow:hidden">
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">PO Number</td><td style="padding:12px 16px;color:#e2e8f0;font-weight:600;border-bottom:1px solid #1e2330">${poNo || '—'}</td></tr>
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">Project</td><td style="padding:12px 16px;color:#e2e8f0;border-bottom:1px solid #1e2330">${project || '—'}</td></tr>
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">Approved Amount</td><td style="padding:12px 16px;color:#e2e8f0;border-bottom:1px solid #1e2330">₹${Number(grossAmount || 0).toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">TDS Deducted</td><td style="padding:12px 16px;color:#f87171;border-bottom:1px solid #1e2330">₹${Number(tdsAmount || 0).toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">Net Amount Paid</td><td style="padding:12px 16px;color:#3dd68c;font-weight:700;font-size:16px;border-bottom:1px solid #1e2330">₹${Number(amount || 0).toLocaleString('en-IN')}</td></tr>
        ${remittanceRef ? `<tr><td style="padding:12px 16px;color:#64748b;font-size:13px;border-bottom:1px solid #1e2330">Reference / UTR</td><td style="padding:12px 16px;color:#c8a45a;font-family:monospace;border-bottom:1px solid #1e2330">${remittanceRef}</td></tr>` : ''}
        <tr><td style="padding:12px 16px;color:#64748b;font-size:13px">Payment Date</td><td style="padding:12px 16px;color:#e2e8f0">${paymentDate || new Date().toLocaleDateString('en-IN')}</td></tr>
      </table>
      <p style="color:#64748b;font-size:12px;line-height:1.6;margin:24px 0 0">
        If you have any queries, please contact our finance team.<br>
        Thank you for your services.
      </p>
    </div>
    <div style="background:#0d0e14;padding:16px 32px;border-top:1px solid #1e2330;text-align:center">
      <p style="color:#475569;font-size:11px;margin:0">${COMPANY} · Finance Operations</p>
    </div>
  </div>`;

  const totalPaidSubject = Number(grossAmount ?? (Number(amount || 0) + Number(tdsAmount || 0))).toLocaleString('en-IN');

  return sendEmailData({
    toEmail,
    cc,
    subject: `Payment Advice — ${poNo || 'Payment'} — ₹${totalPaidSubject}`,
    html
  });
}

// ── PO Email ─────────────────────────────────────────────────────────────────
export async function sendPOEmail({ toEmail, cc, vendorName, poNo, project, poDate, items, grandTotal, terms, paymentDeliveryTerms, generalTerms, attachments }) {
  const formattedTotal = Number(grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const projectName = project || 'N/A';
  const formatMoney = (val) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Compute financial summary from items (mirrors PDF generator logic)
  const safeItems = items || [];
  const subtotal = safeItems.reduce((sum, it) => sum + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);
  const displayGrandTotal = Number(grandTotal || subtotal);

  // Build line items rows
  let itemRowsHtml = '';
  if (safeItems.length > 0) {
    itemRowsHtml = safeItems.map((it, idx) => {
      const lineAmt = (Number(it.qty) || 0) * (Number(it.rate) || 0);
      const bgColor = idx % 2 === 0 ? '#ffffff' : '#f9fafb';
      return `<tr style="background:${bgColor}">
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;color:#6b7280;font-size:12px">${idx + 1}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#111827;font-size:13px;font-weight:500">${it.desc || it.description || ''}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;color:#374151;font-size:12px">${it.qty || 1}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;color:#374151;font-size:12px">${it.unit || 'Nos'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;color:#374151;font-size:12px">₹${formatMoney(it.rate)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;color:#111827;font-size:12px;font-weight:600">₹${formatMoney(lineAmt)}</td>
      </tr>`;
    }).join('');
  }

  // Build terms preview
  let termsPreviewHtml = '';
  const payTerms = paymentDeliveryTerms || terms || '';
  if (payTerms) {
    // Truncate for email preview (first 300 chars)
    const truncated = payTerms.length > 300 ? payTerms.substring(0, 300) + '…' : payTerms;
    termsPreviewHtml = `
    <tr><td style="padding:0 32px 24px">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#fffbf2;border:1px solid #f0d080;border-radius:8px;overflow:hidden">
        <tr><td style="padding:14px 18px">
          <p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:1px">Payment &amp; Delivery Terms</p>
          <p style="margin:0;font-size:12px;color:#78350f;line-height:1.6;white-space:pre-wrap">${truncated}</p>
        </td></tr>
      </table>
    </td></tr>`;
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Purchase Order ${poNo}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Helvetica Neue',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" style="max-width:640px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)">

        <!-- ═══ Header ═══ -->
        <tr>
          <td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:28px 32px;text-align:center">
            <p style="margin:0 0 4px;color:rgba(255,255,255,0.7);font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:600">Purchase Order</p>
            <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:700;letter-spacing:-0.3px">${COMPANY}</h1>
          </td>
        </tr>

        <!-- ═══ PO Details Grid ═══ -->
        <tr>
          <td style="padding:28px 32px 0">
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8f9fa;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
              <tr>
                <td style="padding:14px 18px;width:50%;border-right:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb">
                  <p style="margin:0 0 2px;font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;font-weight:600">PO Number</p>
                  <p style="margin:0;font-size:15px;font-weight:700;color:#111827">${poNo}</p>
                </td>
                <td style="padding:14px 18px;width:50%;border-bottom:1px solid #e5e7eb">
                  <p style="margin:0 0 2px;font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;font-weight:600">Order Date</p>
                  <p style="margin:0;font-size:14px;font-weight:600;color:#111827">${poDate || '—'}</p>
                </td>
              </tr>
              <tr>
                <td style="padding:14px 18px;width:50%;border-right:1px solid #e5e7eb">
                  <p style="margin:0 0 2px;font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;font-weight:600">Project</p>
                  <p style="margin:0;font-size:14px;font-weight:600;color:#111827">${projectName}</p>
                </td>
                <td style="padding:14px 18px;width:50%">
                  <p style="margin:0 0 2px;font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;font-weight:600">Vendor</p>
                  <p style="margin:0;font-size:14px;font-weight:600;color:#111827">${vendorName || '—'}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- ═══ Greeting ═══ -->
        <tr>
          <td style="padding:24px 32px 16px">
            <p style="margin:0 0 8px;font-size:15px;color:#111827;line-height:1.6">Dear <strong>${vendorName}</strong>,</p>
            <p style="margin:0;font-size:14px;color:#374151;line-height:1.6">
              Please find attached the official Purchase Order <strong style="color:#92400e">${poNo}</strong> for the <strong>${projectName}</strong> project. Kindly review the order details below and the full document in the attached PDF.
            </p>
          </td>
        </tr>

        <!-- ═══ Line Items Table ═══ -->
        ${safeItems.length > 0 ? `
        <tr>
          <td style="padding:8px 32px 20px">
            <p style="margin:0 0 10px;font-size:12px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:0.5px">Order Items</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;border-collapse:collapse">
              <tr style="background:#f1f5f9">
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:center;border-bottom:2px solid #e5e7eb;width:6%">#</th>
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:left;border-bottom:2px solid #e5e7eb;width:38%">Description</th>
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:center;border-bottom:2px solid #e5e7eb;width:10%">Qty</th>
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:center;border-bottom:2px solid #e5e7eb;width:10%">Unit</th>
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:right;border-bottom:2px solid #e5e7eb;width:18%">Rate</th>
                <th style="padding:10px;font-size:11px;color:#475569;font-weight:700;text-align:right;border-bottom:2px solid #e5e7eb;width:18%">Amount</th>
              </tr>
              ${itemRowsHtml}
            </table>
          </td>
        </tr>
        ` : ''}

        <!-- ═══ Grand Total Banner ═══ -->
        <tr>
          <td style="padding:0 32px 20px">
            <table width="100%" cellpadding="0" cellspacing="0" style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:1px solid #f59e0b;border-radius:8px;overflow:hidden">
              <tr>
                <td style="padding:16px 20px">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    ${subtotal !== displayGrandTotal ? `
                    <tr>
                      <td style="padding:0 0 6px;font-size:12px;color:#78350f">Subtotal (Taxable)</td>
                      <td style="padding:0 0 6px;font-size:12px;color:#78350f;text-align:right;font-weight:600">₹${formatMoney(subtotal)}</td>
                    </tr>
                    ` : ''}
                    <tr>
                      <td style="padding:4px 0 0;font-size:16px;font-weight:800;color:#92400e">Grand Total</td>
                      <td style="padding:4px 0 0;font-size:18px;font-weight:800;color:#92400e;text-align:right">₹${formattedTotal}</td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- ═══ Terms Preview ═══ -->
        ${termsPreviewHtml}

        <!-- ═══ Action Required ═══ -->
        <tr>
          <td style="padding:0 32px 28px">
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;overflow:hidden">
              <tr><td style="padding:16px 18px">
                <p style="margin:0 0 10px;font-size:13px;font-weight:700;color:#0369a1">📋 Action Required</p>
                <table cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding:0 8px 6px 0;vertical-align:top;font-size:14px;color:#0284c7">✓</td>
                    <td style="padding:0 0 6px;font-size:13px;color:#0c4a6e">Review the attached Purchase Order PDF document carefully.</td>
                  </tr>
                  <tr>
                    <td style="padding:0 8px 6px 0;vertical-align:top;font-size:14px;color:#0284c7">✓</td>
                    <td style="padding:0 0 6px;font-size:13px;color:#0c4a6e">Confirm receipt of this order to our Procurement team.</td>
                  </tr>
                  <tr>
                    <td style="padding:0 8px 0 0;vertical-align:top;font-size:14px;color:#0284c7">✓</td>
                    <td style="padding:0;font-size:13px;color:#0c4a6e">Contact Procurement for any clarification or amendments required.</td>
                  </tr>
                </table>
              </td></tr>
            </table>
          </td>
        </tr>

        <!-- ═══ Signature ═══ -->
        <tr>
          <td style="padding:0 32px 28px">
            <p style="margin:0 0 4px;font-size:14px;color:#111827">Regards,</p>
            <p style="margin:0 0 2px;font-size:14px;font-weight:700;color:#111827">Procurement Team</p>
            <p style="margin:0;font-size:13px;color:#6b7280">${COMPANY}</p>
          </td>
        </tr>

        <!-- ═══ Footer ═══ -->
        <tr>
          <td style="background:#f8f9fa;border-top:1px solid #e8e9eb;padding:18px 32px;text-align:center">
            <p style="margin:0 0 4px;color:#9ca3af;font-size:11px">${COMPANY} · Procurement & Finance Operations</p>
            <p style="margin:0;color:#d1d5db;font-size:10px">This is an automated message. Please refer to the attached PDF for the official Purchase Order document.</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail,
    cc,
    subject: `Purchase Order ${poNo} — ₹${formattedTotal} — ${COMPANY}`,
    html,
    attachments
  });
}

// ── Vendor Onboarding Invitation Email ───────────────────────────────────────
export async function sendVendorOnboardingInviteEmail({ toEmail, inviteUrl, invitedBy }) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vendor Onboarding Invitation</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Helvetica Neue',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:40px 20px">
    <tr><td align="center">
      <table width="100%" style="max-width:580px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:36px 40px;text-align:center">
            <p style="margin:0 0 6px;color:rgba(255,255,255,0.75);font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:600">Supplier Onboarding Portal</p>
            <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:700;letter-spacing:-0.5px">${COMPANY}</h1>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:40px">
            <h2 style="margin:0 0 20px;color:#1a1a2e;font-size:20px;font-weight:700">You've Been Invited to Register as a Vendor</h2>
            <p style="margin:0 0 12px;color:#444;font-size:14px;line-height:1.7">Dear Partner,</p>
            <p style="margin:0 0 24px;color:#444;font-size:14px;line-height:1.7">
              <strong style="color:#1a1a2e">${invitedBy || 'Our procurement team'}</strong> has invited you to complete your supplier registration with <strong style="color:#b8873f">${COMPANY}</strong>.
            </p>
            <p style="margin:0 0 16px;color:#444;font-size:14px;line-height:1.7">
              Please click the button below to submit your company details, GST/PAN documents, and banking information through our secure onboarding portal:
            </p>
            <!-- CTA Button -->
            <table cellpadding="0" cellspacing="0" style="margin:32px auto">
              <tr>
                <td align="center" style="background:linear-gradient(135deg,#b8873f,#8a6020);border-radius:8px">
                  <a href="${inviteUrl}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:0.3px">
                    Complete Vendor Onboarding →
                  </a>
                </td>
              </tr>
            </table>
            <!-- Info box -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
              <tr>
                <td style="background:#fffbf2;border:1px solid #f0d080;border-radius:8px;padding:16px 20px">
                  <p style="margin:0;color:#7a5c10;font-size:13px;font-weight:600">📎 What you'll need to complete onboarding:</p>
                  <ul style="margin:10px 0 0;padding-left:18px;color:#6b4f15;font-size:13px;line-height:1.8">
                    <li>GST Certificate (PDF / Image)</li>
                    <li>PAN Card Copy</li>
                    <li>Cancelled Cheque or Bank Proof</li>
                    <li>Company Details &amp; Contact Information</li>
                  </ul>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 6px;color:#888;font-size:12px;line-height:1.6">If the button above doesn't work, copy and paste this link in your browser:</p>
            <p style="margin:0 0 24px"><a href="${inviteUrl}" style="color:#b8873f;font-size:12px;word-break:break-all">${inviteUrl}</a></p>
            <p style="margin:0;color:#aaa;font-size:12px">⏱ This onboarding link is valid for <strong>7 days</strong> from receipt of this email.</p>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f8f9fa;border-top:1px solid #e8e9eb;padding:20px 40px;text-align:center">
            <p style="margin:0;color:#aaa;font-size:11px">${COMPANY} &nbsp;·&nbsp; Vendor Management System &nbsp;·&nbsp; This is an automated message, please do not reply.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail,
    subject: `Vendor Onboarding Invitation — ${COMPANY}`,
    html
  });
}

// ── Vendor Onboarding Rejection Email ────────────────────────────────────────
export async function sendVendorOnboardingRejectionEmail({ toEmail, legalName, reason }) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Onboarding Status Update</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Helvetica Neue',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:40px 20px">
    <tr><td align="center">
      <table width="100%" style="max-width:580px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:36px 40px;text-align:center">
            <p style="margin:0 0 6px;color:rgba(255,255,255,0.75);font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:600">Supplier Onboarding Update</p>
            <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:700;letter-spacing:-0.5px">${COMPANY}</h1>
          </td>
        </tr>
        <!-- Status Banner -->
        <tr>
          <td style="background:#fff5f5;border-bottom:3px solid #f87171;padding:16px 40px">
            <p style="margin:0;color:#b91c1c;font-size:13px;font-weight:700;text-align:center;letter-spacing:0.5px;text-transform:uppercase">⚠ Action Required — Onboarding Requires Correction</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:40px">
            <p style="margin:0 0 12px;color:#444;font-size:14px;line-height:1.7">Dear <strong style="color:#1a1a2e">${legalName || 'Vendor'}</strong>,</p>
            <p style="margin:0 0 24px;color:#444;font-size:14px;line-height:1.7">
              Thank you for submitting your vendor onboarding registration with <strong style="color:#b8873f">${COMPANY}</strong>. After our vendor management team reviewed your registration, we require the following corrections before your onboarding can be approved:
            </p>
            <!-- Reason Box -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 28px">
              <tr>
                <td style="background:#fff5f5;border-left:4px solid #f87171;border-radius:4px;padding:16px 20px">
                  <p style="margin:0 0 6px;color:#b91c1c;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px">Reason for Review / Rejection:</p>
                  <p style="margin:0;color:#1a1a2e;font-size:14px;line-height:1.6">${reason || 'Required documentation or information was incomplete or mismatched.'}</p>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 12px;color:#444;font-size:14px;line-height:1.7">
              Please reach out to our procurement department or reply to this email for assistance in resolving these issues.
            </p>
            <p style="margin:0;color:#888;font-size:13px;line-height:1.6">
              Our team is available to assist you with re-submission once the required corrections are made.
            </p>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f8f9fa;border-top:1px solid #e8e9eb;padding:20px 40px;text-align:center">
            <p style="margin:0;color:#aaa;font-size:11px">${COMPANY} &nbsp;·&nbsp; Vendor Management System &nbsp;·&nbsp; This is an automated message, please do not reply.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail,
    subject: `Onboarding Status Update — ${legalName || COMPANY}`,
    html
  });
}

// ── Vendor Portal Welcome Email (Sent ONLY when Portal Access = Enabled) ─────
export async function sendVendorPortalWelcomeEmail({ toEmail, vendorName, portalUrl, tempPassword }) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vendor Portal Access</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Helvetica Neue',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:40px 20px">
    <tr><td align="center">
      <table width="100%" style="max-width:580px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08)">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:36px 40px;text-align:center">
            <p style="margin:0 0 6px;color:rgba(255,255,255,0.75);font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:600">B2B Vendor Portal</p>
            <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:700;letter-spacing:-0.5px">${COMPANY}</h1>
          </td>
        </tr>
        <!-- Status Banner -->
        <tr>
          <td style="background:#f0fdf4;border-bottom:3px solid #4ade80;padding:16px 40px">
            <p style="margin:0;color:#16a34a;font-size:13px;font-weight:700;text-align:center;letter-spacing:0.5px;text-transform:uppercase">✓ Vendor Approved — Portal Access Granted</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:40px">
            <h2 style="margin:0 0 20px;color:#1a1a2e;font-size:20px;font-weight:700">Welcome to ${COMPANY} Vendor Portal</h2>
            <p style="margin:0 0 12px;color:#444;font-size:14px;line-height:1.7">Dear <strong style="color:#1a1a2e">${vendorName}</strong>,</p>
            <p style="margin:0 0 28px;color:#444;font-size:14px;line-height:1.7">
              Your vendor onboarding is complete and your B2B Vendor Portal access has been <strong style="color:#16a34a">activated</strong>. You can now log in to track Purchase Orders and submit invoices for payment.
            </p>
            <!-- Credentials Box -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 28px">
              <tr>
                <td style="background:#fffbf2;border:1px solid #f0d080;border-radius:8px;padding:20px 24px">
                  <p style="margin:0 0 14px;color:#7a5c10;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px">Your Login Credentials</p>
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#666;font-size:13px;padding:4px 0;width:130px">Portal URL:</td>
                      <td><a href="${portalUrl}" style="color:#b8873f;font-size:13px;font-weight:600;text-decoration:none">${portalUrl}</a></td>
                    </tr>
                    <tr>
                      <td style="color:#666;font-size:13px;padding:4px 0">Username:</td>
                      <td style="color:#1a1a2e;font-size:13px;font-weight:600">${toEmail}</td>
                    </tr>
                    ${tempPassword ? `<tr>
                      <td style="color:#666;font-size:13px;padding:4px 0">Temp Password:</td>
                      <td><code style="background:#f8f4ea;color:#7a5c10;padding:3px 8px;border-radius:4px;font-size:13px;font-weight:700;font-family:monospace">${tempPassword}</code></td>
                    </tr>` : ''}
                  </table>
                  ${tempPassword ? '<p style="margin:14px 0 0;color:#b8873f;font-size:12px;font-weight:600">⚠ Please change your password after first login.</p>' : ''}
                </td>
              </tr>
            </table>
            <!-- CTA Button -->
            <table cellpadding="0" cellspacing="0" style="margin:0 auto 32px">
              <tr>
                <td align="center" style="background:linear-gradient(135deg,#b8873f,#8a6020);border-radius:8px">
                  <a href="${portalUrl}" style="display:inline-block;padding:14px 36px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:0.3px">
                    Access Vendor Portal →
                  </a>
                </td>
              </tr>
            </table>
            <!-- Feature list -->
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="background:#f8f9fa;border-radius:8px;padding:16px 20px">
                  <p style="margin:0 0 10px;color:#444;font-size:13px;font-weight:600">Through your portal you can:</p>
                  <ul style="margin:0;padding-left:18px;color:#666;font-size:13px;line-height:1.9">
                    <li>View &amp; download approved Purchase Orders</li>
                    <li>Submit invoice PDFs directly for payment processing</li>
                    <li>Track invoice review &amp; approval status in real time</li>
                  </ul>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f8f9fa;border-top:1px solid #e8e9eb;padding:20px 40px;text-align:center">
            <p style="margin:0;color:#aaa;font-size:11px">${COMPANY} &nbsp;·&nbsp; B2B Vendor Portal &nbsp;·&nbsp; This is an automated message, please do not reply.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail,
    subject: `Vendor Portal Access Granted — ${COMPANY}`,
    html
  });
}

// ── HRMS: Missed Punch-In / Punch-Out Reminder Email ────────────────────────
export async function sendPunchReminderEmail({ toEmail, employeeName, reminderType, date, shiftName, shiftStart, shiftEnd, project }) {
  const isPunchIn = reminderType === 'missed_punch_in';
  const title = isPunchIn ? 'Attendance Punch-In Reminder' : 'Attendance Punch-Out Reminder';
  const badgeText = isPunchIn ? 'ACTION REQUIRED: MISSED PUNCH-IN' : 'ACTION REQUIRED: MISSED PUNCH-OUT';
  const message = isPunchIn
    ? `Our attendance records indicate that you have not punched in yet for today (${date})${shiftName ? ` (${shiftName}: ${shiftStart} – ${shiftEnd})` : ''}. Please mark your attendance or submit a regularisation request if you are on site or on approved duty.`
    : `Our attendance records show that you punched in for ${date}, but have not punched out yet${shiftEnd ? ` after shift end (${shiftEnd})` : ''}. Please complete your Punch-Out or submit a regularisation request so your daily hours are recorded accurately.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08)">
        <tr><td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:24px 32px;text-align:center">
          <p style="margin:0 0 4px;color:rgba(255,255,255,0.8);font-size:11px;letter-spacing:1.5px;text-transform:uppercase;font-weight:700">${COMPANY}</p>
          <h1 style="margin:0;color:#ffffff;font-size:20px">${title}</h1>
        </td></tr>
        <tr><td style="background:#fffbeb;border-bottom:2px solid #f59e0b;padding:10px 32px;text-align:center">
          <p style="margin:0;color:#b45309;font-size:11px;font-weight:700;letter-spacing:0.6px">${badgeText}</p>
        </td></tr>
        <tr><td style="padding:28px 32px">
          <p style="margin:0 0 12px;color:#111827;font-size:14px">Dear <strong>${employeeName || 'Team Member'}</strong>,</p>
          <p style="margin:0 0 20px;color:#374151;font-size:13.5px;line-height:1.65">${message}</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:22px">
            <tr><td style="padding:10px 14px;color:#64748b;font-size:12px;border-bottom:1px solid #e2e8f0">Date</td><td style="padding:10px 14px;color:#0f172a;font-size:12px;font-weight:700;border-bottom:1px solid #e2e8f0">${date}</td></tr>
            <tr><td style="padding:10px 14px;color:#64748b;font-size:12px;border-bottom:1px solid #e2e8f0">Allocated Site</td><td style="padding:10px 14px;color:#0f172a;font-size:12px;font-weight:600;border-bottom:1px solid #e2e8f0">${project || 'General Project'}</td></tr>
            ${shiftName ? `<tr><td style="padding:10px 14px;color:#64748b;font-size:12px">Shift Timing</td><td style="padding:10px 14px;color:#0f172a;font-size:12px">${shiftName} (${shiftStart} – ${shiftEnd})</td></tr>` : ''}
          </table>
          <div style="text-align:center;margin:24px 0 8px">
            <a href="${APP_URL}/hrms?tab=punch" style="background:#b8873f;color:#ffffff;padding:12px 28px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:700;display:inline-block">Open HRMS Attendance</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:16px 32px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="margin:0;color:#94a3b8;font-size:11px">${COMPANY} · Automated HRMS Attendance Reminder</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail,
    subject: `${title} (${date}) — ${COMPANY}`,
    html
  });
}

// ── HRMS: Employee Birthday Reminder / Greeting Email ────────────────────────
export async function sendBirthdayReminderEmail({ toEmail, employeeName, isHrDigest = false, birthdayList = [], date }) {
  const subject = isHrDigest
    ? `Birthday Reminder (${date}): ${birthdayList.map(b => b.name).join(', ')} — ${COMPANY}`
    : `Happy Birthday ${employeeName}! — ${COMPANY}`;

  const bodyHtml = isHrDigest
    ? `<p style="margin:0 0 14px;color:#111827;font-size:14px">Hello HR / Team,</p>
       <p style="margin:0 0 16px;color:#374151;font-size:13.5px;line-height:1.6">The following team member(s) are celebrating their birthday today (<strong>${date}</strong>):</p>
       <ul style="margin:0 0 20px;padding-left:20px;color:#111827;font-size:13.5px;line-height:1.8">
         ${birthdayList.map(b => `<li><strong>${b.name}</strong> (${b.employee_id}) — ${b.department || 'Operations'} · ${b.designation || 'Staff'}</li>`).join('')}
       </ul>`
    : `<p style="margin:0 0 14px;color:#111827;font-size:15px">Dear <strong>${employeeName}</strong>,</p>
       <p style="margin:0 0 18px;color:#374151;font-size:14px;line-height:1.7">Wishing you a very Happy Birthday filled with good health, happiness, and continued success! Thank you for being a valued part of <strong>${COMPANY}</strong>.</p>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08)">
        <tr><td style="background:linear-gradient(135deg,#b8873f,#8a6020);padding:26px 32px;text-align:center">
          <p style="margin:0 0 4px;color:rgba(255,255,255,0.8);font-size:11px;letter-spacing:1.5px;text-transform:uppercase;font-weight:700">${COMPANY}</p>
          <h1 style="margin:0;color:#ffffff;font-size:21px">${isHrDigest ? 'Employee Birthday Reminder' : 'Happy Birthday!'}</h1>
        </td></tr>
        <tr><td style="padding:28px 32px">${bodyHtml}
          <div style="text-align:center;margin:20px 0 6px">
            <a href="${APP_URL}/hrms" style="background:#b8873f;color:#ffffff;padding:10px 24px;border-radius:8px;text-decoration:none;font-size:12.5px;font-weight:700;display:inline-block">Open HRMS Portal</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:16px 32px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="margin:0;color:#94a3b8;font-size:11px">${COMPANY} · HRMS Celebrations</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({ toEmail, subject, html });
}

// ── HRMS: Company Notice / Announcement Email ─────────────────────────────────
export async function sendAnnouncementEmail({ toEmail, title, content, priority = 'normal', targetProject = 'All Projects', postedBy = 'HR / Management' }) {
  const cleanTo = Array.isArray(toEmail) ? toEmail.filter(Boolean) : [toEmail].filter(Boolean);
  if (cleanTo.length === 0) return { skipped: true };

  const badgeColor = priority === 'urgent' ? '#dc2626' : priority === 'important' ? '#d97706' : '#0284c7';
  const badgeLabel = String(priority || 'normal').toUpperCase();
  const safeContent = String(content || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08)">
        <tr><td style="background:#0f172a;padding:22px 28px">
          <span style="display:inline-block;background:${badgeColor};color:#ffffff;font-size:10px;font-weight:700;padding:3px 9px;border-radius:99px;letter-spacing:1px;margin-bottom:8px">${badgeLabel} NOTICE</span>
          <h1 style="margin:0;color:#ffffff;font-size:18px;line-height:1.4">${title}</h1>
          <p style="margin:6px 0 0;color:#94a3b8;font-size:11px">${COMPANY} · Scope: ${targetProject}</p>
        </td></tr>
        <tr><td style="padding:26px 28px">
          <div style="color:#1e293b;font-size:14px;line-height:1.7">${safeContent}</div>
          <p style="margin:20px 0 0;color:#64748b;font-size:12px">Posted by: <strong>${postedBy}</strong></p>
          <div style="text-align:center;margin:22px 0 4px">
            <a href="${APP_URL}/hrms" style="background:#b8873f;color:#ffffff;padding:10px 24px;border-radius:8px;text-decoration:none;font-size:12.5px;font-weight:700;display:inline-block">View in HRMS Portal</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:14px 28px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="margin:0;color:#94a3b8;font-size:11px">${COMPANY} · Official Company Notice</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return sendEmailData({
    toEmail: cleanTo,
    subject: `[${badgeLabel}] ${title} — ${COMPANY}`,
    html
  });
}



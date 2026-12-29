'use client';

import React, { useState, useEffect } from 'react';
import { Dialog, Button, Input, Select, Textarea, Badge } from '../../ui/core';
import { AlertTriangle, Download, Clock, CheckCircle2, RotateCcw, XCircle, Landmark, Edit2 } from 'lucide-react';
import { downloadProtectedFile, previewProtectedFile } from './HrmsDocumentsOnboarding';

const PAYMENT_MODES = ['Bank Transfer (NEFT/IMPS)', 'UPI', 'Cheque', 'Cash', 'Payroll'];

export function ExpenseDetailDrawer({
  claim,
  onClose,
  callRpc,
  showToast,
  selfEmployeeId = '',
  isHR = false,
  canApproveExpense = false,
  canMarkExpensePaid = false,
  onEdit,
  onUpdated
}) {
  const [timeline, setTimeline] = useState([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [preview, setPreview] = useState({ loading: false, blobUrl: null, mimeType: '' });
  const [actionMode, setActionMode] = useState(null); // 'approve' | 'send_back' | 'reject' | 'mark_paid'
  const [remarks, setRemarks] = useState('');
  const [paymentMode, setPaymentMode] = useState(PAYMENT_MODES[0]);
  const [utrRef, setUtrRef] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!claim?.id) return;
    let active = true;
    setActionMode(null);
    setRemarks('');
    setUtrRef('');
    setLoadingTimeline(true);
    callRpc('getExpenseClaimTimeline', { claim_id: claim.id })
      .then(rows => { if (active) setTimeline(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setTimeline([]); })
      .finally(() => { if (active) setLoadingTimeline(false); });

    let blobToRevoke = null;
    if (claim.receipt_url) {
      setPreview({ loading: true, blobUrl: null, mimeType: '' });
      previewProtectedFile(claim.receipt_url)
        .then(({ blobUrl, mimeType }) => {
          blobToRevoke = blobUrl;
          if (active) setPreview({ loading: false, blobUrl, mimeType });
        })
        .catch(() => { if (active) setPreview({ loading: false, blobUrl: null, mimeType: '' }); });
    } else {
      setPreview({ loading: false, blobUrl: null, mimeType: '' });
    }

    return () => {
      active = false;
      if (blobToRevoke) URL.revokeObjectURL(blobToRevoke);
    };
  }, [claim?.id, claim?.receipt_url, callRpc]);

  if (!claim) return null;

  const isOwner = Boolean(selfEmployeeId && selfEmployeeId === claim.employee_id);
  const canEdit = (isOwner && ['draft', 'sent_back', 'pending'].includes(claim.status)) || (isHR && claim.status !== 'reimbursed');
  const canReview = !selfEmployeeId && canApproveExpense && claim.status === 'pending';
  const canPay = !selfEmployeeId && canMarkExpensePaid && claim.status === 'approved';

  const handleSubmitAction = async (e) => {
    e.preventDefault();
    if (!actionMode || busy) return;
    if ((actionMode === 'reject' || actionMode === 'send_back') && !remarks.trim()) {
      showToast('Please enter remarks explaining why.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await callRpc('reviewExpenseClaim', {
        claim_id: claim.id,
        action: actionMode,
        remarks: remarks.trim(),
        payment_mode: actionMode === 'mark_paid' ? paymentMode : undefined,
        utr_ref: actionMode === 'mark_paid' ? utrRef.trim() : undefined
      });
      showToast(
        res?.status === 'reimbursed' ? 'Marked as paid.' :
        res?.status === 'pending_l2' ? 'Approved L1 — sent to HR/Finance.' :
        `Claim updated to ${res?.status || actionMode}.`
      );
      onUpdated?.();
      onClose();
    } catch (err) {
      showToast(err?.message || 'Action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={Boolean(claim)}
      onClose={onClose}
      title={`${claim.claim_no || `Claim #${claim.id}`} — ${claim.category}`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Left: Details + Timeline */}
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-foreground">{claim.employee_name || claim.employee_id}</div>
                  <div className="text-[11px] text-muted-foreground font-mono">{claim.employee_id} · {claim.department || 'General'}</div>
                </div>
                <Badge variant="outline" className="uppercase text-[10px] font-bold">{String(claim.status || '').replace(/_/g, ' ')}</Badge>
              </div>
              <div className="text-xl font-black text-primary tabular-nums">
                ₹{Number(claim.amount || 0).toLocaleString('en-IN')}
                {Number(claim.gst_amount || 0) > 0 && (
                  <span className="text-[11px] font-medium text-muted-foreground ml-2">(incl. GST ₹{Number(claim.gst_amount).toLocaleString('en-IN')})</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-y-1 text-[11px] pt-2 border-t border-border/60">
                <span className="text-muted-foreground">Date:</span><span className="font-mono font-medium">{claim.expense_date}</span>
                <span className="text-muted-foreground">Project / Site:</span><span className="font-medium">{claim.project || 'General Project'}</span>
                <span className="text-muted-foreground">Payout Channel:</span><span className="font-medium">{claim.payout_channel === 'payroll' ? 'Next Payroll' : 'Direct Bank Transfer'}</span>
                {claim.vendor_name && (<><span className="text-muted-foreground">Vendor:</span><span>{claim.vendor_name}</span></>)}
                {claim.bill_number && (<><span className="text-muted-foreground">Bill #:</span><span className="font-mono">{claim.bill_number}</span></>)}
                {claim.report_no && (<><span className="text-muted-foreground">Report:</span><span className="font-mono">{claim.report_no} ({claim.report_title})</span></>)}
                {Number(claim.mileage_km || 0) > 0 && (<><span className="text-muted-foreground">Mileage:</span><span>{claim.mileage_km} km × ₹{claim.mileage_rate}/km</span></>)}
                {claim.l1_approved_by && (<><span className="text-muted-foreground">L1 Approved:</span><span className="truncate">{claim.l1_approved_by}</span></>)}
                {claim.l2_approved_by && (<><span className="text-muted-foreground">Final Approved:</span><span className="truncate">{claim.l2_approved_by}</span></>)}
                {claim.paid_by && (<><span className="text-muted-foreground">Paid By:</span><span className="truncate">{claim.paid_by} ({claim.payment_mode || 'Bank'})</span></>)}
                {claim.utr_ref && (<><span className="text-muted-foreground">UTR / Ref:</span><span className="font-mono font-semibold">{claim.utr_ref}</span></>)}
              </div>
              <div className="pt-2 border-t border-border/60 text-foreground">{claim.description}</div>
              {(claim.policy_flag || Number(claim.is_duplicate_flag) === 1) && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-start gap-1.5 text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{claim.policy_flag || 'Potential duplicate claim flagged for review'}</span>
                </div>
              )}
            </div>

            {/* Timeline */}
            <div className="p-3 rounded-xl border border-border bg-card space-y-2">
              <div className="font-bold text-[11px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Activity Timeline
              </div>
              {loadingTimeline ? (
                <div className="text-muted-foreground py-2">Loading timeline...</div>
              ) : timeline.length === 0 ? (
                <div className="text-muted-foreground py-1">No detailed timeline events recorded yet.</div>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {timeline.map(ev => (
                    <div key={ev.id} className="border-l-2 border-primary/40 pl-2.5 py-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold capitalize text-foreground">{String(ev.action).replace(/_/g, ' ')}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">{String(ev.created_at || '').slice(0, 16)}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">{ev.actor_name || ev.actor_email}</div>
                      {ev.remarks && <div className="text-[11px] text-foreground/90 mt-0.5">{ev.remarks}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Receipt preview */}
          <div className="rounded-xl border border-border bg-muted/20 p-3 flex flex-col justify-between min-h-[280px]">
            <div className="flex items-center justify-between pb-2">
              <span className="text-[11px] font-bold uppercase text-muted-foreground">Supporting Receipt</span>
              {claim.receipt_url && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => downloadProtectedFile(claim.receipt_url, claim.receipt_name || `Receipt_${claim.id}.pdf`).catch(e => showToast(e.message, 'error'))}
                  className="h-7 px-2 text-[11px] gap-1"
                >
                  <Download className="w-3 h-3" /> Download
                </Button>
              )}
            </div>
            {preview.loading ? (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">Loading receipt preview...</div>
            ) : preview.blobUrl ? (
              String(preview.mimeType || '').startsWith('image/') ? (
                <img src={preview.blobUrl} alt="Receipt" className="max-h-72 w-auto mx-auto object-contain rounded-lg" />
              ) : (
                <iframe src={preview.blobUrl} title="Receipt Preview" className="w-full h-72 border-0 rounded-lg" />
              )
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">No receipt uploaded</div>
            )}
          </div>
        </div>

        {/* Inline Action Form */}
        {actionMode && (
          <form onSubmit={handleSubmitAction} className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-3">
            <div className="font-bold capitalize">{actionMode.replace(/_/g, ' ')} Claim</div>
            {actionMode === 'mark_paid' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-medium">Payment Mode</label>
                  <Select value={paymentMode} onChange={e => setPaymentMode(e.target.value)} className="mt-1 h-8 text-xs">
                    {PAYMENT_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="font-medium">UTR / Reference Number</label>
                  <Input value={utrRef} onChange={e => setUtrRef(e.target.value)} placeholder="e.g. HDFC263631234" className="mt-1 h-8 text-xs" />
                </div>
              </div>
            )}
            <div>
              <label className="font-medium">Remarks {['reject', 'send_back'].includes(actionMode) ? '*' : '(optional)'}</label>
              <Textarea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Enter note for employee / audit trail..." className="mt-1 text-xs" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setActionMode(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" size="sm" disabled={busy}>{busy ? 'Processing...' : 'Confirm'}</Button>
            </div>
          </form>
        )}

        {/* Footer Controls */}
        {!actionMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <div className="flex items-center gap-2">
              {canEdit && (
                <Button type="button" variant="outline" size="sm" onClick={() => { onClose(); onEdit?.(claim); }} className="gap-1">
                  <Edit2 className="w-3.5 h-3.5" /> {claim.status === 'sent_back' ? 'Edit & Resubmit' : 'Edit Claim'}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canReview && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActionMode('send_back')} className="text-amber-600 border-amber-500/30 gap-1">
                    <RotateCcw className="w-3.5 h-3.5" /> Send Back
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActionMode('reject')} className="text-rose-500 border-rose-500/30 gap-1">
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </Button>
                  <Button type="button" size="sm" onClick={() => setActionMode('approve')} className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </Button>
                </>
              )}
              {canPay && (
                <Button type="button" size="sm" onClick={() => setActionMode('mark_paid')} className="gap-1">
                  <Landmark className="w-3.5 h-3.5" /> Mark Paid
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

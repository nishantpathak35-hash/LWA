'use client';

import React, { useState, useEffect } from 'react';
import { Dialog, Button, Input, Textarea, StatusPill } from '../../ui/core';
import { Download, Sparkles, RotateCcw, XCircle, CheckCircle2, FileText } from 'lucide-react';
import { toast } from '../../ui/Toast';
import { generateGrnPdf } from '../../../app/lib/grnPdfGenerator';
import { previewProtectedFile, downloadProtectedFile } from '../hrms/HrmsDocumentsOnboarding';

export function GRNConvertDrawer({ grnId, onClose, call, canConvert, companyDetails = {}, onUpdated }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [invPreview, setInvPreview] = useState({ loading: false, blobUrl: null, mimeType: '' });
  const [matPreview, setMatPreview] = useState({ loading: false, blobUrl: null, mimeType: '' });
  const [activePhoto, setActivePhoto] = useState('invoice');
  const [actionMode, setActionMode] = useState('convert'); // 'convert' | 'send_back' | 'reject'
  const [busy, setBusy] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [actionRemarks, setActionRemarks] = useState('');

  const [invForm, setInvForm] = useState({
    invoiceNumber: '',
    invoiceDate: '',
    subtotal: '',
    cgstAmount: '0',
    sgstAmount: '0',
    igstAmount: '0',
    invoiceTotal: '',
    placeOfSupply: '',
    remarks: ''
  });

  useEffect(() => {
    if (!grnId) return;
    let active = true;
    const revokes = [];
    setLoading(true);
    setActionMode('convert');
    setActivePhoto('invoice');
    setActionRemarks('');

    call('getGRNDetail', grnId)
      .then(async (res) => {
        if (!active) return;
        setDetail(res);
        const g = res?.grn;
        setInvForm({
          invoiceNumber: g?.invoice_number || '',
          invoiceDate: g?.received_date || '',
          subtotal: '',
          cgstAmount: '0',
          sgstAmount: '0',
          igstAmount: '0',
          invoiceTotal: '',
          placeOfSupply: '',
          remarks: g?.remarks || ''
        });

        if (g?.invoice_photo_url) {
          setInvPreview({ loading: true, blobUrl: null, mimeType: '' });
          previewProtectedFile(g.invoice_photo_url)
            .then(p => { revokes.push(p.blobUrl); if (active) setInvPreview({ loading: false, ...p }); })
            .catch(() => { if (active) setInvPreview({ loading: false, blobUrl: null, mimeType: '' }); });
        }
        if (g?.material_photo_url) {
          setMatPreview({ loading: true, blobUrl: null, mimeType: '' });
          previewProtectedFile(g.material_photo_url)
            .then(p => { revokes.push(p.blobUrl); if (active) setMatPreview({ loading: false, ...p }); })
            .catch(() => { if (active) setMatPreview({ loading: false, blobUrl: null, mimeType: '' }); });
        }
      })
      .catch(err => toast.error(err?.message || 'Failed to load GRN details'))
      .finally(() => { if (active) setLoading(false); });

    return () => {
      active = false;
      revokes.forEach(u => URL.revokeObjectURL(u));
    };
  }, [grnId, call]);

  const handleAutoFillAI = async () => {
    if (!invPreview.blobUrl || ocrBusy) return;
    setOcrBusy(true);
    try {
      const resp = await fetch(invPreview.blobUrl);
      const blob = await resp.blob();
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Failed to read photo'));
        reader.readAsDataURL(blob);
      });
      const token = typeof window !== 'undefined' ? localStorage.getItem('lx_auth_token') : '';
      const aiRes = await fetch('/api/ai/parse-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'x-lwa-token': token } : {}) },
        body: JSON.stringify({ fileData: base64, fileType: blob.type || invPreview.mimeType || 'image/jpeg' })
      });
      const parsed = await aiRes.json();
      if (!aiRes.ok || parsed?.error) throw new Error(parsed?.error || 'OCR parsing failed');
      const d = parsed?.data || parsed;
      setInvForm(prev => ({
        ...prev,
        invoiceNumber: d.invoiceNumber || d.invoice_number || prev.invoiceNumber,
        invoiceDate: d.invoiceDate || d.invoice_date || prev.invoiceDate,
        subtotal: d.subtotal ?? prev.subtotal,
        cgstAmount: d.cgstAmount ?? d.cgst_amount ?? prev.cgstAmount,
        sgstAmount: d.sgstAmount ?? d.sgst_amount ?? prev.sgstAmount,
        igstAmount: d.igstAmount ?? d.igst_amount ?? prev.igstAmount,
        invoiceTotal: d.invoiceTotal ?? d.invoice_total ?? prev.invoiceTotal,
        placeOfSupply: d.placeOfSupply || prev.placeOfSupply
      }));
      toast.success('Invoice fields pre-filled from photo.');
    } catch (err) {
      toast.error(err?.message || 'AI auto-fill failed — please fill manually.');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleConvert = async (e) => {
    e.preventDefault();
    if (busy || !detail?.grn) return;
    setBusy(true);
    try {
      const subtotal = Number(invForm.subtotal || 0);
      const cgst = Number(invForm.cgstAmount || 0);
      const sgst = Number(invForm.sgstAmount || 0);
      const igst = Number(invForm.igstAmount || 0);
      const total = Number(invForm.invoiceTotal || (subtotal + cgst + sgst + igst));
      const res = await call('convertGRNToInvoice', detail.grn.id, {
        invoiceNumber: invForm.invoiceNumber,
        invoiceDate: invForm.invoiceDate,
        subtotal,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        taxAmount: cgst + sgst + igst,
        invoiceTotal: total,
        placeOfSupply: invForm.placeOfSupply,
        remarks: invForm.remarks
      });
      toast.success(`Converted ${res.grn_no} to Invoice ${res.invoice_number} (Submitted).`);
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Failed to convert GRN to invoice');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewAction = async (e) => {
    e.preventDefault();
    if (busy || !detail?.grn) return;
    if (!actionRemarks.trim()) {
      toast.error('Please enter remarks for the site team.');
      return;
    }
    setBusy(true);
    try {
      await call('reviewGRN', detail.grn.id, actionMode, actionRemarks.trim());
      toast.success(`GRN ${detail.grn.grn_no} marked as ${actionMode === 'send_back' ? 'Sent Back' : 'Rejected'}.`);
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Failed to update GRN');
    } finally {
      setBusy(false);
    }
  };

  const grn = detail?.grn;
  const currentPreview = activePhoto === 'material' ? matPreview : invPreview;
  const currentUrl = activePhoto === 'material' ? grn?.material_photo_url : grn?.invoice_photo_url;
  const currentName = activePhoto === 'material' ? grn?.material_photo_name : grn?.invoice_photo_name;

  return (
    <Dialog
      open={Boolean(grnId)}
      onClose={onClose}
      title={grn ? `${grn.grn_no} · ${grn.po_no}` : 'GRN Review'}
      maxWidth="max-w-5xl"
    >
      {loading || !grn ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading GRN details…</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          {/* Left: Site Photos + Received Items */}
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-muted/20 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActivePhoto('invoice')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${activePhoto === 'invoice' ? 'bg-card border border-border text-foreground shadow-xs' : 'text-muted-foreground'}`}
                  >
                    Invoice / Challan
                  </button>
                  {grn.material_photo_url && (
                    <button
                      type="button"
                      onClick={() => setActivePhoto('material')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${activePhoto === 'material' ? 'bg-card border border-border text-foreground shadow-xs' : 'text-muted-foreground'}`}
                    >
                      Material Photo
                    </button>
                  )}
                </div>
                {currentUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => downloadProtectedFile(currentUrl, currentName || `${grn.grn_no}.jpg`).catch(e => toast.error(e.message))}
                    className="h-7 px-2 text-[11px]"
                  >
                    <Download className="w-3 h-3" /> Download
                  </Button>
                )}
              </div>
              <div className="min-h-[260px] max-h-80 flex items-center justify-center rounded-md bg-background border border-border overflow-hidden">
                {currentPreview.loading ? (
                  <span className="text-muted-foreground">Loading photo…</span>
                ) : currentPreview.blobUrl ? (
                  String(currentPreview.mimeType || '').includes('pdf') ? (
                    <iframe src={currentPreview.blobUrl} title="GRN Document" className="w-full h-72 border-0" />
                  ) : (
                    <img src={currentPreview.blobUrl} alt="GRN" className="max-h-72 w-auto object-contain" />
                  )
                ) : (
                  <span className="text-muted-foreground">No preview available</span>
                )}
              </div>
            </div>

            <div className="border border-border rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-muted/40 border-b border-border font-medium text-foreground flex items-center justify-between gap-2">
                <span>Received Items ({(detail.items || []).length})</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => generateGrnPdf({ grn, items: detail.items || [], companyDetails })}
                    className="h-6 px-2 text-[11px]"
                  >
                    <FileText className="w-3 h-3" /> PDF Slip
                  </Button>
                  <StatusPill status={grn.status === 'converted' ? 'completed' : grn.status} />
                </div>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-muted/20 text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left font-medium">Item</th>
                    <th className="p-2 text-right font-medium">Ordered</th>
                    <th className="p-2 text-right font-medium">Recd</th>
                    <th className="p-2 text-left font-medium">Cond.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {(detail.items || []).map(it => (
                    <tr key={it.id}>
                      <td className="p-2 font-medium">{it.description} <span className="text-muted-foreground font-normal">({it.unit})</span></td>
                      <td className="p-2 text-right font-mono tabular-nums text-muted-foreground">{it.ordered_qty}</td>
                      <td className="p-2 text-right font-mono tabular-nums font-semibold">{it.received_qty}</td>
                      <td className="p-2 capitalize">{it.condition}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Finance Convert / Review Form */}
          <div className="space-y-3">
            <div className="p-3 rounded-lg border border-border bg-muted/30 grid grid-cols-2 gap-y-1.5 text-[11px]">
              <span className="text-muted-foreground">Vendor:</span><span className="font-medium text-foreground">{grn.vendor_name}</span>
              <span className="text-muted-foreground">Project:</span><span className="font-medium">{grn.project || 'General'}</span>
              <span className="text-muted-foreground">Received:</span><span className="font-mono">{grn.received_date}</span>
              <span className="text-muted-foreground">Challan #:</span><span className="font-mono">{grn.challan_no || '—'}</span>
              <span className="text-muted-foreground">Submitted By:</span><span className="truncate">{grn.submitted_by}</span>
              {grn.converted_invoice_id && (
                <>
                  <span className="text-muted-foreground">Converted Invoice:</span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">{grn.converted_invoice_id}</span>
                </>
              )}
            </div>

            {grn.status === 'pending' && canConvert ? (
              <>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/60 border border-border w-fit">
                  {[
                    { id: 'convert', label: 'Convert to Invoice', icon: CheckCircle2 },
                    { id: 'send_back', label: 'Send Back', icon: RotateCcw },
                    { id: 'reject', label: 'Reject', icon: XCircle }
                  ].map(t => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActionMode(t.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer ${actionMode === t.id ? 'bg-card border border-border text-foreground shadow-xs' : 'text-muted-foreground'}`}
                      >
                        <Icon className="w-3 h-3" /> {t.label}
                      </button>
                    );
                  })}
                </div>

                {actionMode === 'convert' ? (
                  <form onSubmit={handleConvert} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">Invoice Details (creates as Submitted)</span>
                      {invPreview.blobUrl && (
                        <Button type="button" variant="outline" size="sm" onClick={handleAutoFillAI} disabled={ocrBusy} className="h-7 text-[11px]">
                          <Sparkles className="w-3 h-3 text-primary" /> {ocrBusy ? 'Reading…' : 'Auto-fill with AI'}
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-medium block mb-1">Invoice Number *</label>
                        <Input required value={invForm.invoiceNumber} onChange={e => setInvForm(p => ({ ...p, invoiceNumber: e.target.value }))} placeholder="INV/26-27/..." />
                      </div>
                      <div>
                        <label className="font-medium block mb-1">Invoice Date *</label>
                        <Input type="date" required value={invForm.invoiceDate} onChange={e => setInvForm(p => ({ ...p, invoiceDate: e.target.value }))} />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-medium block mb-1">Subtotal (₹)</label>
                        <Input type="number" min="0" step="0.01" value={invForm.subtotal} onChange={e => setInvForm(p => ({ ...p, subtotal: e.target.value }))} />
                      </div>
                      <div>
                        <label className="font-medium block mb-1">Invoice Total (₹) *</label>
                        <Input type="number" min="0.01" step="0.01" required value={invForm.invoiceTotal} onChange={e => setInvForm(p => ({ ...p, invoiceTotal: e.target.value }))} />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div><label className="font-medium block mb-1">CGST (₹)</label><Input type="number" min="0" step="0.01" value={invForm.cgstAmount} onChange={e => setInvForm(p => ({ ...p, cgstAmount: e.target.value }))} /></div>
                      <div><label className="font-medium block mb-1">SGST (₹)</label><Input type="number" min="0" step="0.01" value={invForm.sgstAmount} onChange={e => setInvForm(p => ({ ...p, sgstAmount: e.target.value }))} /></div>
                      <div><label className="font-medium block mb-1">IGST (₹)</label><Input type="number" min="0" step="0.01" value={invForm.igstAmount} onChange={e => setInvForm(p => ({ ...p, igstAmount: e.target.value }))} /></div>
                    </div>
                    <div>
                      <label className="font-medium block mb-1">Remarks</label>
                      <Textarea rows={2} value={invForm.remarks} onChange={e => setInvForm(p => ({ ...p, remarks: e.target.value }))} />
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-border">
                      <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
                      <Button type="submit" variant="primary" size="sm" disabled={busy}>
                        {busy ? 'Converting…' : 'Approve & Convert to Invoice'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleReviewAction} className="space-y-3">
                    <div>
                      <label className="font-medium block mb-1">Reason / Remarks for Site Team *</label>
                      <Textarea rows={3} required value={actionRemarks} onChange={e => setActionRemarks(e.target.value)} placeholder="Explain what needs to be corrected or why rejected..." />
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-border">
                      <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
                      <Button type="submit" variant={actionMode === 'reject' ? 'destructive' : 'primary'} size="sm" disabled={busy}>
                        {busy ? 'Saving…' : (actionMode === 'reject' ? 'Confirm Reject' : 'Send Back to Site')}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            ) : (
              <div className="p-4 rounded-lg border border-border bg-card text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Status: <span className="capitalize">{String(grn.status).replace(/_/g, ' ')}</span></p>
                {grn.review_remarks && <p>{grn.review_remarks}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

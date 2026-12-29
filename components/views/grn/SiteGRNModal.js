'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Dialog, Button, Input, Select, Textarea, Badge } from '../../ui/core';
import { Camera, Upload, PackageCheck, FileImage, AlertTriangle } from 'lucide-react';
import { toast } from '../../ui/Toast';

const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

function getISTToday() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
  }
}

async function compressImageIfNeeded(file) {
  if (!file || !String(file.type || '').startsWith('image/') || file.size <= 900 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (blob && blob.size < file.size) {
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        } else {
          resolve(file);
        }
      }, 'image/jpeg', 0.78);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

async function toBase64Payload(file) {
  if (!file) return null;
  const prepared = await compressImageIfNeeded(file);
  if (prepared.size > MAX_PHOTO_BYTES) {
    throw new Error(`"${file.name}" exceeds 3 MB limit even after compression.`);
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error(`Failed to read "${file.name}"`));
    r.readAsDataURL(prepared);
  });
  return {
    name: prepared.name,
    type: prepared.type || 'image/jpeg',
    size: prepared.size,
    data: dataUrl
  };
}

export function SiteGRNModal({ open, onClose, pos = [], call, editGrn = null, onSaved }) {
  const activePOs = useMemo(() => {
    return (pos || []).filter(p => {
      const st = String(p.approval_status || p.status || '').toLowerCase();
      return !['draft', 'rejected', 'cancelled', 'canceled'].includes(st);
    });
  }, [pos]);

  const vendorOptions = useMemo(() => {
    const set = new Set();
    activePOs.forEach(p => {
      const name = String(p.vendor_name || p.vendor_key || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activePOs]);

  const [selectedVendor, setSelectedVendor] = useState('');
  const [poNo, setPoNo] = useState('');

  const vendorPOs = useMemo(() => {
    if (!selectedVendor) return [];
    const target = selectedVendor.trim().toLowerCase();
    return activePOs.filter(p => String(p.vendor_name || p.vendor_key || '').trim().toLowerCase() === target);
  }, [activePOs, selectedVendor]);
  const [receivedDate, setReceivedDate] = useState(getISTToday());
  const [challanNo, setChallanNo] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [invoiceFile, setInvoiceFile] = useState(null);
  const [materialFile, setMaterialFile] = useState(null);
  const [poItems, setPoItems] = useState([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editGrn?.grn) {
      setSelectedVendor(editGrn.grn.vendor_name || '');
      setPoNo(editGrn.grn.po_no || '');
      setReceivedDate(editGrn.grn.received_date || getISTToday());
      setChallanNo(editGrn.grn.challan_no || '');
      setInvoiceNumber(editGrn.grn.invoice_number || '');
      setRemarks(editGrn.grn.remarks || '');
      setInvoiceFile(null);
      setMaterialFile(null);
      setPoItems((editGrn.items || []).map(it => ({
        po_item_id: it.po_item_id,
        description: it.description,
        unit: it.unit || 'Nos',
        ordered_qty: Number(it.ordered_qty || 0),
        already_received_qty: 0,
        remaining_qty: Number(it.ordered_qty || 0),
        received_qty: String(it.received_qty ?? ''),
        condition: it.condition || 'good'
      })));
    } else {
      setSelectedVendor('');
      setPoNo('');
      setReceivedDate(getISTToday());
      setChallanNo('');
      setInvoiceNumber('');
      setRemarks('');
      setInvoiceFile(null);
      setMaterialFile(null);
      setPoItems([]);
    }
  }, [open, editGrn]);

  const handleVendorChange = (vendorName) => {
    setSelectedVendor(vendorName);
    setPoNo('');
    setPoItems([]);
    if (!vendorName) return;
    const target = vendorName.trim().toLowerCase();
    const matches = activePOs.filter(p => String(p.vendor_name || p.vendor_key || '').trim().toLowerCase() === target);
    if (matches.length === 1) {
      loadPOItems(matches[0].po_no);
    }
  };

  const loadPOItems = async (selectedPoNo) => {
    setPoNo(selectedPoNo);
    if (!selectedPoNo) {
      setPoItems([]);
      return;
    }
    setLoadingItems(true);
    try {
      const res = await call('getPOItemsForGRN', selectedPoNo);
      const list = Array.isArray(res?.items) ? res.items : [];
      setPoItems(list.map(it => ({
        ...it,
        received_qty: it.remaining_qty > 0 ? '' : '0',
        condition: 'good'
      })));
    } catch (err) {
      toast.error(err?.message || 'Failed to load PO line items');
      setPoItems([]);
    } finally {
      setLoadingItems(false);
    }
  };

  const updateLine = (idx, patch) => {
    setPoItems(prev => prev.map((it, i) => i === idx ? { ...it, ...patch } : it));
  };

  const fillRemainingAll = () => {
    setPoItems(prev => prev.map(it => ({
      ...it,
      received_qty: it.remaining_qty > 0 ? String(it.remaining_qty) : it.received_qty
    })));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!poNo) {
      toast.error('Please select a Purchase Order.');
      return;
    }
    if (!editGrn && !invoiceFile) {
      toast.error('Please capture or upload the vendor invoice / challan photo.');
      return;
    }
    const itemsPayload = poItems
      .map(it => ({
        po_item_id: it.po_item_id,
        description: it.description,
        unit: it.unit || 'Nos',
        ordered_qty: Number(it.ordered_qty || 0),
        received_qty: Number(it.received_qty || 0),
        condition: it.condition || 'good'
      }))
      .filter(it => it.received_qty > 0);

    if (itemsPayload.length === 0) {
      toast.error('Enter received quantity (> 0) for at least one PO line item.');
      return;
    }

    setSubmitting(true);
    try {
      const invPhoto = invoiceFile ? await toBase64Payload(invoiceFile) : null;
      const matPhoto = materialFile ? await toBase64Payload(materialFile) : null;

      if (editGrn?.grn?.id) {
        await call('updateGRN', editGrn.grn.id, {
          received_date: receivedDate,
          challan_no: challanNo,
          invoice_number: invoiceNumber,
          remarks,
          items: itemsPayload,
          ...(invPhoto ? { invoicePhotoName: invPhoto.name, invoicePhotoType: invPhoto.type, invoicePhotoSize: invPhoto.size, invoicePhotoData: invPhoto.data } : {}),
          ...(matPhoto ? { materialPhotoName: matPhoto.name, materialPhotoType: matPhoto.type, materialPhotoSize: matPhoto.size, materialPhotoData: matPhoto.data } : {})
        });
        toast.success(`GRN ${editGrn.grn.grn_no} updated & resubmitted for Finance review.`);
      } else {
        const res = await call('submitGRN', {
          po_no: poNo,
          received_date: receivedDate,
          challan_no: challanNo,
          invoice_number: invoiceNumber,
          remarks,
          items: itemsPayload,
          invoicePhotoName: invPhoto.name,
          invoicePhotoType: invPhoto.type,
          invoicePhotoSize: invPhoto.size,
          invoicePhotoData: invPhoto.data,
          ...(matPhoto ? { materialPhotoName: matPhoto.name, materialPhotoType: matPhoto.type, materialPhotoSize: matPhoto.size, materialPhotoData: matPhoto.data } : {})
        });
        toast.success(`GRN ${res?.grn_no || ''} submitted to Finance.`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Failed to submit GRN');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editGrn?.grn ? `Update & Resubmit ${editGrn.grn.grn_no}` : 'New Site GRN (Goods Receipt)'}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {editGrn?.grn?.review_remarks && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold block">Finance Remarks:</span>
              <span>{editGrn.grn.review_remarks}</span>
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="font-medium block mb-1">Vendor / Supplier *</label>
            <Select
              value={selectedVendor}
              disabled={Boolean(editGrn)}
              onChange={(e) => handleVendorChange(e.target.value)}
              required
            >
              <option value="">Select vendor...</option>
              {vendorOptions.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-medium block mb-1">Purchase Order *</label>
              <Select
                value={poNo}
                disabled={Boolean(editGrn) || !selectedVendor}
                onChange={(e) => loadPOItems(e.target.value)}
                required
              >
                <option value="">{selectedVendor ? 'Select PO...' : 'Select vendor first...'}</option>
                {vendorPOs.map(p => (
                  <option key={p.po_no} value={p.po_no}>
                    {p.po_no} — {p.project || 'General'}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="font-medium block mb-1">Received Date *</label>
              <Input type="date" value={receivedDate} onChange={e => setReceivedDate(e.target.value)} required />
            </div>
          </div>
        </div>

        {/* Camera Capture Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-lg border border-dashed border-border bg-muted/30 space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-medium flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-primary" />
                Vendor Invoice / Challan Photo {!editGrn && '*'}
              </label>
              {invoiceFile && <Badge variant="ok">{invoiceFile.name.slice(0, 18)}</Badge>}
            </div>
            <Input
              type="file"
              accept="image/*,.pdf"
              capture="environment"
              onChange={(e) => setInvoiceFile(e.target.files?.[0] || null)}
              className="text-xs"
            />
            {editGrn?.grn?.invoice_photo_name && !invoiceFile && (
              <p className="text-[11px] text-muted-foreground">Current: {editGrn.grn.invoice_photo_name}</p>
            )}
          </div>

          <div className="p-3 rounded-lg border border-dashed border-border bg-muted/30 space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-medium flex items-center gap-1.5">
                <FileImage className="w-3.5 h-3.5 text-muted-foreground" />
                Material Delivery Photo (optional)
              </label>
              {materialFile && <Badge variant="ok">{materialFile.name.slice(0, 18)}</Badge>}
            </div>
            <Input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setMaterialFile(e.target.files?.[0] || null)}
              className="text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-medium block mb-1">Delivery Challan #</label>
            <Input value={challanNo} onChange={e => setChallanNo(e.target.value)} placeholder="e.g. DC-4021" />
          </div>
          <div>
            <label className="font-medium block mb-1">Invoice # (if visible on bill)</label>
            <Input value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} placeholder="e.g. INV/26-27/108" />
          </div>
        </div>

        {/* Required PO Line Items */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium flex items-center gap-1.5 text-foreground">
              <PackageCheck className="w-3.5 h-3.5 text-primary" />
              Received PO Line Items *
            </span>
            {poItems.length > 0 && !editGrn && (
              <Button type="button" variant="outline" size="sm" onClick={fillRemainingAll} className="h-7 text-[11px]">
                Fill Remaining Qty
              </Button>
            )}
          </div>

          {loadingItems ? (
            <div className="p-4 text-center text-muted-foreground border border-border rounded-lg">Loading PO line items...</div>
          ) : poItems.length === 0 ? (
            <div className="p-4 text-center text-muted-foreground border border-border rounded-lg">
              {poNo ? 'No line items found on this PO.' : 'Select a Purchase Order to load line items.'}
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 sticky top-0 text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left font-medium">Item</th>
                    <th className="p-2 text-right font-medium">Ordered</th>
                    {!editGrn && <th className="p-2 text-right font-medium">Prev. Recd</th>}
                    <th className="p-2 text-right font-medium w-28">Received Now *</th>
                    <th className="p-2 text-left font-medium w-28">Condition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {poItems.map((it, idx) => (
                    <tr key={it.po_item_id ?? idx}>
                      <td className="p-2">
                        <div className="font-medium text-foreground">{it.description}</div>
                        <div className="text-[11px] text-muted-foreground">{it.unit}</div>
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{it.ordered_qty}</td>
                      {!editGrn && (
                        <td className="p-2 text-right font-mono tabular-nums text-muted-foreground">{it.already_received_qty}</td>
                      )}
                      <td className="p-2">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.received_qty}
                          onChange={e => updateLine(idx, { received_qty: e.target.value })}
                          placeholder="0"
                          className="h-7 text-right font-mono"
                        />
                      </td>
                      <td className="p-2">
                        <Select
                          value={it.condition || 'good'}
                          onChange={e => updateLine(idx, { condition: e.target.value })}
                          className="h-7 text-xs"
                        >
                          <option value="good">Good</option>
                          <option value="short">Short</option>
                          <option value="damaged">Damaged</option>
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <label className="font-medium block mb-1">Site Remarks</label>
          <Textarea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Delivery notes, shortages, unloading details..." />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" disabled={submitting}>
            {submitting ? 'Uploading…' : (editGrn ? 'Update & Resubmit' : 'Submit GRN to Finance')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Dialog, Button, Input, Select, Textarea, Badge } from '../../ui/core';
import { Plus, Trash2, AlertTriangle, Upload, FileText, Layers, Receipt } from 'lucide-react';

const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;
const FALLBACK_CATEGORIES = [
  'Site Travel & Fuel',
  'Vehicle Mileage (Per KM)',
  'Lodging & Boarding',
  'Client / Site Meals',
  'Petty Site Material',
  'Courier & Admin',
  'Other'
];

export function getISTDateString(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    return new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
  }
}

async function compressReceiptImageIfNeeded(file) {
  if (!file || !String(file.type || '').startsWith('image/') || file.size <= 1.2 * 1024 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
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
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

async function readFileAsPayload(file) {
  if (!file) return {};
  const prepared = await compressReceiptImageIfNeeded(file);
  if (prepared.size > MAX_RECEIPT_BYTES) {
    throw new Error(`"${file.name}" exceeds 3 MB limit. Please upload a smaller PDF or photo.`);
  }
  const fileData = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}"`));
    reader.readAsDataURL(prepared);
  });
  return {
    fileName: prepared.name,
    fileType: prepared.type,
    fileSize: prepared.size,
    fileData
  };
}

function makeEmptyLine(defaultCat = 'Site Travel & Fuel', defaultProject = '') {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    expense_date: getISTDateString(),
    category: defaultCat,
    project: defaultProject,
    amount: '',
    gst_amount: '',
    mileage_km: '',
    mileage_rate: '',
    bill_number: '',
    vendor_name: '',
    payout_channel: 'direct_bank',
    description: '',
    file: null
  };
}

export function ExpenseClaimModal({
  open,
  onClose,
  mode = 'create', // 'create' | 'edit' | 'report'
  initialClaim = null,
  categories = [],
  employees = [],
  projects = [],
  selfEmployeeId = '',
  callRpc,
  showToast,
  onSaved
}) {
  const catList = categories.length > 0 ? categories : FALLBACK_CATEGORIES.map(name => ({ name, code: name, receipt_required_above: 500, daily_limit: 0, monthly_limit: 0, is_mileage: 0, mileage_rate: 0 }));
  const catMap = useMemo(() => {
    const m = new Map();
    catList.forEach(c => m.set(String(c.name).toLowerCase(), c));
    return m;
  }, [catList]);

  const projectOptions = useMemo(() => {
    const set = new Set(['General Project']);
    (projects || []).forEach(p => {
      const name = typeof p === 'string' ? p : (p?.project || p?.name);
      if (name && String(name).trim()) set.add(String(name).trim());
    });
    return Array.from(set);
  }, [projects]);

  const [tabMode, setTabMode] = useState(mode === 'report' ? 'report' : 'single');
  const [employeeId, setEmployeeId] = useState(selfEmployeeId || initialClaim?.employee_id || '');
  const [reportTitle, setReportTitle] = useState('');
  const [reportProject, setReportProject] = useState('General Project');
  const [items, setItems] = useState([makeEmptyLine(catList[0]?.name || 'Site Travel & Fuel', 'General Project')]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmployeeId(selfEmployeeId || initialClaim?.employee_id || '');
    if (initialClaim) {
      setTabMode('single');
      setItems([{
        key: `edit-${initialClaim.id}`,
        expense_date: initialClaim.expense_date || getISTDateString(),
        category: initialClaim.category || catList[0]?.name || 'Site Travel & Fuel',
        project: initialClaim.project || 'General Project',
        amount: initialClaim.amount ?? '',
        gst_amount: initialClaim.gst_amount || '',
        mileage_km: initialClaim.mileage_km || '',
        mileage_rate: initialClaim.mileage_rate || '',
        bill_number: initialClaim.bill_number || '',
        vendor_name: initialClaim.vendor_name || '',
        payout_channel: initialClaim.payout_channel || 'direct_bank',
        description: initialClaim.description || '',
        file: null
      }]);
    } else {
      setTabMode(mode === 'report' ? 'report' : 'single');
      setReportTitle('');
      setReportProject('General Project');
      setItems([makeEmptyLine(catList[0]?.name || 'Site Travel & Fuel', 'General Project')]);
    }
  }, [open, initialClaim, mode, selfEmployeeId]);

  const updateItem = (idx, patch) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const next = { ...it, ...patch };
      if (patch.category !== undefined) {
        const meta = catMap.get(String(patch.category).toLowerCase());
        if (meta?.is_mileage && Number(meta.mileage_rate || 0) > 0) {
          next.mileage_rate = meta.mileage_rate;
          if (Number(next.mileage_km || 0) > 0) {
            next.amount = Math.round(Number(next.mileage_km) * Number(meta.mileage_rate) * 100) / 100;
          }
        }
      }
      if (patch.mileage_km !== undefined || patch.mileage_rate !== undefined) {
        const km = Number(next.mileage_km || 0);
        const rate = Number(next.mileage_rate || 0);
        if (km > 0 && rate > 0) {
          next.amount = Math.round(km * rate * 100) / 100;
        }
      }
      return next;
    }));
  };

  const getItemWarnings = (it) => {
    const warnings = [];
    const meta = catMap.get(String(it.category || '').toLowerCase());
    const amt = Number(it.amount || 0);
    const hasReceipt = Boolean(it.file) || Boolean(initialClaim?.receipt_url);
    if (meta && Number(meta.receipt_required_above || 0) > 0 && amt >= Number(meta.receipt_required_above) && !hasReceipt) {
      warnings.push(`Receipt missing (policy ≥ ₹${Number(meta.receipt_required_above).toLocaleString('en-IN')}) — will be flagged for approver`);
    }
    if (meta && Number(meta.daily_limit || 0) > 0 && amt > Number(meta.daily_limit)) {
      warnings.push(`Over daily limit (₹${Number(meta.daily_limit).toLocaleString('en-IN')}) — will be flagged`);
    }
    return warnings;
  };

  const totalReportAmount = items.reduce((s, it) => s + Number(it.amount || 0), 0);

  const handleSave = async (targetStatus) => {
    if (submitting) return;
    if (!selfEmployeeId && !employeeId) {
      showToast('Please select an employee.', 'error');
      return;
    }
    if (tabMode === 'report' && !reportTitle.trim()) {
      showToast('Please enter a report title (e.g. Mumbai Site Visit).', 'error');
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.expense_date || !it.category || !String(it.description || '').trim() || Number(it.amount || 0) <= 0) {
        showToast(`Line ${i + 1}: date, category, positive amount, and description are required.`, 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (initialClaim && tabMode === 'single') {
        const it = items[0];
        const filePayload = await readFileAsPayload(it.file);
        await callRpc('updateExpenseClaim', {
          claim_id: initialClaim.id,
          expense_date: it.expense_date,
          category: it.category,
          project: it.project || 'General Project',
          amount: Number(it.amount),
          gst_amount: Number(it.gst_amount || 0),
          mileage_km: Number(it.mileage_km || 0),
          mileage_rate: Number(it.mileage_rate || 0),
          bill_number: it.bill_number,
          vendor_name: it.vendor_name,
          payout_channel: it.payout_channel,
          description: it.description.trim(),
          submit: targetStatus === 'pending',
          status: targetStatus,
          ...filePayload
        });
        showToast(targetStatus === 'pending' ? 'Expense claim updated & submitted.' : 'Expense draft updated.');
      } else if (tabMode === 'report') {
        const preparedItems = [];
        for (const it of items) {
          const filePayload = await readFileAsPayload(it.file);
          preparedItems.push({
            expense_date: it.expense_date,
            category: it.category,
            project: it.project || reportProject || 'General Project',
            amount: Number(it.amount),
            gst_amount: Number(it.gst_amount || 0),
            mileage_km: Number(it.mileage_km || 0),
            mileage_rate: Number(it.mileage_rate || 0),
            bill_number: it.bill_number,
            vendor_name: it.vendor_name,
            payout_channel: it.payout_channel,
            description: it.description.trim(),
            ...filePayload
          });
        }
        const res = await callRpc('submitExpenseReport', {
          employee_id: selfEmployeeId || employeeId,
          title: reportTitle.trim(),
          project: reportProject || 'General Project',
          status: targetStatus,
          items: preparedItems
        });
        showToast(`Expense report ${res?.report_no || ''} (${preparedItems.length} items) ${targetStatus === 'draft' ? 'saved as draft' : 'submitted'}.`);
      } else {
        const it = items[0];
        const filePayload = await readFileAsPayload(it.file);
        const res = await callRpc('submitExpenseClaim', {
          employee_id: selfEmployeeId || employeeId,
          expense_date: it.expense_date,
          category: it.category,
          project: it.project || 'General Project',
          amount: Number(it.amount),
          gst_amount: Number(it.gst_amount || 0),
          mileage_km: Number(it.mileage_km || 0),
          mileage_rate: Number(it.mileage_rate || 0),
          bill_number: it.bill_number,
          vendor_name: it.vendor_name,
          payout_channel: it.payout_channel,
          description: it.description.trim(),
          status: targetStatus,
          ...filePayload
        });
        showToast(
          targetStatus === 'draft'
            ? `Draft saved (${res?.claim_no || ''}).`
            : res?.policy_flag
              ? `Claim submitted (${res?.claim_no || ''}) with policy flag for review.`
              : `Expense claim submitted (${res?.claim_no || ''}).`
        );
      }
      onSaved?.();
      onClose();
    } catch (err) {
      showToast(err?.message || 'Failed to save expense claim', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initialClaim ? `Edit Expense Claim (${initialClaim.claim_no || `#${initialClaim.id}`})` : (tabMode === 'report' ? 'New Multi-Item Expense Report' : 'New Expense Claim')}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        {!initialClaim && (
          <div className="flex items-center gap-2 p-1 rounded-lg bg-muted/50 border border-border w-fit">
            <button
              type="button"
              onClick={() => {
                setTabMode('single');
                setItems(prev => prev.slice(0, 1));
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${tabMode === 'single' ? 'bg-card text-foreground shadow-xs border border-border' : 'text-muted-foreground'}`}
            >
              <Receipt className="w-3.5 h-3.5" /> Single Claim
            </button>
            <button
              type="button"
              onClick={() => setTabMode('report')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${tabMode === 'report' ? 'bg-card text-foreground shadow-xs border border-border' : 'text-muted-foreground'}`}
            >
              <Layers className="w-3.5 h-3.5" /> Multi-Item Report
            </button>
          </div>
        )}

        {!selfEmployeeId && !initialClaim && (
          <div>
            <label className="font-semibold">Employee *</label>
            <Select value={employeeId} onChange={e => setEmployeeId(e.target.value)} className="mt-1 h-8 text-xs">
              <option value="">-- Select Employee --</option>
              {employees.map(emp => (
                <option key={emp.employee_id} value={emp.employee_id}>{emp.name} ({emp.employee_id})</option>
              ))}
            </Select>
          </div>
        )}

        {tabMode === 'report' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-muted/30 border border-border">
            <div>
              <label className="font-semibold">Report / Trip Title *</label>
              <Input
                value={reportTitle}
                onChange={e => setReportTitle(e.target.value)}
                placeholder="e.g. Mumbai Site Visit — Dec 2026"
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold">Default Project / Site</label>
              <Select value={reportProject} onChange={e => setReportProject(e.target.value)} className="mt-1 h-8 text-xs">
                {projectOptions.map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
            </div>
          </div>
        )}

        <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
          {items.map((it, idx) => {
            const meta = catMap.get(String(it.category || '').toLowerCase());
            const warnings = getItemWarnings(it);
            return (
              <div key={it.key} className="p-3.5 rounded-xl border border-border bg-card space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-foreground flex items-center gap-2">
                    <span>{tabMode === 'report' ? `Item #${idx + 1}` : 'Expense Details'}</span>
                    {meta && (Number(meta.daily_limit) > 0 || Number(meta.receipt_required_above) > 0) && (
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {Number(meta.daily_limit) > 0 ? `Limit ₹${Number(meta.daily_limit).toLocaleString('en-IN')}/day` : ''}
                        {Number(meta.daily_limit) > 0 && Number(meta.receipt_required_above) > 0 ? ' · ' : ''}
                        {Number(meta.receipt_required_above) > 0 ? `Receipt ≥ ₹${Number(meta.receipt_required_above).toLocaleString('en-IN')}` : ''}
                      </span>
                    )}
                  </div>
                  {tabMode === 'report' && items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                      className="h-6 px-2 text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="font-medium">Expense Date *</label>
                    <Input type="date" value={it.expense_date} onChange={e => updateItem(idx, { expense_date: e.target.value })} className="mt-1 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="font-medium">Category *</label>
                    <Select value={it.category} onChange={e => updateItem(idx, { category: e.target.value })} className="mt-1 h-8 text-xs">
                      {catList.map(c => <option key={c.code || c.name} value={c.name}>{c.name}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="font-medium">Project / Site</label>
                    <Select value={it.project} onChange={e => updateItem(idx, { project: e.target.value })} className="mt-1 h-8 text-xs">
                      {projectOptions.map(p => <option key={p} value={p}>{p}</option>)}
                    </Select>
                  </div>
                </div>

                {meta?.is_mileage ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-lg bg-primary/5 border border-primary/20">
                    <div>
                      <label className="font-medium">Distance (KM)</label>
                      <Input type="number" min="0" step="0.1" value={it.mileage_km} onChange={e => updateItem(idx, { mileage_km: e.target.value })} placeholder="e.g. 42.5" className="mt-1 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="font-medium">Rate (₹/KM)</label>
                      <Input type="number" min="0" step="0.5" value={it.mileage_rate || meta.mileage_rate || 0} onChange={e => updateItem(idx, { mileage_rate: e.target.value })} className="mt-1 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="font-medium">Calculated Amount (₹) *</label>
                      <Input type="number" min="0.01" step="0.01" value={it.amount} onChange={e => updateItem(idx, { amount: e.target.value })} className="mt-1 h-8 text-xs font-bold" />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="font-medium">Amount (₹) *</label>
                      <Input type="number" min="0.01" step="0.01" value={it.amount} onChange={e => updateItem(idx, { amount: e.target.value })} placeholder="e.g. 450.50" className="mt-1 h-8 text-xs font-semibold" />
                    </div>
                    <div>
                      <label className="font-medium">GST Included (₹)</label>
                      <Input type="number" min="0" step="0.01" value={it.gst_amount} onChange={e => updateItem(idx, { gst_amount: e.target.value })} placeholder="Optional" className="mt-1 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="font-medium">Payout Preference *</label>
                      <Select value={it.payout_channel} onChange={e => updateItem(idx, { payout_channel: e.target.value })} className="mt-1 h-8 text-xs">
                        <option value="direct_bank">Direct Bank Transfer (UTR)</option>
                        <option value="payroll">Include in Next Payroll</option>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-medium">Vendor / Merchant Name</label>
                    <Input value={it.vendor_name} onChange={e => updateItem(idx, { vendor_name: e.target.value })} placeholder="e.g. Indian Oil / Uber / Hotel" className="mt-1 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="font-medium">Bill / Invoice #</label>
                    <Input value={it.bill_number} onChange={e => updateItem(idx, { bill_number: e.target.value })} placeholder="e.g. INV-8821" className="mt-1 h-8 text-xs" />
                  </div>
                </div>

                <div>
                  <label className="font-medium">Description / Purpose *</label>
                  <Textarea rows={2} value={it.description} onChange={e => updateItem(idx, { description: e.target.value })} placeholder="Site visit details, material purpose, from-to location..." className="mt-1 text-xs" />
                </div>

                <div>
                  <label className="font-medium flex items-center gap-1">
                    <Upload className="w-3 h-3" /> Bill / Receipt (PDF, JPG, PNG — max 3 MB, auto-compressed)
                  </label>
                  <div className="flex items-center gap-2 mt-1">
                    <Input type="file" accept=".pdf,.jpg,.jpeg,.png,image/*" onChange={e => updateItem(idx, { file: e.target.files?.[0] || null })} className="text-xs h-8" />
                    {it.file && <Badge variant="outline" className="text-[10px] shrink-0"><FileText className="w-3 h-3 mr-1" />{it.file.name}</Badge>}
                    {!it.file && initialClaim?.receipt_name && (
                      <Badge variant="outline" className="text-[10px] shrink-0 text-emerald-600">Current: {initialClaim.receipt_name}</Badge>
                    )}
                  </div>
                </div>

                {warnings.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 space-y-1">
                    {warnings.map((w, wi) => (
                      <div key={wi} className="flex items-start gap-1.5 text-[11px]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {tabMode === 'report' && items.length < 25 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setItems(prev => [...prev, makeEmptyLine(catList[0]?.name || 'Site Travel & Fuel', reportProject || 'General Project')])}
            className="w-full h-8 text-xs border-dashed gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Add Another Expense Item
          </Button>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
          <div className="text-xs text-muted-foreground">
            {tabMode === 'report' ? (
              <>Total ({items.length} item{items.length !== 1 ? 's' : ''}): <strong className="text-foreground text-sm">₹{totalReportAmount.toLocaleString('en-IN')}</strong></>
            ) : (
              <span>Policy issues are flagged for reviewer — never blocked.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => handleSave('draft')} disabled={submitting}>
              {submitting ? 'Saving...' : 'Save as Draft'}
            </Button>
            <Button type="button" size="sm" onClick={() => handleSave('pending')} disabled={submitting}>
              {submitting ? 'Submitting...' : (initialClaim?.status === 'sent_back' ? 'Resubmit Claim' : 'Submit for Approval')}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

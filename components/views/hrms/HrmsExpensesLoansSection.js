'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { Receipt, CreditCard, Plus, Download, CheckCircle2, XCircle, RefreshCw, Eye, Trash2 } from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { downloadProtectedFile, previewProtectedFile } from './HrmsDocumentsOnboarding';

const EXPENSE_CATEGORIES = ['Site Travel & Fuel', 'Lodging & Boarding', 'Client / Site Meals', 'Petty Site Material', 'Courier & Admin', 'Other'];
const MAX_RECEIPT_BYTES = 3 * 1024 * 1024; // Keep base64 payload comfortably under Vercel's 4.5 MB limit

function getISTDateString(d = new Date()) {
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
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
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

export function HrmsExpensesLoansSection({ employees = [], callRpc, isHR, canAccessPayroll, canApproveExpense, canMarkExpensePaid, showToast, selfEmployeeId = '' }) {
  const allowApproveExp = canApproveExpense ?? isHR;
  const allowMarkPaidExp = canMarkExpensePaid ?? (isHR || canAccessPayroll);
  const [subTab, setSubTab] = useState('expenses'); // 'expenses' | 'loans'
  const [claims, setClaims] = useState([]);
  const [loans, setLoans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState(null);
  const [expReviewModal, setExpReviewModal] = useState(null);
  const [loanReviewModal, setLoanReviewModal] = useState(null);
  const [submittingExp, setSubmittingExp] = useState(false);
  const [submittingLoan, setSubmittingLoan] = useState(false);

  const handleOpenReceipt = async (claim) => {
    if (!claim?.receipt_url) return;
    try {
      const { blobUrl, mimeType } = await previewProtectedFile(claim.receipt_url);
      setReceiptPreview({
        title: `Supporting Document — ${claim.employee_name || claim.employee_id} (${claim.expense_date})`,
        blobUrl,
        mimeType,
        fileName: claim.receipt_name || `Receipt_${claim.id}.pdf`,
        fileUrl: claim.receipt_url
      });
    } catch (err) {
      showToast(err?.message || 'Unable to load supporting document', 'error');
    }
  };

  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    employee_id: selfEmployeeId || '',
    expense_date: getISTDateString(),
    category: 'Site Travel & Fuel',
    amount: '',
    description: '',
    file: null
  });

  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [loanForm, setLoanForm] = useState({
    employee_id: selfEmployeeId || '',
    loan_type: 'salary_advance',
    principal_amount: '',
    total_installments: 3,
    start_month: new Date().getMonth() + 1,
    start_year: new Date().getFullYear(),
    reason: ''
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const f = selfEmployeeId ? { employee_id: selfEmployeeId } : {};
      const [cRes, lRes] = await Promise.allSettled([
        callRpc('listExpenseClaims', f),
        callRpc('listLoansAdvances', f)
      ]);
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) {
        setClaims(cRes.value);
      } else if (cRes.status === 'rejected') {
        showToast(cRes.reason?.message || 'Failed to load expense claims', 'error');
      }
      if (lRes.status === 'fulfilled' && Array.isArray(lRes.value)) {
        setLoans(lRes.value);
      } else if (lRes.status === 'rejected') {
        showToast(lRes.reason?.message || 'Failed to load salary advances / loans', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [callRpc, selfEmployeeId, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitExpense = async (e) => {
    e.preventDefault();
    if (submittingExp) return;
    const numericAmount = Number(expForm.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('Please enter a valid positive amount.', 'error');
      return;
    }
    setSubmittingExp(true);
    try {
      let payload = {
        employee_id: selfEmployeeId || expForm.employee_id,
        expense_date: expForm.expense_date,
        category: expForm.category,
        amount: numericAmount,
        description: expForm.description.trim()
      };
      if (expForm.file) {
        const preparedFile = await compressReceiptImageIfNeeded(expForm.file);
        if (preparedFile.size > MAX_RECEIPT_BYTES) {
          throw new Error('Receipt file exceeds 3 MB limit. Please upload a smaller PDF or photo.');
        }
        const fileData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to read receipt file'));
          reader.readAsDataURL(preparedFile);
        });
        payload = {
          ...payload,
          fileName: preparedFile.name,
          fileType: preparedFile.type,
          fileSize: preparedFile.size,
          fileData
        };
      }
      await callRpc('submitExpenseClaim', payload);
      showToast('Expense claim submitted.');
      setExpModalOpen(false);
      setExpForm({ ...expForm, amount: '', description: '', file: null, expense_date: getISTDateString() });
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to submit expense claim', 'error');
    } finally {
      setSubmittingExp(false);
    }
  };

  const openExpenseReviewModal = async (claim, action) => {
    setExpReviewModal({
      claim,
      action,
      remarks: '',
      submitting: false,
      previewBlobUrl: null,
      previewMimeType: '',
      previewLoading: Boolean(claim?.receipt_url)
    });
    if (claim?.receipt_url) {
      try {
        const { blobUrl, mimeType } = await previewProtectedFile(claim.receipt_url);
        setExpReviewModal(prev => prev && prev.claim?.id === claim.id
          ? { ...prev, previewBlobUrl: blobUrl, previewMimeType: mimeType, previewLoading: false }
          : prev);
      } catch {
        setExpReviewModal(prev => prev && prev.claim?.id === claim.id ? { ...prev, previewLoading: false } : prev);
      }
    }
  };

  const closeExpenseReviewModal = () => {
    if (expReviewModal?.previewBlobUrl) URL.revokeObjectURL(expReviewModal.previewBlobUrl);
    setExpReviewModal(null);
  };

  const handleConfirmExpenseReview = async (e) => {
    e.preventDefault();
    if (!expReviewModal) return;
    const { claim, action, remarks } = expReviewModal;
    setExpReviewModal(prev => ({ ...prev, submitting: true }));
    try {
      const res = await callRpc('reviewExpenseClaim', { claim_id: claim.id, action, remarks });
      showToast(
        res.status === 'reimbursed'
          ? 'Expense marked as paid.'
          : res.status === 'pending_l2'
            ? 'Approved Level 1 — sent to HR/Finance.'
            : `Expense claim ${res.status}.`
      );
      closeExpenseReviewModal();
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to update expense claim', 'error');
      setExpReviewModal(prev => prev ? { ...prev, submitting: false } : null);
    }
  };

  const handleSubmitLoan = async (e) => {
    e.preventDefault();
    if (submittingLoan) return;
    setSubmittingLoan(true);
    try {
      await callRpc('applyLoanAdvance', {
        ...loanForm,
        employee_id: selfEmployeeId || loanForm.employee_id,
        principal_amount: Number(loanForm.principal_amount),
        total_installments: Number(loanForm.total_installments)
      });
      showToast('Salary advance / loan request submitted.');
      setLoanModalOpen(false);
      setLoanForm({ ...loanForm, principal_amount: '', reason: '' });
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to submit loan request', 'error');
    } finally {
      setSubmittingLoan(false);
    }
  };

  const handleConfirmLoanReview = async (e) => {
    e.preventDefault();
    if (!loanReviewModal) return;
    const { loan, action, remarks } = loanReviewModal;
    setLoanReviewModal(prev => ({ ...prev, submitting: true }));
    try {
      await callRpc('reviewLoanAdvance', { loan_id: loan.id, action, remarks });
      showToast(`Loan ${action === 'approve' ? 'approved' : 'rejected'}.`);
      setLoanReviewModal(null);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to review loan request', 'error');
      setLoanReviewModal(prev => prev ? { ...prev, submitting: false } : null);
    }
  };

  const expStats = {
    pendingCount: claims.filter(c => c.status === 'pending' || c.status === 'pending_l2').length,
    pendingAmt: claims.filter(c => c.status === 'pending' || c.status === 'pending_l2').reduce((s, c) => s + Number(c.amount || 0), 0),
    approvedCount: claims.filter(c => c.status === 'approved').length,
    approvedAmt: claims.filter(c => c.status === 'approved').reduce((s, c) => s + Number(c.amount || 0), 0),
    reimbursedAmt: claims.filter(c => c.status === 'reimbursed').reduce((s, c) => s + Number(c.amount || 0), 0),
  };
  const loanStats = {
    pendingCount: loans.filter(l => l.status === 'pending').length,
    pendingAmt: loans.filter(l => l.status === 'pending').reduce((s, l) => s + Number(l.principal_amount || 0), 0),
    activeCount: loans.filter(l => l.status === 'active').length,
    outstandingAmt: loans.filter(l => l.status === 'active').reduce((s, l) => s + Number(l.remaining_amount ?? l.principal_amount ?? 0), 0),
  };

  return (
    <div className="space-y-5">
      {/* Architectural Underline Tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setSubTab('expenses')}
            className={cn(
              'pb-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 -mb-px transition-colors cursor-pointer',
              subTab === 'expenses'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <Receipt className={cn('w-3.5 h-3.5', subTab === 'expenses' && 'text-primary')} />
            <span>Expense Reimbursements</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
              {claims.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('loans')}
            className={cn(
              'pb-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 -mb-px transition-colors cursor-pointer',
              subTab === 'loans'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <CreditCard className={cn('w-3.5 h-3.5', subTab === 'loans' && 'text-primary')} />
            <span>Salary Advances &amp; Loans</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
              {loans.length}
            </span>
          </button>
        </div>

        <div className="pb-2 flex items-center gap-2">
          {subTab === 'expenses' ? (
            <Button size="sm" onClick={() => setExpModalOpen(true)} className="h-8 text-xs gap-1.5 shadow-xs">
              <Plus className="w-3.5 h-3.5" /> Submit Expense Claim
            </Button>
          ) : (
            <Button size="sm" onClick={() => setLoanModalOpen(true)} className="h-8 text-xs gap-1.5 shadow-xs">
              <Plus className="w-3.5 h-3.5" /> Apply Salary Advance / Loan
            </Button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      {subTab === 'expenses' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Pending Approval</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">₹{expStats.pendingAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-amber-500 font-medium">{expStats.pendingCount} claim{expStats.pendingCount !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Approved · Ready to Pay</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">₹{expStats.approvedAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-emerald-500 font-medium">{expStats.approvedCount} claim{expStats.approvedCount !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Total Reimbursed</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">₹{expStats.reimbursedAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-muted-foreground">Disbursed</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Pending Requests</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">₹{loanStats.pendingAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-amber-500 font-medium">{loanStats.pendingCount} request{loanStats.pendingCount !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Active Advances / Loans</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">{loanStats.activeCount}</span>
              <span className="text-[11px] text-emerald-500 font-medium">Recovering via EMI</span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-border bg-card">
            <div className="text-[11px] font-medium text-muted-foreground">Total Outstanding</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-foreground tabular-nums">₹{loanStats.outstandingAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-muted-foreground">Remaining</span>
            </div>
          </div>
        </div>
      )}

      {subTab === 'expenses' && (
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                  <TableHead className="text-xs">Date &amp; Category</TableHead>
                  <TableHead className="text-xs">Description / Site</TableHead>
                  <TableHead className="text-xs text-right">Amount</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Supporting Doc</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {claims.length === 0 ? (
                  <TableRow><TableCell colSpan={selfEmployeeId ? 6 : 7} className="text-center py-8 text-xs text-muted-foreground">No expense claims found.</TableCell></TableRow>
                ) : (
                  claims.map(c => (
                    <TableRow key={c.id}>
                      {!selfEmployeeId && (
                        <TableCell>
                          <div className="text-xs font-bold">{c.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{c.employee_id}</div>
                        </TableCell>
                      )}
                      <TableCell>
                        <div className="text-xs font-mono">{c.expense_date}</div>
                        <div className="text-[11px] text-muted-foreground">{c.category}</div>
                      </TableCell>
                      <TableCell className="text-xs max-w-xs">
                        <div className="truncate font-medium">{c.description}</div>
                        <div className="text-[10px] text-muted-foreground">{c.project || 'General'}</div>
                      </TableCell>
                      <TableCell className="text-xs text-right font-bold">₹{Number(c.amount || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-[10px] uppercase font-bold',
                          c.status === 'reimbursed' ? 'text-blue-500 border-blue-500/30' :
                          c.status === 'approved' ? 'text-emerald-500 border-emerald-500/30' :
                          c.status === 'rejected' ? 'text-rose-500 border-rose-500/30' : 'text-amber-500 border-amber-500/30'
                        )}>{c.status}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {c.receipt_url ? (
                          <div className="flex items-center gap-1">
                            <Button variant="outline" size="sm" onClick={() => handleOpenReceipt(c)} className="h-7 px-2.5 text-[11px] border-border hover:border-primary/40 hover:text-primary gap-1" title="Preview Supporting Document">
                              <Eye className="w-3.5 h-3.5" /> View Doc
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => downloadProtectedFile(c.receipt_url, c.receipt_name || `Receipt_${c.id}.pdf`).catch(e => showToast(e.message, 'error'))} className="h-7 px-1.5 text-xs text-muted-foreground hover:text-foreground" title="Download Receipt">
                              <Download className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-1.5 whitespace-nowrap">
                        {!selfEmployeeId && allowApproveExp && c.status === 'pending' && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => openExpenseReviewModal(c, 'approve')} className="h-7 px-2.5 text-[11px] text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10">Approve</Button>
                            <Button variant="outline" size="sm" onClick={() => openExpenseReviewModal(c, 'reject')} className="h-7 px-2.5 text-[11px] text-rose-500 border-rose-500/30 hover:bg-rose-500/10">Reject</Button>
                          </>
                        )}
                        {!selfEmployeeId && allowMarkPaidExp && c.status === 'approved' && (
                          <Button size="sm" onClick={() => openExpenseReviewModal(c, 'mark_paid')} className="h-7 px-3 text-[11px]">Mark Paid</Button>
                        )}
                        {c.status !== 'reimbursed' && ((isHR && !selfEmployeeId) || c.status === 'pending') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              if (typeof window !== 'undefined' && !window.confirm(`Delete expense claim of ₹${Number(c.amount || 0).toLocaleString('en-IN')} (${c.category})?`)) return;
                              try {
                                await callRpc('deleteExpenseClaim', { claim_id: c.id });
                                showToast('Expense claim deleted.');
                                loadData();
                              } catch (err) {
                                showToast(err?.message || 'Failed to delete expense claim', 'error');
                              }
                            }}
                            className="h-7 px-2 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
                            title="Delete Expense Claim"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {subTab === 'loans' && (
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                  <TableHead className="text-xs">Type &amp; Reason</TableHead>
                  <TableHead className="text-xs text-right">Principal</TableHead>
                  <TableHead className="text-xs text-right">EMI / Progress</TableHead>
                  <TableHead className="text-xs text-right">Remaining</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  {!selfEmployeeId && <TableHead className="text-xs text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loans.length === 0 ? (
                  <TableRow><TableCell colSpan={selfEmployeeId ? 5 : 7} className="text-center py-8 text-xs text-muted-foreground">No salary loans or advances found.</TableCell></TableRow>
                ) : (
                  loans.map(l => (
                    <TableRow key={l.id}>
                      {!selfEmployeeId && (
                        <TableCell>
                          <div className="text-xs font-bold">{l.employee_name}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{l.employee_id}</div>
                        </TableCell>
                      )}
                      <TableCell>
                        <div className="text-xs font-semibold capitalize">{String(l.loan_type).replace(/_/g, ' ')}</div>
                        <div className="text-[11px] text-muted-foreground">{l.reason || `Starts ${l.start_month}/${l.start_year}`}</div>
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(l.principal_amount || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(l.emi_amount || 0).toLocaleString('en-IN')} ({l.paid_installments}/{l.total_installments})</TableCell>
                      <TableCell className="text-xs text-right font-bold text-amber-500">₹{Number(l.remaining_amount || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-[10px] uppercase font-bold',
                          l.status === 'active' ? 'text-emerald-500 border-emerald-500/30' :
                          l.status === 'completed' ? 'text-blue-500 border-blue-500/30' :
                          l.status === 'rejected' ? 'text-rose-500 border-rose-500/30' : 'text-amber-500 border-amber-500/30'
                        )}>{l.status}</Badge>
                      </TableCell>
                      {!selfEmployeeId && (
                        <TableCell className="text-right space-x-1">
                          {(isHR || canAccessPayroll) && l.status === 'pending' && (
                            <>
                              <Button size="sm" onClick={() => setLoanReviewModal({ loan: l, action: 'approve', remarks: '', submitting: false })} className="h-7 px-2 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">Approve</Button>
                              <Button variant="outline" size="sm" onClick={() => setLoanReviewModal({ loan: l, action: 'reject', remarks: '', submitting: false })} className="h-7 px-2 text-[11px] text-rose-500 border-rose-500/30">Reject</Button>
                            </>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {expModalOpen && (
        <Dialog open={expModalOpen} onClose={() => setExpModalOpen(false)} title="Submit Expense Claim" maxWidth="max-w-md">
          <form onSubmit={handleSubmitExpense} className="space-y-3 text-xs">
            {!selfEmployeeId && (
              <div>
                <label className="font-medium">Employee *</label>
                <Select required value={expForm.employee_id} onChange={e => setExpForm({ ...expForm, employee_id: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="">-- Select Employee --</option>
                  {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div><label className="font-medium">Date *</label><Input type="date" required value={expForm.expense_date} onChange={e => setExpForm({ ...expForm, expense_date: e.target.value })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-medium">Amount (₹) *</label><Input type="number" min="0.01" step="0.01" required value={expForm.amount} onChange={e => setExpForm({ ...expForm, amount: e.target.value })} placeholder="e.g. 450.50" className="mt-1 h-8 text-xs" /></div>
            </div>
            <div>
              <label className="font-medium">Category</label>
              <Select value={expForm.category} onChange={e => setExpForm({ ...expForm, category: e.target.value })} className="mt-1 h-8 text-xs">
                {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div><label className="font-medium">Description *</label><Textarea required value={expForm.description} onChange={e => setExpForm({ ...expForm, description: e.target.value })} placeholder="Site visit travel / material bill details..." className="mt-1 text-xs" /></div>
            <div>
              <label className="font-medium">Bill / Receipt (PDF, JPG, PNG — max 3 MB)</label>
              <Input type="file" accept=".pdf,.jpg,.jpeg,.png,image/*" onChange={e => setExpForm({ ...expForm, file: e.target.files?.[0] || null })} className="mt-1 text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setExpModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={submittingExp}>{submittingExp ? 'Submitting...' : 'Submit Claim'}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {loanModalOpen && (
        <Dialog open={loanModalOpen} onClose={() => setLoanModalOpen(false)} title="Request Salary Advance / Loan" maxWidth="max-w-md">
          <form onSubmit={handleSubmitLoan} className="space-y-3 text-xs">
            {!selfEmployeeId && (
              <div>
                <label className="font-medium">Employee *</label>
                <Select required value={loanForm.employee_id} onChange={e => setLoanForm({ ...loanForm, employee_id: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="">-- Select Employee --</option>
                  {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-medium">Type</label>
                <Select value={loanForm.loan_type} onChange={e => setLoanForm({ ...loanForm, loan_type: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="salary_advance">Salary Advance</option>
                  <option value="personal_loan">Staff Loan (EMI)</option>
                </Select>
              </div>
              <div><label className="font-medium">Amount (₹) *</label><Input type="number" min="500" step="1" required value={loanForm.principal_amount} onChange={e => setLoanForm({ ...loanForm, principal_amount: e.target.value })} className="mt-1 h-8 text-xs" /></div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div><label className="font-medium">EMIs (Months)</label><Input type="number" min="1" max="36" value={loanForm.total_installments} onChange={e => setLoanForm({ ...loanForm, total_installments: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-medium">Start Month</label><Input type="number" min="1" max="12" value={loanForm.start_month} onChange={e => setLoanForm({ ...loanForm, start_month: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-medium">Start Year</label><Input type="number" value={loanForm.start_year} onChange={e => setLoanForm({ ...loanForm, start_year: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
            </div>
            <div><label className="font-medium">Reason *</label><Textarea required value={loanForm.reason} onChange={e => setLoanForm({ ...loanForm, reason: e.target.value })} className="mt-1 text-xs" /></div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setLoanModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={submittingLoan}>{submittingLoan ? 'Submitting...' : 'Submit Request'}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {expReviewModal && (
        <Dialog
          open={!!expReviewModal}
          onClose={closeExpenseReviewModal}
          title={
            expReviewModal.action === 'mark_paid'
              ? 'Mark Expense Claim as Paid'
              : expReviewModal.action === 'approve'
                ? 'Review & Approve Expense Claim'
                : 'Reject Expense Claim'
          }
          maxWidth="max-w-3xl"
        >
          <form onSubmit={handleConfirmExpenseReview} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Claim Details & Remarks */}
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-1.5">
                  <div className="font-bold text-sm text-foreground">{expReviewModal.claim.employee_name} ({expReviewModal.claim.employee_id})</div>
                  <div className="text-muted-foreground">{expReviewModal.claim.expense_date} · {expReviewModal.claim.category}</div>
                  <div className="text-base font-black text-primary">₹{Number(expReviewModal.claim.amount || 0).toLocaleString('en-IN')}</div>
                  <div className="text-foreground pt-1 border-t border-border/60">{expReviewModal.claim.description}</div>
                </div>
                <div>
                  <label className="font-medium block mb-1">
                    {expReviewModal.action === 'mark_paid' ? 'Payment Reference / UTR / Mode' : 'Approval / Review Remarks'}
                  </label>
                  <Textarea
                    rows={3}
                    value={expReviewModal.remarks}
                    onChange={(e) => setExpReviewModal(prev => ({ ...prev, remarks: e.target.value }))}
                    placeholder={expReviewModal.action === 'mark_paid' ? 'e.g. UTR / NEFT / Cash Ref...' : 'Enter review remarks (optional)...'}
                    className="text-xs"
                    required={expReviewModal.action === 'reject'}
                  />
                </div>
              </div>

              {/* Right: Inline Supporting Document */}
              <div className="rounded-xl border border-border bg-muted/20 p-2 flex flex-col justify-between min-h-[220px]">
                <div className="text-[11px] font-bold uppercase text-muted-foreground px-1 pb-1">Supporting Document</div>
                {expReviewModal.previewLoading ? (
                  <div className="flex-1 flex items-center justify-center text-muted-foreground">Loading document preview...</div>
                ) : expReviewModal.previewBlobUrl ? (
                  String(expReviewModal.previewMimeType || '').startsWith('image/') ? (
                    <img src={expReviewModal.previewBlobUrl} alt="Receipt" className="max-h-60 w-auto mx-auto object-contain rounded-lg" />
                  ) : (
                    <iframe src={expReviewModal.previewBlobUrl} title="Receipt Preview" className="w-full h-60 border-0 rounded-lg" />
                  )
                ) : (
                  <div className="flex-1 flex items-center justify-center text-muted-foreground">No supporting document attached</div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={closeExpenseReviewModal}>Cancel</Button>
              <Button
                type="submit"
                size="sm"
                disabled={expReviewModal.submitting}
                className={cn(
                  expReviewModal.action === 'reject'
                    ? 'bg-destructive hover:bg-destructive/90 text-destructive-foreground'
                    : expReviewModal.action === 'mark_paid'
                      ? 'bg-primary hover:bg-primary/90 text-primary-foreground'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                )}
              >
                {expReviewModal.submitting ? 'Processing...' : (
                  expReviewModal.action === 'mark_paid' ? 'Confirm Mark as Paid' :
                  expReviewModal.action === 'approve' ? 'Confirm Approve' : 'Confirm Reject'
                )}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {loanReviewModal && (
        <Dialog
          open={!!loanReviewModal}
          onClose={() => setLoanReviewModal(null)}
          title={loanReviewModal.action === 'approve' ? 'Approve Salary Advance / Loan' : 'Reject Salary Advance / Loan'}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleConfirmLoanReview} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-1">
              <div className="font-bold">{loanReviewModal.loan.employee_name} ({loanReviewModal.loan.employee_id})</div>
              <div className="text-primary font-black text-sm">₹{Number(loanReviewModal.loan.principal_amount || 0).toLocaleString('en-IN')} · {loanReviewModal.loan.total_installments} EMIs</div>
              <div className="text-muted-foreground">{loanReviewModal.loan.reason}</div>
            </div>
            <div>
              <label className="font-medium block mb-1">Review Remarks</label>
              <Textarea
                rows={2}
                value={loanReviewModal.remarks}
                onChange={(e) => setLoanReviewModal(prev => ({ ...prev, remarks: e.target.value }))}
                placeholder="Enter remarks..."
                required={loanReviewModal.action === 'reject'}
                className="text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setLoanReviewModal(null)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={loanReviewModal.submitting} className={loanReviewModal.action === 'reject' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}>
                {loanReviewModal.submitting ? 'Saving...' : (loanReviewModal.action === 'approve' ? 'Confirm Approve' : 'Confirm Reject')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {receiptPreview && (
        <Dialog
          open={!!receiptPreview}
          onClose={() => {
            if (receiptPreview?.blobUrl) URL.revokeObjectURL(receiptPreview.blobUrl);
            setReceiptPreview(null);
          }}
          title={receiptPreview.title}
          maxWidth="max-w-2xl"
        >
          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-muted/30 overflow-hidden min-h-[320px] max-h-[70vh] flex items-center justify-center">
              {String(receiptPreview.mimeType || '').startsWith('image/') ? (
                <img src={receiptPreview.blobUrl} alt={receiptPreview.fileName} className="max-h-[68vh] w-auto object-contain" />
              ) : (
                <iframe src={receiptPreview.blobUrl} title={receiptPreview.fileName} className="w-full h-[65vh] border-0" />
              )}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-xs text-muted-foreground truncate">{receiptPreview.fileName}</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadProtectedFile(receiptPreview.fileUrl, receiptPreview.fileName).catch(e => alert(e.message))}
                  className="text-xs gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (receiptPreview?.blobUrl) URL.revokeObjectURL(receiptPreview.blobUrl);
                    setReceiptPreview(null);
                  }}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

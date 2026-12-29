'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Card, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import {
  Receipt, CreditCard, Plus, Download, Eye, Trash2, AlertTriangle,
  Settings, Search, Layers, CheckSquare, Landmark, Edit2, RefreshCw
} from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { exportToCSV } from '../../../app/lib/exportUtils';
import { useConfirm } from '../../ui/ConfirmDialog';
import { ExpenseClaimModal, getISTDateString } from './ExpenseClaimModal';
import { ExpenseDetailDrawer } from './ExpenseDetailDrawer';
import { ExpenseCategoriesModal } from './ExpenseCategoriesModal';

const STATUS_BADGE_MAP = {
  draft: 'text-slate-500 border-slate-500/30',
  pending: 'text-amber-500 border-amber-500/30',
  sent_back: 'text-orange-500 border-orange-500/30',
  approved: 'text-emerald-500 border-emerald-500/30',
  reimbursed: 'text-blue-500 border-blue-500/30',
  rejected: 'text-rose-500 border-rose-500/30'
};

export function HrmsExpensesLoansSection({
  employees = [],
  projects = [],
  callRpc,
  isHR = false,
  canAccessPayroll = false,
  canApproveExpense,
  canMarkExpensePaid,
  showToast,
  selfEmployeeId = ''
}) {
  const allowApproveExp = canApproveExpense ?? isHR;
  const allowMarkPaidExp = canMarkExpensePaid ?? (isHR || canAccessPayroll);
  const confirmDialog = useConfirm();

  const [subTab, setSubTab] = useState('expenses'); // 'expenses' | 'reports' | 'loans'
  const [claims, setClaims] = useState([]);
  const [reports, setReports] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loans, setLoans] = useState([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals / Drawers
  const [claimModal, setClaimModal] = useState({ open: false, mode: 'create', claim: null });
  const [detailClaim, setDetailClaim] = useState(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [bulkModal, setBulkModal] = useState(null); // { action, payment_mode, utr_ref, remarks, busy }
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [submittingLoan, setSubmittingLoan] = useState(false);
  const [loanReviewModal, setLoanReviewModal] = useState(null);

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
      const [cRes, rRes, catRes, lRes] = await Promise.allSettled([
        callRpc('listExpenseClaims', f),
        callRpc('listExpenseReports', f),
        callRpc('listExpenseCategories', {}),
        callRpc('listLoansAdvances', f)
      ]);
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) setClaims(cRes.value);
      else if (cRes.status === 'rejected') showToast(cRes.reason?.message || 'Failed to load expense claims', 'error');

      if (rRes.status === 'fulfilled' && Array.isArray(rRes.value)) setReports(rRes.value);
      if (catRes.status === 'fulfilled' && Array.isArray(catRes.value)) setCategories(catRes.value);

      if (lRes.status === 'fulfilled' && Array.isArray(lRes.value)) setLoans(lRes.value);
      else if (lRes.status === 'rejected') showToast(lRes.reason?.message || 'Failed to load salary advances / loans', 'error');
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, [callRpc, selfEmployeeId, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter(c => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && String(c.category || '').toLowerCase() !== categoryFilter.toLowerCase()) return false;
      if (flaggedOnly && !(c.policy_flag || Number(c.is_duplicate_flag) === 1)) return false;
      if (q) {
        const hay = `${c.claim_no || ''} ${c.employee_name || ''} ${c.employee_id || ''} ${c.description || ''} ${c.bill_number || ''} ${c.vendor_name || ''} ${c.project || ''} ${c.report_title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [claims, statusFilter, categoryFilter, flaggedOnly, searchQuery]);

  const expStats = useMemo(() => ({
    pendingCount: claims.filter(c => c.status === 'pending').length,
    pendingAmt: claims.filter(c => c.status === 'pending').reduce((s, c) => s + Number(c.amount || 0), 0),
    approvedCount: claims.filter(c => c.status === 'approved').length,
    approvedAmt: claims.filter(c => c.status === 'approved').reduce((s, c) => s + Number(c.amount || 0), 0),
    flaggedCount: claims.filter(c => c.policy_flag || Number(c.is_duplicate_flag) === 1).length,
    reimbursedAmt: claims.filter(c => c.status === 'reimbursed').reduce((s, c) => s + Number(c.amount || 0), 0)
  }), [claims]);

  const loanStats = useMemo(() => ({
    pendingCount: loans.filter(l => l.status === 'pending').length,
    pendingAmt: loans.filter(l => l.status === 'pending').reduce((s, l) => s + Number(l.principal_amount || 0), 0),
    activeCount: loans.filter(l => l.status === 'active').length,
    outstandingAmt: loans.filter(l => l.status === 'active').reduce((s, l) => s + Number(l.remaining_amount ?? l.principal_amount ?? 0), 0)
  }), [loans]);

  const toggleSelect = (id) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredClaims.length) setSelectedIds([]);
    else setSelectedIds(filteredClaims.map(c => c.id));
  };

  const handleBulkSubmit = async (e) => {
    e.preventDefault();
    if (!bulkModal || selectedIds.length === 0) return;
    setBulkModal(prev => ({ ...prev, busy: true }));
    try {
      const res = await callRpc('bulkReviewExpenseClaims', {
        claim_ids: selectedIds,
        action: bulkModal.action,
        remarks: bulkModal.remarks,
        payment_mode: bulkModal.payment_mode,
        utr_ref: bulkModal.utr_ref
      });
      if (res?.failed > 0) {
        showToast(`Processed ${res.processed}, failed ${res.failed}: ${res.errors?.[0] || ''}`, 'error');
      } else {
        showToast(`Updated ${res?.processed || selectedIds.length} claims${res?.payout_batch_id ? ` (Batch ${res.payout_batch_id})` : ''}.`);
      }
      setBulkModal(null);
      loadData();
    } catch (err) {
      showToast(err?.message || 'Bulk action failed', 'error');
      setBulkModal(prev => prev ? { ...prev, busy: false } : null);
    }
  };

  const handleExportCSV = async () => {
    try {
      const rows = await callRpc('exportExpenseRegister', {
        employee_id: selfEmployeeId || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        flagged_only: flaggedOnly || undefined,
        search: searchQuery.trim() || undefined
      });
      const cols = [
        { label: 'Claim No', key: 'claim_no' },
        { label: 'Report No', key: 'report_no' },
        { label: 'Employee ID', key: 'employee_id' },
        { label: 'Employee Name', key: 'employee_name' },
        { label: 'Date', key: 'expense_date' },
        { label: 'Category', key: 'category' },
        { label: 'Tally Ledger', key: 'tally_ledger' },
        { label: 'Project', key: 'project' },
        { label: 'Vendor', key: 'vendor_name' },
        { label: 'Bill No', key: 'bill_number' },
        { label: 'Amount', key: 'amount' },
        { label: 'GST', key: 'gst_amount' },
        { label: 'Payout Channel', key: 'payout_channel' },
        { label: 'Status', key: 'status' },
        { label: 'Policy Flag', key: 'policy_flag' },
        { label: 'L1 Approver', key: 'l1_approved_by' },
        { label: 'Final Approver', key: 'l2_approved_by' },
        { label: 'Paid By', key: 'paid_by' },
        { label: 'Payment Mode', key: 'payment_mode' },
        { label: 'UTR Ref', key: 'utr_ref' },
        { label: 'Batch ID', key: 'payout_batch_id' }
      ];
      if (isHR || canAccessPayroll) {
        cols.push(
          { label: 'Bank Name', key: 'bank_name' },
          { label: 'Account No', key: 'bank_account_no' },
          { label: 'IFSC', key: 'bank_ifsc' }
        );
      }
      exportToCSV(`Expense_Register_${getISTDateString()}.csv`, cols, rows || []);
      showToast('Expense register exported.');
    } catch (err) {
      showToast(err?.message || 'Failed to export expense register', 'error');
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
      showToast(err?.message || 'Failed to submit loan request', 'error');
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
      showToast(err?.message || 'Failed to review loan request', 'error');
      setLoanReviewModal(prev => prev ? { ...prev, submitting: false } : null);
    }
  };

  const handleDeleteClaim = async (c) => {
    const ok = await confirmDialog({
      title: 'Delete expense claim',
      message: `Delete expense claim ${c.claim_no || `#${c.id}`} for ₹${Number(c.amount || 0).toLocaleString('en-IN')}? This action cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'destructive'
    });
    if (!ok) return;
    try {
      await callRpc('deleteExpenseClaim', { claim_id: c.id });
      showToast('Expense claim deleted.');
      loadData();
    } catch (err) {
      showToast(err?.message || 'Failed to delete expense claim', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Tabs & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
        <div className="flex items-center gap-5 overflow-x-auto">
          {[
            { id: 'expenses', label: 'Expense Claims', icon: Receipt, count: claims.length },
            { id: 'reports', label: 'Multi-Item Reports', icon: Layers, count: reports.length },
            { id: 'loans', label: 'Salary Advances & Loans', icon: CreditCard, count: loans.length }
          ].map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={cn(
                  'pb-2.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 -mb-px whitespace-nowrap cursor-pointer',
                  subTab === tab.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className={cn('w-3.5 h-3.5', subTab === tab.id && 'text-primary')} />
                <span>{tab.label}</span>
                <span className="px-1.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="pb-2 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadData} disabled={loading} className="h-8 px-2.5 text-xs" title="Refresh">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </Button>
          {subTab !== 'loans' && (
            <>
              <Button type="button" variant="outline" size="sm" onClick={handleExportCSV} className="h-8 text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> Export CSV
              </Button>
              {isHR && !selfEmployeeId && (
                <Button type="button" variant="outline" size="sm" onClick={() => setCategoriesOpen(true)} className="h-8 text-xs gap-1">
                  <Settings className="w-3.5 h-3.5" /> Policies
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => setClaimModal({ open: true, mode: 'report', claim: null })} className="h-8 text-xs gap-1">
                <Layers className="w-3.5 h-3.5" /> New Report
              </Button>
              <Button type="button" size="sm" onClick={() => setClaimModal({ open: true, mode: 'create', claim: null })} className="h-8 text-xs gap-1">
                <Plus className="w-3.5 h-3.5" /> New Claim
              </Button>
            </>
          )}
          {subTab === 'loans' && (
            <Button type="button" size="sm" onClick={() => setLoanModalOpen(true)} className="h-8 text-xs gap-1">
              <Plus className="w-3.5 h-3.5" /> Apply Advance / Loan
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      {subTab !== 'loans' ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Pending Approval</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-base font-bold tabular-nums">₹{expStats.pendingAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-amber-500 font-semibold">{expStats.pendingCount}</span>
            </div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Approved · Ready to Pay</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-base font-bold tabular-nums">₹{expStats.approvedAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-emerald-500 font-semibold">{expStats.approvedCount}</span>
            </div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Policy / Dup Flags</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-base font-bold tabular-nums text-amber-500">{expStats.flaggedCount}</span>
              <button type="button" onClick={() => { setSubTab('expenses'); setFlaggedOnly(v => !v); }} className="text-[10px] underline text-primary cursor-pointer">
                {flaggedOnly ? 'Show All' : 'Filter'}
              </button>
            </div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Total Reimbursed</div>
            <div className="mt-1 text-base font-bold tabular-nums">₹{expStats.reimbursedAmt.toLocaleString('en-IN')}</div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Pending Requests</div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-base font-bold tabular-nums">₹{loanStats.pendingAmt.toLocaleString('en-IN')}</span>
              <span className="text-[11px] text-amber-500 font-semibold">{loanStats.pendingCount}</span>
            </div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Active Advances / Loans</div>
            <div className="mt-1 text-base font-bold tabular-nums">{loanStats.activeCount}</div>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <div className="text-[11px] text-muted-foreground">Total Outstanding</div>
            <div className="mt-1 text-base font-bold tabular-nums">₹{loanStats.outstandingAmt.toLocaleString('en-IN')}</div>
          </div>
        </div>
      )}

      {/* Expenses Tab */}
      {subTab === 'expenses' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search claim #, employee, vendor, bill #, project..." className="pl-8 h-8 text-xs" />
            </div>
            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="h-8 text-xs w-36">
              <option value="all">All Status</option>
              <option value="draft">Draft</option>
              <option value="pending">Pending</option>
              <option value="sent_back">Sent Back</option>
              <option value="approved">Approved</option>
              <option value="reimbursed">Reimbursed</option>
              <option value="rejected">Rejected</option>
            </Select>
            <Select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="h-8 text-xs w-44">
              <option value="all">All Categories</option>
              {categories.map(c => <option key={c.code || c.name} value={c.name}>{c.name}</option>)}
            </Select>
          </div>

          {!selfEmployeeId && selectedIds.length > 0 && (allowApproveExp || allowMarkPaidExp) && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-primary/10 border border-primary/25 text-xs">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckSquare className="w-3.5 h-3.5 text-primary" /> {selectedIds.length} claim(s) selected
              </div>
              <div className="flex items-center gap-2">
                {allowApproveExp && (
                  <Button type="button" size="sm" onClick={() => setBulkModal({ action: 'approve', remarks: '', payment_mode: '', utr_ref: '', busy: false })} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                    Bulk Approve
                  </Button>
                )}
                {allowMarkPaidExp && (
                  <Button type="button" size="sm" onClick={() => setBulkModal({ action: 'mark_paid', remarks: '', payment_mode: 'Bank Transfer (NEFT/IMPS)', utr_ref: '', busy: false })} className="h-7 text-[11px] gap-1">
                    <Landmark className="w-3 h-3" /> Bulk Mark Paid
                  </Button>
                )}
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedIds([])} className="h-7 text-[11px]">Clear</Button>
              </div>
            </div>
          )}

          <Card className="bg-card border-border">
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {!selfEmployeeId && (allowApproveExp || allowMarkPaidExp) && (
                      <TableHead className="w-8"><input type="checkbox" checked={filteredClaims.length > 0 && selectedIds.length === filteredClaims.length} onChange={toggleSelectAll} /></TableHead>
                    )}
                    <TableHead className="text-xs">Claim / Report</TableHead>
                    {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                    <TableHead className="text-xs">Date &amp; Category</TableHead>
                    <TableHead className="text-xs">Details / Site</TableHead>
                    <TableHead className="text-xs text-right">Amount</TableHead>
                    <TableHead className="text-xs">Status &amp; Channel</TableHead>
                    <TableHead className="text-xs text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredClaims.length === 0 ? (
                    <TableRow><TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">No expense claims match your filters.</TableCell></TableRow>
                  ) : filteredClaims.map(c => (
                    <TableRow key={c.id} className="cursor-pointer hover:bg-muted/30" onClick={() => setDetailClaim(c)}>
                      {!selfEmployeeId && (allowApproveExp || allowMarkPaidExp) && (
                        <TableCell onClick={e => e.stopPropagation()}>
                          <input type="checkbox" checked={selectedIds.includes(c.id)} onChange={() => toggleSelect(c.id)} />
                        </TableCell>
                      )}
                      <TableCell className="whitespace-nowrap">
                        <div className="font-mono text-[11px] font-bold">{c.claim_no || `#${c.id}`}</div>
                        {c.report_no && <div className="text-[10px] text-primary font-mono">{c.report_no}</div>}
                      </TableCell>
                      {!selfEmployeeId && (
                        <TableCell>
                          <div className="text-xs font-semibold">{c.employee_name}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">{c.employee_id}</div>
                        </TableCell>
                      )}
                      <TableCell className="whitespace-nowrap">
                        <div className="text-xs font-mono">{c.expense_date}</div>
                        <div className="text-[11px] text-muted-foreground">{c.category}</div>
                      </TableCell>
                      <TableCell className="text-xs max-w-[240px]">
                        <div className="truncate font-medium">{c.description}</div>
                        <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                          <span>{c.project || 'General Project'}</span>
                          {c.bill_number && <span className="font-mono">· Bill {c.bill_number}</span>}
                          {(c.policy_flag || Number(c.is_duplicate_flag) === 1) && (
                            <span className="text-amber-500 font-semibold inline-flex items-center gap-0.5" title={c.policy_flag || 'Flagged'}>
                              <AlertTriangle className="w-3 h-3" /> Flag
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-right font-bold tabular-nums whitespace-nowrap">
                        ₹{Number(c.amount || 0).toLocaleString('en-IN')}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant="outline" className={cn('text-[10px] uppercase font-bold', STATUS_BADGE_MAP[c.status] || 'text-amber-500 border-amber-500/30')}>
                          {String(c.status || '').replace(/_/g, ' ')}
                        </Badge>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {c.payout_channel === 'payroll' ? 'Payroll' : 'Direct Bank'}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap space-x-1" onClick={e => e.stopPropagation()}>
                        <Button type="button" variant="outline" size="sm" onClick={() => setDetailClaim(c)} className="h-7 px-2 text-[11px] gap-1">
                          <Eye className="w-3 h-3" /> View
                        </Button>
                        {((selfEmployeeId && ['draft', 'sent_back', 'pending'].includes(c.status)) || (isHR && !selfEmployeeId && c.status !== 'reimbursed')) && (
                          <Button type="button" variant="ghost" size="sm" onClick={() => setClaimModal({ open: true, mode: 'edit', claim: c })} className="h-7 px-1.5" title="Edit">
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {c.status !== 'reimbursed' && ((isHR && !selfEmployeeId) || ['draft', 'pending', 'sent_back'].includes(c.status)) && (
                          <Button type="button" variant="ghost" size="sm" onClick={() => handleDeleteClaim(c)} className="h-7 px-1.5 text-rose-500" title="Delete">
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      {/* Multi-Item Reports Tab */}
      {subTab === 'reports' && (
        <Card className="bg-card border-border">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Report #</TableHead>
                  {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                  <TableHead className="text-xs">Title &amp; Project</TableHead>
                  <TableHead className="text-xs">Period</TableHead>
                  <TableHead className="text-xs text-center">Items</TableHead>
                  <TableHead className="text-xs text-right">Total</TableHead>
                  <TableHead className="text-xs text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">No multi-item expense reports yet. Click &ldquo;New Report&rdquo; to bundle a trip or monthly bills.</TableCell></TableRow>
                ) : reports.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs font-bold">{r.report_no}</TableCell>
                    {!selfEmployeeId && <TableCell className="text-xs">{r.employee_name}</TableCell>}
                    <TableCell className="text-xs"><div className="font-semibold">{r.title}</div><div className="text-[10px] text-muted-foreground">{r.project}</div></TableCell>
                    <TableCell className="text-[11px] font-mono text-muted-foreground">{r.period_from || '—'} → {r.period_to || '—'}</TableCell>
                    <TableCell className="text-xs text-center">{r.item_count || 0}</TableCell>
                    <TableCell className="text-xs text-right font-bold tabular-nums">₹{Number(r.computed_total || r.total_amount || 0).toLocaleString('en-IN')}</TableCell>
                    <TableCell className="text-right">
                      <Button type="button" variant="outline" size="sm" onClick={() => { setSearchQuery(r.title); setSubTab('expenses'); }} className="h-7 text-[11px]">
                        View Items
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Loans Tab */}
      {subTab === 'loans' && (
        <Card className="bg-card border-border">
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
                ) : loans.map(l => (
                  <TableRow key={l.id}>
                    {!selfEmployeeId && <TableCell><div className="text-xs font-bold">{l.employee_name}</div><div className="text-[10px] text-muted-foreground font-mono">{l.employee_id}</div></TableCell>}
                    <TableCell><div className="text-xs font-semibold capitalize">{String(l.loan_type).replace(/_/g, ' ')}</div><div className="text-[11px] text-muted-foreground">{l.reason || `Starts ${l.start_month}/${l.start_year}`}</div></TableCell>
                    <TableCell className="text-xs text-right font-mono">₹{Number(l.principal_amount || 0).toLocaleString('en-IN')}</TableCell>
                    <TableCell className="text-xs text-right font-mono">₹{Number(l.emi_amount || 0).toLocaleString('en-IN')} ({l.paid_installments}/{l.total_installments})</TableCell>
                    <TableCell className="text-xs text-right font-bold text-amber-500">₹{Number(l.remaining_amount || 0).toLocaleString('en-IN')}</TableCell>
                    <TableCell><Badge variant="outline" className={cn('text-[10px] uppercase font-bold', l.status === 'active' ? 'text-emerald-500 border-emerald-500/30' : l.status === 'completed' ? 'text-blue-500 border-blue-500/30' : l.status === 'rejected' ? 'text-rose-500 border-rose-500/30' : 'text-amber-500 border-amber-500/30')}>{l.status}</Badge></TableCell>
                    {!selfEmployeeId && (
                      <TableCell className="text-right space-x-1">
                        {(isHR || canAccessPayroll) && l.status === 'pending' && (
                          <>
                            <Button size="sm" onClick={() => setLoanReviewModal({ loan: l, action: 'approve', remarks: '', submitting: false })} className="h-7 px-2 text-[11px] bg-emerald-600 text-white">Approve</Button>
                            <Button variant="outline" size="sm" onClick={() => setLoanReviewModal({ loan: l, action: 'reject', remarks: '', submitting: false })} className="h-7 px-2 text-[11px] text-rose-500 border-rose-500/30">Reject</Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Modals & Drawers */}
      <ExpenseClaimModal
        open={claimModal.open}
        mode={claimModal.mode}
        initialClaim={claimModal.claim}
        categories={categories}
        employees={employees}
        projects={projects}
        selfEmployeeId={selfEmployeeId}
        callRpc={callRpc}
        showToast={showToast}
        onClose={() => setClaimModal({ open: false, mode: 'create', claim: null })}
        onSaved={loadData}
      />

      <ExpenseDetailDrawer
        claim={detailClaim}
        onClose={() => setDetailClaim(null)}
        callRpc={callRpc}
        showToast={showToast}
        selfEmployeeId={selfEmployeeId}
        isHR={isHR}
        canApproveExpense={allowApproveExp}
        canMarkExpensePaid={allowMarkPaidExp}
        onEdit={(c) => setClaimModal({ open: true, mode: 'edit', claim: c })}
        onUpdated={loadData}
      />

      {categoriesOpen && (
        <ExpenseCategoriesModal
          open={categoriesOpen}
          onClose={() => setCategoriesOpen(false)}
          callRpc={callRpc}
          showToast={showToast}
          onSaved={loadData}
        />
      )}

      {bulkModal && (
        <Dialog open={Boolean(bulkModal)} onClose={() => setBulkModal(null)} title={bulkModal.action === 'mark_paid' ? `Bulk Mark Paid (${selectedIds.length})` : `Bulk Approve (${selectedIds.length})`} maxWidth="max-w-md">
          <form onSubmit={handleBulkSubmit} className="space-y-3 text-xs">
            {bulkModal.action === 'mark_paid' && (
              <>
                <div>
                  <label className="font-medium">Payment Mode</label>
                  <Select value={bulkModal.payment_mode} onChange={e => setBulkModal(p => ({ ...p, payment_mode: e.target.value }))} className="mt-1 h-8 text-xs">
                    <option value="Bank Transfer (NEFT/IMPS)">Bank Transfer (NEFT/IMPS)</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Cash">Cash</option>
                  </Select>
                </div>
                <div>
                  <label className="font-medium">Shared UTR / Batch Ref</label>
                  <Input value={bulkModal.utr_ref} onChange={e => setBulkModal(p => ({ ...p, utr_ref: e.target.value }))} placeholder="e.g. BATCH-2026-12-29" className="mt-1 h-8 text-xs" />
                </div>
              </>
            )}
            <div>
              <label className="font-medium">Remarks (optional)</label>
              <Textarea rows={2} value={bulkModal.remarks} onChange={e => setBulkModal(p => ({ ...p, remarks: e.target.value }))} className="mt-1 text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setBulkModal(null)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={bulkModal.busy}>{bulkModal.busy ? 'Processing...' : 'Confirm'}</Button>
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

      {loanReviewModal && (
        <Dialog open={Boolean(loanReviewModal)} onClose={() => setLoanReviewModal(null)} title={loanReviewModal.action === 'approve' ? 'Approve Salary Advance / Loan' : 'Reject Salary Advance / Loan'} maxWidth="max-w-md">
          <form onSubmit={handleConfirmLoanReview} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-1">
              <div className="font-bold">{loanReviewModal.loan.employee_name} ({loanReviewModal.loan.employee_id})</div>
              <div className="text-primary font-black text-sm">₹{Number(loanReviewModal.loan.principal_amount || 0).toLocaleString('en-IN')} · {loanReviewModal.loan.total_installments} EMIs</div>
              <div className="text-muted-foreground">{loanReviewModal.loan.reason}</div>
            </div>
            <div>
              <label className="font-medium block mb-1">Review Remarks</label>
              <Textarea rows={2} value={loanReviewModal.remarks} onChange={e => setLoanReviewModal(prev => ({ ...prev, remarks: e.target.value }))} required={loanReviewModal.action === 'reject'} className="text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setLoanReviewModal(null)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={loanReviewModal.submitting} className={loanReviewModal.action === 'reject' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}>
                {loanReviewModal.submitting ? 'Saving...' : 'Confirm'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

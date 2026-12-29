'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import {
  Calendar, CheckCircle2, XCircle, Plus, RefreshCw, IndianRupee,
  Download, History, Send, FileText, Edit3, Trash2
} from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { useConfirm } from '../../ui/ConfirmDialog';
import { exportToCSV } from '../../../app/lib/exportUtils';
import { generatePayslipPdf } from '../../../app/lib/payslipPdfGenerator';

export function HrmsCompOffSection({ employees = [], callRpc, isHR, showToast }) {
  const [requests, setRequests] = useState([]);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [empSummary, setEmpSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    worked_date: new Date().toISOString().split('T')[0],
    work_type: 'holiday',
    hours_worked: 8.5,
    credit_days: 1,
    reason: ''
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const reqs = await callRpc('listCompOffRequests', {});
      if (Array.isArray(reqs)) setRequests(reqs);
      if (selectedEmpId) {
        const sum = await callRpc('getCompOffSummary', { employee_id: selectedEmpId });
        setEmpSummary(sum);
      } else {
        setEmpSummary(null);
      }
    } catch (err) {
      console.error('Failed to load Comp-Off data:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, selectedEmpId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApply = async (e) => {
    e.preventDefault();
    try {
      await callRpc('applyCompOffCredit', form);
      showToast('Comp-Off credit request submitted.');
      setApplyOpen(false);
      await loadData();
    } catch (err) {
      showToast(err.message || 'Comp-Off application failed', 'error');
    }
  };

  const handleReview = async (id, action) => {
    const remarks = window.prompt(`Optional remarks to ${action} Comp-Off request:`);
    if (remarks === null) return;
    try {
      await callRpc('reviewCompOffRequest', { request_id: id, action, remarks });
      showToast(`Comp-Off request ${action === 'approve' ? 'approved' : 'rejected'}.`);
      await loadData();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:approvals-updated'));
    } catch (err) {
      showToast(err.message || 'Review failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">Compensatory Off (Comp-Off) Management</h3>
          <p className="text-xs text-muted-foreground">
            Track extra working days / holidays worked, approve Comp-Off credits, and enforce expiry rules
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={selectedEmpId} onChange={e => setSelectedEmpId(e.target.value)} className="h-8 text-xs w-52">
            <option value="">All Employees Ledger</option>
            {employees.map(e => (
              <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>
            ))}
          </Select>
          <Button size="sm" onClick={() => setApplyOpen(true)} className="text-xs gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Request Comp-Off Credit
          </Button>
        </div>
      </div>

      {empSummary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card className="bg-card border-border"><CardContent className="p-4">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Available Balance</span>
            <div className="text-2xl font-bold text-emerald-500 mt-1">{empSummary.balance.available}</div>
            <span className="text-[10px] text-muted-foreground">Validity: {empSummary.rules.validity_days} days</span>
          </CardContent></Card>
          <Card className="bg-card border-border"><CardContent className="p-4">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Total Earned</span>
            <div className="text-2xl font-bold text-foreground mt-1">{empSummary.balance.earned}</div>
          </CardContent></Card>
          <Card className="bg-card border-border"><CardContent className="p-4">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Utilised</span>
            <div className="text-2xl font-bold text-blue-500 mt-1">{empSummary.balance.utilised}</div>
          </CardContent></Card>
          <Card className="bg-card border-border"><CardContent className="p-4">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Pending Approval</span>
            <div className="text-2xl font-bold text-amber-500 mt-1">{empSummary.balance.pending}</div>
          </CardContent></Card>
          <Card className="bg-card border-border"><CardContent className="p-4">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Expired</span>
            <div className="text-2xl font-bold text-rose-500 mt-1">{empSummary.balance.expired}</div>
          </CardContent></Card>
        </div>
      )}

      <Card className="bg-card border-border shadow-xs">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Employee</TableHead>
                <TableHead className="text-xs">Worked Date</TableHead>
                <TableHead className="text-xs">Type / Hours</TableHead>
                <TableHead className="text-xs">Credit / Used</TableHead>
                <TableHead className="text-xs">Expires On</TableHead>
                <TableHead className="text-xs">Reason</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.filter(r => !selectedEmpId || r.employee_id === selectedEmpId).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">
                    {loading ? 'Loading Comp-Off ledger...' : 'No Comp-Off requests found.'}
                  </TableCell>
                </TableRow>
              ) : (
                requests.filter(r => !selectedEmpId || r.employee_id === selectedEmpId).map(r => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="text-xs font-bold text-foreground">{r.employee_name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{r.employee_id}</div>
                    </TableCell>
                    <TableCell className="text-xs font-mono">{r.worked_date}</TableCell>
                    <TableCell className="text-xs capitalize">{r.work_type?.replace('_', ' ')} · {r.hours_worked}h</TableCell>
                    <TableCell className="text-xs font-semibold">
                      {r.credit_days}d <span className="text-muted-foreground font-normal">({r.used_days || 0}d used)</span>
                    </TableCell>
                    <TableCell className="text-xs font-mono">{r.expires_at || '—'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{r.reason}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(
                        'text-[10px] font-bold capitalize',
                        r.status === 'approved' ? 'text-emerald-500 border-emerald-500/30' :
                        r.status === 'pending' ? 'text-amber-500 border-amber-500/30' :
                        'text-rose-500 border-rose-500/30'
                      )}>
                        {r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {r.status === 'pending' && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => handleReview(r.id, 'approve')} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                            Approve
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => handleReview(r.id, 'reject')} className="h-7 text-[11px] text-rose-500 border-rose-500/30">
                            Reject
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {applyOpen && (
        <Dialog open={applyOpen} onClose={() => setApplyOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Request Compensatory Off Credit</h2>
            <form onSubmit={handleApply} className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-foreground">Employee *</label>
                <Select required value={form.employee_id} onChange={e => setForm({ ...form, employee_id: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="">Select Employee...</option>
                  {employees.map(e => (
                    <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>
                  ))}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Worked Date *</label>
                  <Input type="date" required value={form.worked_date} onChange={e => setForm({ ...form, worked_date: e.target.value })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="font-medium text-foreground">Work Type</label>
                  <Select value={form.work_type} onChange={e => setForm({ ...form, work_type: e.target.value })} className="mt-1 h-8 text-xs">
                    <option value="holiday">Company Holiday Worked</option>
                    <option value="weekly_off">Weekly Off Worked</option>
                    <option value="extra_hours">Extra Working Day / Overtime</option>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium text-foreground">Hours Worked</label>
                  <Input type="number" step="0.5" value={form.hours_worked} onChange={e => setForm({ ...form, hours_worked: e.target.value })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="font-medium text-foreground">Credit Requested</label>
                  <Select value={form.credit_days} onChange={e => setForm({ ...form, credit_days: Number(e.target.value) })} className="mt-1 h-8 text-xs">
                    <option value={1}>Full Day (1.0)</option>
                    <option value={0.5}>Half Day (0.5)</option>
                  </Select>
                </div>
              </div>
              <div>
                <label className="font-medium text-foreground">Reason / Site Work Details *</label>
                <Textarea required value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="Describe work done on holiday / weekly off..." className="mt-1 text-xs" />
              </div>
              <div className="pt-2 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setApplyOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Submit Request</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function HrmsSalaryPayslipsSection({ callRpc, isHR, showToast, companyDetails }) {
  const confirmDialog = useConfirm();
  const [subTab, setSubTab] = useState('structures'); // 'structures' | 'payslips'
  const [structures, setStructures] = useState([]);
  const [payslips, setPayslips] = useState([]);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [cutoffType, setCutoffType] = useState('calendar');
  const [loading, setLoading] = useState(false);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyTitle, setHistoryTitle] = useState('');
  const [salaryForm, setSalaryForm] = useState({
    employee_id: '',
    employee_name: '',
    effective_from: new Date().toISOString().split('T')[0],
    basic_salary: 0,
    hra: 0,
    conveyance: 0,
    special_allowance: 0,
    medical_allowance: 0,
    other_allowances: 0,
    pf_employee: 0,
    esic_employee: 0,
    professional_tax: 0,
    tds_deduction: 0,
    other_deductions: 0,
    pf_employer: 0,
    esic_employer: 0,
    gratuity_monthly: 0,
    custom_deduction_label: '',
    ctc_monthly: 0,
    ctc_annual: 0,
    revision_reason: ''
  });

  const [ctcBuilder, setCtcBuilder] = useState({
    template: 'lwa_sheet', // 'lwa_sheet' | 'standard_ctc'
    mode: 'monthly', // 'monthly' | 'annual'
    ctcValue: 35000,
    basicPct: 50,
    hraPctOfCtc: 18,
    medicalPctOfCtc: 3,
    conveyancePctOfCtc: 4,
    hraPctOfBasic: 50,
    conveyance: 1600,
    medical: 1250,
    pfMode: 'custom_3000', // 'custom_3000' | 'cap_1800' | 'pct_12' | 'none'
    customPfAmount: 3000,
    insuranceAmount: 400,
    vpfAmount: 0,
    includeGratuity: true,
    includeEsic: false
  });

  const [draftEditSlip, setDraftEditSlip] = useState(null);
  const [draftBonus, setDraftBonus] = useState(0);
  const [draftOtherDed, setDraftOtherDed] = useState(0);
  const [draftRemarks, setDraftRemarks] = useState('');
  const [payrollLocked, setPayrollLocked] = useState(false);
  const [payrollLockInfo, setPayrollLockInfo] = useState(null);
  const [lockingPayroll, setLockingPayroll] = useState(false);
  const [adjustments, setAdjustments] = useState([]);
  const [adjModalOpen, setAdjModalOpen] = useState(false);
  const [adjForm, setAdjForm] = useState({
    employee_id: '',
    adjustment_type: 'addition',
    category: 'Performance Bonus',
    amount: '',
    remarks: ''
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sList, pList, payrollStatus, adjList] = await Promise.all([
        callRpc('listSalaryStructures', {}),
        callRpc('listPayslips', { month, year }),
        callRpc('getMonthlyPayrollAttendance', { month, year, cutoff_type: cutoffType }).catch(() => null),
        callRpc('listPayrollAdjustments', { month, year }).catch(() => [])
      ]);
      if (Array.isArray(sList)) setStructures(sList);
      if (Array.isArray(pList)) setPayslips(pList);
      setPayrollLocked(Boolean(payrollStatus?.isLocked));
      setPayrollLockInfo(payrollStatus?.lockInfo || null);
      if (Array.isArray(adjList)) setAdjustments(adjList);
    } catch (err) {
      console.error('Failed to load salary/payslips:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, month, year, cutoffType]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleOpenSalaryModal = (row) => {
    setSalaryForm({
      employee_id: row.employee_id,
      employee_name: row.employee_name,
      effective_from: new Date().toISOString().split('T')[0],
      basic_salary: row.basic_salary || 0,
      hra: row.hra || 0,
      conveyance: row.conveyance || 0,
      special_allowance: row.special_allowance || 0,
      medical_allowance: row.medical_allowance || 0,
      other_allowances: row.other_allowances || 0,
      pf_employee: row.pf_employee || 0,
      esic_employee: row.esic_employee || 0,
      professional_tax: row.professional_tax || 0,
      tds_deduction: row.tds_deduction || 0,
      other_deductions: row.other_deductions || 0,
      pf_employer: row.pf_employer || 0,
      esic_employer: row.esic_employer || 0,
      gratuity_monthly: row.gratuity_monthly || 0,
      custom_deduction_label: row.custom_deduction_label || '',
      ctc_monthly: row.ctc_monthly || row.gross_salary || 0,
      ctc_annual: row.ctc_annual || ((row.ctc_monthly || row.gross_salary || 0) * 12),
      revision_reason: row.structure_id ? 'Annual Revision / Update' : 'Initial Salary Structure'
    });
    const monthlyCtc = Number(row.ctc_monthly || row.gross_salary || 0);
    setCtcBuilder(prev => ({
      ...prev,
      ctcValue: prev.mode === 'annual' ? Math.round(monthlyCtc * 12) : Math.round(monthlyCtc)
    }));
    setEditModalOpen(true);
  };

  const handleAutoCalculateFromCtc = () => {
    const rawCtc = Math.max(0, Number(ctcBuilder.ctcValue || 0));
    if (rawCtc <= 0) return;
    const monthlyCtc = ctcBuilder.mode === 'annual' ? Math.round(rawCtc / 12) : Math.round(rawCtc);

    if (ctcBuilder.template === 'lwa_sheet') {
      const basic = Math.round(monthlyCtc * (Number(ctcBuilder.basicPct || 50) / 100));
      const hra = Math.round(monthlyCtc * (Number(ctcBuilder.hraPctOfCtc || 18) / 100));
      const medical = Math.round(monthlyCtc * (Number(ctcBuilder.medicalPctOfCtc || 3) / 100));
      const conveyance = Math.round(monthlyCtc * (Number(ctcBuilder.conveyancePctOfCtc || 4) / 100));
      const otherAllow = Number(salaryForm.other_allowances || 0);
      const special = Math.max(0, monthlyCtc - (basic + hra + medical + conveyance + otherAllow));

      let pfEmp = 0;
      if (ctcBuilder.pfMode === 'cap_1800') pfEmp = Math.min(1800, Math.round(basic * 0.12));
      else if (ctcBuilder.pfMode === 'custom_3000') pfEmp = Math.max(0, Math.round(Number(ctcBuilder.customPfAmount ?? 3000)));
      else if (ctcBuilder.pfMode === 'pct_12') pfEmp = Math.round(basic * 0.12);
      const pfEr = pfEmp;

      const gratuity = ctcBuilder.includeGratuity ? Math.round(basic * 0.0481) : 0;
      const insurance = Math.max(0, Math.round(Number(ctcBuilder.insuranceAmount ?? 400)));
      const vpf = Math.max(0, Math.round(Number(ctcBuilder.vpfAmount ?? 0)));
      const otherDed = insurance + vpf + pfEr + gratuity;

      const dedParts = [];
      if (insurance > 0) dedParts.push(`Insurance ₹${insurance}`);
      if (vpf > 0) dedParts.push(`VPF ₹${vpf}`);
      if (pfEr > 0) dedParts.push(`EPF Er ₹${pfEr}`);
      if (gratuity > 0) dedParts.push(`Gratuity ₹${gratuity}`);

      setSalaryForm(prev => ({
        ...prev,
        basic_salary: basic,
        hra,
        conveyance,
        medical_allowance: medical,
        special_allowance: special,
        pf_employee: pfEmp,
        pf_employer: pfEr,
        esic_employee: 0,
        esic_employer: 0,
        gratuity_monthly: gratuity,
        other_deductions: otherDed,
        custom_deduction_label: dedParts.join(' + ') || prev.custom_deduction_label,
        ctc_monthly: monthlyCtc,
        ctc_annual: ctcBuilder.mode === 'annual' ? rawCtc : monthlyCtc * 12
      }));
      showToast(`LWA Breakup calculated for ₹${monthlyCtc.toLocaleString('en-IN')}/mo CTC.`);
      return;
    }

    const basic = Math.round(monthlyCtc * (Number(ctcBuilder.basicPct || 40) / 100));
    const hra = Math.round(basic * (Number(ctcBuilder.hraPctOfBasic || 50) / 100));
    const conveyance = Math.max(0, Number(ctcBuilder.conveyance || 0));
    const medical = Math.max(0, Number(ctcBuilder.medical || 0));

    let pfEmp = 0;
    if (ctcBuilder.pfMode === 'cap_1800') pfEmp = Math.min(1800, Math.round(basic * 0.12));
    else if (ctcBuilder.pfMode === 'custom_3000') pfEmp = Math.max(0, Math.round(Number(ctcBuilder.customPfAmount || 3000)));
    else if (ctcBuilder.pfMode === 'pct_12') pfEmp = Math.round(basic * 0.12);
    const pfEr = pfEmp;

    const gratuity = ctcBuilder.includeGratuity ? Math.round(basic * 0.0481) : 0;

    // Estimate gross after deducting employer PF & gratuity from monthly CTC
    let targetGross = Math.max(0, monthlyCtc - pfEr - gratuity);
    let esicEr = 0;
    let esicEmp = 0;
    if (ctcBuilder.includeEsic && targetGross > 0 && targetGross <= 21000) {
      targetGross = Math.round((monthlyCtc - pfEr - gratuity) / 1.0325);
      esicEr = Math.round(targetGross * 0.0325);
      esicEmp = Math.round(targetGross * 0.0075);
    }

    const otherAllow = Number(salaryForm.other_allowances || 0);
    const fixedEarnings = basic + hra + conveyance + medical + otherAllow;
    const special = Math.max(0, targetGross - fixedEarnings);

    setSalaryForm(prev => ({
      ...prev,
      basic_salary: basic,
      hra,
      conveyance,
      medical_allowance: medical,
      special_allowance: special,
      pf_employee: pfEmp,
      pf_employer: pfEr,
      esic_employee: esicEmp,
      esic_employer: esicEr,
      gratuity_monthly: gratuity,
      ctc_monthly: monthlyCtc,
      ctc_annual: ctcBuilder.mode === 'annual' ? rawCtc : monthlyCtc * 12
    }));
    showToast(`Breakup calculated from ₹${monthlyCtc.toLocaleString('en-IN')}/mo CTC.`);
  };

  const handleSaveSalary = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveSalaryStructure', salaryForm);
      showToast(`Salary structure saved for ${salaryForm.employee_name}.`);
      setEditModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Failed to save salary structure', 'error');
    }
  };

  const handleViewHistory = async (row) => {
    try {
      const hist = await callRpc('listSalaryStructures', { employee_id: row.employee_id });
      setHistoryTitle(`${row.employee_name} (${row.employee_id})`);
      setHistoryRows(Array.isArray(hist) ? hist : []);
      setHistoryModalOpen(true);
    } catch (err) {
      showToast(err.message || 'Failed to load salary history', 'error');
    }
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    try {
      await callRpc('savePayrollAdjustment', { ...adjForm, month, year, amount: Number(adjForm.amount || 0) });
      showToast(`${adjForm.adjustment_type === 'addition' ? 'Addition' : 'Recovery'} recorded for ${month}/${year}.`);
      setAdjModalOpen(false);
      setAdjForm({ employee_id: '', adjustment_type: 'addition', category: 'Performance Bonus', amount: '', remarks: '' });
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Failed to save adjustment', 'error');
    }
  };

  const handleDeleteAdjustment = async (id) => {
    const ok = await confirmDialog({
      title: 'Remove adjustment',
      message: 'Remove this monthly payroll adjustment?',
      confirmLabel: 'Remove',
      variant: 'destructive'
    });
    if (!ok) return;
    try {
      await callRpc('deletePayrollAdjustment', { id });
      showToast('Adjustment removed.');
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Failed to delete adjustment', 'error');
    }
  };

  const handleLockPayrollHere = async () => {
    const ok = await confirmDialog({
      title: 'Lock payroll attendance',
      message: `Finalize and lock payroll attendance for ${new Date(year, month - 1).toLocaleString('en-US', { month: 'long' })} ${year}? Once locked, you can generate payslips.`,
      confirmLabel: 'Lock payroll'
    });
    if (!ok) return;
    setLockingPayroll(true);
    try {
      await callRpc('lockMonthlyAttendance', { month, year, cutoff_type: cutoffType, action: 'lock', notes: 'Locked before payslip generation' });
      showToast(`Payroll for ${month}/${year} locked.`);
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Failed to lock payroll', 'error');
    } finally {
      setLockingPayroll(false);
    }
  };

  const handleGeneratePayslips = async () => {
    if (!payrollLocked) {
      showToast(`Payroll for ${month}/${year} is not locked yet. Please lock the monthly payroll first.`, 'error');
      return;
    }
    try {
      const res = await callRpc('generateMonthlyPayslips', {
        month,
        year,
        cutoff_type: cutoffType,
        apply_auto_tds: true,
        include_expenses: true,
        include_loans: true
      });
      showToast(`Generated ${res.generated?.length || 0} draft payslips (${res.skipped?.length || 0} skipped).`);
      setSubTab('payslips');
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Payslip generation failed', 'error');
    }
  };

  const handlePublishAll = async () => {
    const ok = await confirmDialog({
      title: 'Publish draft payslips',
      message: `Publish all draft payslips for ${month}/${year}? Employees will be able to download them.`,
      confirmLabel: 'Publish all'
    });
    if (!ok) return;
    try {
      const res = await callRpc('updatePayslip', { action: 'publish_all', month, year });
      showToast(`Published ${res.published || 0} payslip(s).`);
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Publish failed', 'error');
    }
  };

  const handleExportBankPayout = () => {
    if (!payslips.length) return;
    const cols = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Beneficiary Name', key: 'employee_name' },
      { label: 'Bank Name', key: 'bank_name' },
      { label: 'Account Number', key: 'bank_account_no' },
      { label: 'IFSC Code', key: 'bank_ifsc' },
      { label: 'Payable Days', key: 'payable_days' },
      { label: 'Net Transfer (INR)', key: 'net_salary' },
      { label: 'Status', key: 'status' }
    ];
    exportToCSV(`Bank_NEFT_Payout_${month}_${year}.csv`, cols, payslips);
    showToast('Bank NEFT Payout CSV exported.');
  };

  const handleExportStatutorySheet = () => {
    if (!payslips.length) return;
    const cols = [
      { label: 'Employee ID', key: 'employee_id' },
      { label: 'Employee Name', key: 'employee_name' },
      { label: 'UAN', key: 'uan_no' },
      { label: 'PAN', key: 'pan_no' },
      { label: 'Basic Earned', key: 'basic_earned' },
      { label: 'Gross Earnings', key: 'gross_earnings' },
      { label: 'PF Employee', key: 'pf_deduction' },
      { label: 'ESIC Employee', key: 'esic_deduction' },
      { label: 'Professional Tax', key: 'pt_deduction' },
      { label: 'TDS', key: 'tds_deduction' },
      { label: 'Total Deductions', key: 'total_deductions' },
      { label: 'Net Paid', key: 'net_salary' }
    ];
    exportToCSV(`Statutory_Payroll_Register_${month}_${year}.csv`, cols, payslips);
    showToast('Statutory Payroll Register CSV exported.');
  };

  const calcGross = Number(salaryForm.basic_salary || 0) + Number(salaryForm.hra || 0) + Number(salaryForm.conveyance || 0)
    + Number(salaryForm.special_allowance || 0) + Number(salaryForm.medical_allowance || 0) + Number(salaryForm.other_allowances || 0);
  const calcDed = Number(salaryForm.pf_employee || 0) + Number(salaryForm.esic_employee || 0) + Number(salaryForm.professional_tax || 0)
    + Number(salaryForm.tds_deduction || 0) + Number(salaryForm.other_deductions || 0);
  const calcNet = Math.max(0, calcGross - calcDed);
  const calcEmployerCost = Number(salaryForm.pf_employer || 0) + Number(salaryForm.esic_employer || 0) + Number(salaryForm.gratuity_monthly || 0);
  const calcCtcMonthly = Math.round(calcGross + calcEmployerCost);
  const calcCtcAnnual = Math.round(calcCtcMonthly * 12);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant={subTab === 'structures' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setSubTab('structures')}
            className="text-xs"
          >
            Salary Structures & Revisions
          </Button>
          <Button
            variant={subTab === 'payslips' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setSubTab('payslips')}
            className="text-xs"
          >
            Monthly Payslips ({payslips.length})
          </Button>
          <Button
            variant={subTab === 'adjustments' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setSubTab('adjustments')}
            className="text-xs"
          >
            Adjustments ({adjustments.length})
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setAdjModalOpen(true)} className="text-xs gap-1">
            <Plus className="w-3.5 h-3.5" /> Add Adjustment
          </Button>
          <Select value={month} onChange={e => setMonth(Number(e.target.value))} className="h-8 text-xs w-32">
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>{new Date(2026, i).toLocaleString('en-US', { month: 'long' })}</option>
            ))}
          </Select>
          <Select value={year} onChange={e => setYear(Number(e.target.value))} className="h-8 text-xs w-24">
            {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </Select>
          <Select value={cutoffType} onChange={e => setCutoffType(e.target.value)} className="h-8 text-xs w-36">
            <option value="calendar">1st – Last Day</option>
            <option value="26th_to_25th">26th – 25th</option>
          </Select>
          <Button
            size="sm"
            onClick={handleGeneratePayslips}
            disabled={!payrollLocked}
            title={!payrollLocked ? 'Lock monthly payroll before generating payslips' : 'Generate draft payslips from locked payroll'}
            className="text-xs gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Generate Payslips
          </Button>
          {payslips.length > 0 && (
            <>
              <Button variant="outline" size="sm" onClick={handleExportBankPayout} className="text-xs gap-1.5">
                <Download className="w-3.5 h-3.5" /> NEFT Payout (.csv)
              </Button>
              <Button variant="outline" size="sm" onClick={handleExportStatutorySheet} className="text-xs gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Statutory Sheet
              </Button>
            </>
          )}
          {payslips.some(p => p.status === 'draft') && (
            <Button size="sm" onClick={handlePublishAll} className="text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
              <Send className="w-3.5 h-3.5" /> Publish All Drafts
            </Button>
          )}
        </div>
      </div>

      {/* 4-Step Guided Payroll Pipeline */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
        {[
          { step: 1, label: 'Lock Attendance', done: payrollLocked, onClick: !payrollLocked ? handleLockPayrollHere : undefined },
          { step: 2, label: `Adjustments (${adjustments.length})`, done: adjustments.length > 0, onClick: () => setSubTab('adjustments') },
          { step: 3, label: `Draft Payslips (${payslips.length})`, done: payslips.length > 0, onClick: () => setSubTab('payslips') },
          { step: 4, label: 'Publish & Notify', done: payslips.length > 0 && payslips.every(p => p.status === 'published'), onClick: () => setSubTab('payslips') }
        ].map(s => (
          <button
            key={s.step}
            type="button"
            onClick={s.onClick}
            className={cn(
              'p-2.5 rounded-xl border text-left transition-all flex items-center gap-2',
              s.done ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'bg-card border-border text-muted-foreground hover:border-primary/40'
            )}
          >
            <span className={cn(
              'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0',
              s.done ? 'bg-emerald-600 text-white' : 'bg-muted text-foreground'
            )}>
              {s.done ? '✓' : s.step}
            </span>
            <span className="font-semibold truncate">{s.label}</span>
          </button>
        ))}
      </div>

      {/* Payroll Lock Gate Banner */}
      <div className={cn(
        'p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2',
        payrollLocked
          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
          : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
      )}>
        <div className="flex items-center gap-2">
          <span className="font-bold">
            {payrollLocked
              ? `Payroll Locked (${new Date(year, month - 1).toLocaleString('en-US', { month: 'long' })} ${year})`
              : `Payroll Unlocked (${new Date(year, month - 1).toLocaleString('en-US', { month: 'long' })} ${year})`}
          </span>
          <span className="opacity-85">
            {payrollLocked
              ? `Finalized${payrollLockInfo?.locked_by ? ` by ${payrollLockInfo.locked_by}` : ''} — Ready to generate & publish payslips.`
              : 'Finalize attendance & Lock Payroll before generating payslips.'}
          </span>
        </div>
        {!payrollLocked && (
          <Button size="sm" variant="outline" disabled={lockingPayroll} onClick={handleLockPayrollHere} className="h-7 text-[11px] border-amber-500/40 hover:bg-amber-500/20">
            {lockingPayroll ? 'Locking...' : 'Lock Payroll Now'}
          </Button>
        )}
      </div>

      {subTab === 'structures' && (
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Employee</TableHead>
                  <TableHead className="text-xs">Effective From</TableHead>
                  <TableHead className="text-xs text-right">Basic</TableHead>
                  <TableHead className="text-xs text-right">HRA</TableHead>
                  <TableHead className="text-xs text-right">Allowances</TableHead>
                  <TableHead className="text-xs text-right">Gross (₹)</TableHead>
                  <TableHead className="text-xs text-right">Deductions (₹)</TableHead>
                  <TableHead className="text-xs text-right font-bold text-primary">Net Monthly (₹)</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {structures.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                      No active employees found for salary structure configuration.
                    </TableCell>
                  </TableRow>
                ) : (
                structures.map(row => {
                  const otherAllow = Number(row.conveyance || 0) + Number(row.special_allowance || 0) + Number(row.medical_allowance || 0) + Number(row.other_allowances || 0);
                  return (
                    <TableRow key={row.employee_id}>
                      <TableCell>
                        <div className="text-xs font-bold text-foreground">{row.employee_name}</div>
                        <div className="text-[11px] text-muted-foreground">{row.employee_id} · {row.designation}</div>
                      </TableCell>
                      <TableCell className="text-xs font-mono">{row.effective_from || 'Not Configured'}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(row.basic_salary || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(row.hra || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{otherAllow.toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-semibold">₹{Number(row.gross_salary || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right text-rose-500">₹{Number(row.total_deductions || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-bold text-emerald-500">₹{Number(row.net_salary || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="outline" size="sm" onClick={() => handleOpenSalaryModal(row)} className="h-7 text-[11px]">
                            {row.structure_id ? 'Revise' : 'Configure'}
                          </Button>
                          {row.structure_id && (
                            <Button variant="ghost" size="sm" onClick={() => handleViewHistory(row)} className="h-7 px-2 text-xs" title="Revision History">
                              <History className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {subTab === 'payslips' && (
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Employee</TableHead>
                  <TableHead className="text-xs">Payable Days</TableHead>
                  <TableHead className="text-xs text-right">Gross Earned</TableHead>
                  <TableHead className="text-xs text-right">Bonus/Reimb.</TableHead>
                  <TableHead className="text-xs text-right">TDS / Loan</TableHead>
                  <TableHead className="text-xs text-right">Deductions</TableHead>
                  <TableHead className="text-xs text-right font-bold text-primary">Net Salary</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payslips.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                      {loading ? 'Loading payslips...' : 'No payslips generated for this period. Click "Generate Payslips" above.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  payslips.map(slip => (
                    <TableRow key={slip.id}>
                      <TableCell>
                        <div className="text-xs font-bold text-foreground">{slip.employee_name}</div>
                        <div className="text-[11px] text-muted-foreground">{slip.employee_id} · {slip.department}</div>
                      </TableCell>
                      <TableCell className="text-xs font-mono">
                        {slip.payable_days} / {slip.calendar_days}d
                        {slip.lop_days > 0 && <span className="text-rose-500 ml-1">({slip.lop_days} LOP)</span>}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(slip.gross_earnings || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{(Number(slip.bonus_or_overtime || 0) + Number(slip.reimbursements || 0)).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">
                        ₹{Number(slip.tds_deduction || 0).toLocaleString('en-IN')} / ₹{Number(slip.loan_emi_deduction || 0).toLocaleString('en-IN')}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono text-rose-500">₹{Number(slip.total_deductions || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-bold text-emerald-500">₹{Number(slip.net_salary || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn(
                          'text-[10px] font-bold capitalize',
                          slip.status === 'published' ? 'text-emerald-500 border-emerald-500/30' : 'text-amber-500 border-amber-500/30'
                        )}>
                          {slip.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => generatePayslipPdf(slip, companyDetails)} className="h-7 px-2 text-xs text-blue-500" title="Download PDF">
                            <Download className="w-3.5 h-3.5 mr-1" /> PDF
                          </Button>
                          {slip.status === 'draft' ? (
                            <>
                              <Button variant="ghost" size="sm" onClick={() => {
                                setDraftEditSlip(slip);
                                setDraftBonus(slip.bonus_or_overtime || 0);
                                setDraftOtherDed(slip.other_deductions || 0);
                                setDraftRemarks(slip.remarks || '');
                              }} className="h-7 px-2 text-xs">
                                <Edit3 className="w-3.5 h-3.5" />
                              </Button>
                              <Button size="sm" onClick={async () => {
                                try {
                                  await callRpc('updatePayslip', { payslip_id: slip.id, action: 'publish' });
                                  showToast('Payslip published to employee portal.');
                                  loadAll();
                                } catch (err) {
                                  showToast(err.message || 'Failed to publish payslip', 'error');
                                }
                              }} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                                Publish
                              </Button>
                            </>
                          ) : (
                            <Button variant="outline" size="sm" onClick={async () => {
                              try {
                                await callRpc('updatePayslip', { payslip_id: slip.id, action: 'reopen' });
                                showToast('Payslip reopened as draft.');
                                loadAll();
                              } catch (err) {
                                showToast(err.message || 'Failed to reopen payslip', 'error');
                              }
                            }} className="h-7 text-[11px]">
                              Reopen
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {subTab === 'adjustments' && (() => {
        const totalAdditions = adjustments.filter(a => a.adjustment_type === 'addition').reduce((s, a) => s + Number(a.amount || 0), 0);
        const totalRecoveries = adjustments.filter(a => a.adjustment_type === 'recovery').reduce((s, a) => s + Number(a.amount || 0), 0);
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Card className="p-3 bg-emerald-500/5 border-emerald-500/20">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Monthly Additions</div>
                <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">+₹{totalAdditions.toLocaleString('en-IN')}</div>
              </Card>
              <Card className="p-3 bg-rose-500/5 border-rose-500/20">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Monthly Recoveries</div>
                <div className="text-lg font-black text-rose-600 dark:text-rose-400">-₹{totalRecoveries.toLocaleString('en-IN')}</div>
              </Card>
              <Card className="p-3 bg-card border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Net Adjustment Impact</div>
                <div className="text-lg font-black text-foreground">₹{(totalAdditions - totalRecoveries).toLocaleString('en-IN')}</div>
              </Card>
            </div>
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs">Type</TableHead>
                      <TableHead className="text-xs">Category</TableHead>
                      <TableHead className="text-xs text-right">Amount</TableHead>
                      <TableHead className="text-xs">Remarks</TableHead>
                      <TableHead className="text-xs">Added By</TableHead>
                      <TableHead className="text-xs text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {adjustments.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">
                          No additions or recoveries recorded for {month}/{year}. Add adjustments before generating payslips.
                        </TableCell>
                      </TableRow>
                    ) : (
                      adjustments.map(a => (
                        <TableRow key={a.id}>
                          <TableCell>
                            <div className="text-xs font-bold">{a.employee_name}</div>
                            <div className="text-[11px] text-muted-foreground font-mono">{a.employee_id} · {a.department}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={cn('text-[10px] uppercase font-bold', a.adjustment_type === 'addition' ? 'text-emerald-500 border-emerald-500/30' : 'text-rose-500 border-rose-500/30')}>
                              {a.adjustment_type === 'addition' ? '+ Addition' : '- Recovery'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs font-medium">{a.category}</TableCell>
                          <TableCell className={cn('text-xs text-right font-mono font-bold', a.adjustment_type === 'addition' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
                            {a.adjustment_type === 'addition' ? '+' : '-'}₹{Number(a.amount || 0).toLocaleString('en-IN')}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{a.remarks || '—'}</TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">{a.created_by || 'HR'}</TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="sm" onClick={() => handleDeleteAdjustment(a.id)} className="h-7 px-2 text-rose-500">
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        );
      })()}

      {adjModalOpen && (
        <Dialog open={adjModalOpen} onClose={() => setAdjModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">Add Monthly Payroll Adjustment ({month}/{year})</h2>
            <form onSubmit={handleSaveAdjustment} className="space-y-3 text-xs">
              <div>
                <label className="font-medium">Employee *</label>
                <Select required value={adjForm.employee_id} onChange={e => setAdjForm({ ...adjForm, employee_id: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="">-- Select Employee --</option>
                  {structures.map(s => <option key={s.employee_id} value={s.employee_id}>{s.employee_name} ({s.employee_id})</option>)}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium">Adjustment Type *</label>
                  <Select
                    value={adjForm.adjustment_type}
                    onChange={e => setAdjForm({
                      ...adjForm,
                      adjustment_type: e.target.value,
                      category: e.target.value === 'addition' ? 'Performance Bonus' : 'Damage / Loss Recovery'
                    })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="addition">+ Addition (Earning)</option>
                    <option value="recovery">- Recovery (Deduction)</option>
                  </Select>
                </div>
                <div>
                  <label className="font-medium">Category *</label>
                  <Select value={adjForm.category} onChange={e => setAdjForm({ ...adjForm, category: e.target.value })} className="mt-1 h-8 text-xs">
                    {adjForm.adjustment_type === 'addition' ? (
                      <>
                        <option>Performance Bonus</option>
                        <option>Site Allowance</option>
                        <option>Overtime Payout</option>
                        <option>Salary Arrears</option>
                        <option>Festival / Joining Bonus</option>
                        <option>Other Addition</option>
                      </>
                    ) : (
                      <>
                        <option>Damage / Loss Recovery</option>
                        <option>Advance / Imprest Recovery</option>
                        <option>Notice Shortfall Recovery</option>
                        <option>Penalty / Fine</option>
                        <option>Excess Paid Recovery</option>
                        <option>Other Recovery</option>
                      </>
                    )}
                  </Select>
                </div>
              </div>
              <div>
                <label className="font-medium">Amount (₹) *</label>
                <Input type="number" min="1" required value={adjForm.amount} onChange={e => setAdjForm({ ...adjForm, amount: e.target.value })} className="mt-1 h-8 text-xs font-mono" />
              </div>
              <div>
                <label className="font-medium">Remarks / Reason</label>
                <Textarea rows={2} value={adjForm.remarks} onChange={e => setAdjForm({ ...adjForm, remarks: e.target.value })} placeholder="Reason for addition or recovery..." className="mt-1 text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setAdjModalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Save Adjustment</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* Modal: Configure / Revise Salary */}
      {editModalOpen && (
        <Dialog open={editModalOpen} onClose={() => setEditModalOpen(false)}>
          <div className="p-6 max-w-2xl w-full bg-card border border-border rounded-xl shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <h2 className="text-base font-bold text-foreground">
              Salary Structure — {salaryForm.employee_name} ({salaryForm.employee_id})
            </h2>
            <form onSubmit={handleSaveSalary} className="space-y-4 text-xs">
              {/* CTC Auto-Calculator */}
              <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-primary">Auto-Calculate Breakup from CTC</div>
                    <div className="text-[11px] text-muted-foreground">
                      {ctcBuilder.template === 'lwa_sheet'
                        ? 'LWA Formula: Basic 50% · HRA 18% · Medical 3% · Conveyance 4% · Fixed 25% + EPF / Gratuity / Insurance'
                        : 'Enter Annual or Monthly CTC to auto-fill Basic, HRA, Special Allowance, EPF & Gratuity'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={ctcBuilder.template}
                      onChange={e => setCtcBuilder(b => ({
                        ...b,
                        template: e.target.value,
                        basicPct: e.target.value === 'lwa_sheet' ? 50 : 40
                      }))}
                      className="h-7 text-[11px] w-44"
                    >
                      <option value="lwa_sheet">LWA Sheet (50/18/3/4/25%)</option>
                      <option value="standard_ctc">Standard CTC-to-Gross</option>
                    </Select>
                    <Button type="button" size="sm" variant={ctcBuilder.mode === 'monthly' ? 'primary' : 'outline'} onClick={() => setCtcBuilder(b => ({ ...b, mode: 'monthly', ctcValue: b.mode === 'annual' ? Math.round(Number(b.ctcValue || 0) / 12) : b.ctcValue }))} className="h-7 px-2 text-[11px]">Monthly</Button>
                    <Button type="button" size="sm" variant={ctcBuilder.mode === 'annual' ? 'primary' : 'outline'} onClick={() => setCtcBuilder(b => ({ ...b, mode: 'annual', ctcValue: b.mode === 'monthly' ? Math.round(Number(b.ctcValue || 0) * 12) : b.ctcValue }))} className="h-7 px-2 text-[11px]">Annual</Button>
                  </div>
                </div>

                {ctcBuilder.template === 'lwa_sheet' ? (
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                    <div className="md:col-span-2">
                      <label className="text-[11px] font-semibold text-foreground">{ctcBuilder.mode === 'annual' ? 'Annual CTC (₹)' : 'Monthly CTC (₹)'}</label>
                      <Input type="number" min="0" value={ctcBuilder.ctcValue} onChange={e => setCtcBuilder({ ...ctcBuilder, ctcValue: e.target.value })} className="mt-0.5 h-8 text-xs font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Basic %</label>
                      <Input type="number" min="10" max="80" value={ctcBuilder.basicPct} onChange={e => setCtcBuilder({ ...ctcBuilder, basicPct: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">HRA %</label>
                      <Input type="number" min="0" max="50" value={ctcBuilder.hraPctOfCtc} onChange={e => setCtcBuilder({ ...ctcBuilder, hraPctOfCtc: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Med % / Conv %</label>
                      <div className="flex gap-1 mt-0.5">
                        <Input type="number" min="0" max="20" value={ctcBuilder.medicalPctOfCtc} onChange={e => setCtcBuilder({ ...ctcBuilder, medicalPctOfCtc: e.target.value })} className="h-8 text-xs" title="Medical %" />
                        <Input type="number" min="0" max="20" value={ctcBuilder.conveyancePctOfCtc} onChange={e => setCtcBuilder({ ...ctcBuilder, conveyancePctOfCtc: e.target.value })} className="h-8 text-xs" title="Conveyance %" />
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">EPF Rule</label>
                      <Select value={ctcBuilder.pfMode} onChange={e => setCtcBuilder({ ...ctcBuilder, pfMode: e.target.value })} className="mt-0.5 h-8 text-xs">
                        <option value="custom_3000">₹3,000 EPF</option>
                        <option value="cap_1800">₹1,800 Cap</option>
                        <option value="pct_12">12% Basic</option>
                        <option value="none">No EPF (₹0)</option>
                      </Select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-foreground">{ctcBuilder.mode === 'annual' ? 'Annual CTC (₹)' : 'Monthly CTC (₹)'}</label>
                      <Input type="number" min="0" value={ctcBuilder.ctcValue} onChange={e => setCtcBuilder({ ...ctcBuilder, ctcValue: e.target.value })} className="mt-0.5 h-8 text-xs font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">Basic (% of CTC)</label>
                      <Input type="number" min="10" max="80" value={ctcBuilder.basicPct} onChange={e => setCtcBuilder({ ...ctcBuilder, basicPct: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">HRA (% of Basic)</label>
                      <Input type="number" min="0" max="100" value={ctcBuilder.hraPctOfBasic} onChange={e => setCtcBuilder({ ...ctcBuilder, hraPctOfBasic: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground">EPF Rule</label>
                      <Select value={ctcBuilder.pfMode} onChange={e => setCtcBuilder({ ...ctcBuilder, pfMode: e.target.value })} className="mt-0.5 h-8 text-xs">
                        <option value="custom_3000">Fixed / Custom EPF (₹3,000)</option>
                        <option value="cap_1800">Statutory Cap (₹1,800)</option>
                        <option value="pct_12">12% of Basic</option>
                        <option value="none">No EPF (₹0)</option>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    {ctcBuilder.pfMode === 'custom_3000' && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground">EPF (₹):</span>
                        <Input type="number" min="0" value={ctcBuilder.customPfAmount} onChange={e => setCtcBuilder({ ...ctcBuilder, customPfAmount: e.target.value })} className="h-7 w-20 text-xs" />
                      </div>
                    )}
                    {ctcBuilder.template === 'lwa_sheet' && (
                      <>
                        <div className="flex items-center gap-1.5">
                          <span className="text-muted-foreground">Insurance (₹):</span>
                          <Input type="number" min="0" value={ctcBuilder.insuranceAmount} onChange={e => setCtcBuilder({ ...ctcBuilder, insuranceAmount: e.target.value })} className="h-7 w-16 text-xs" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-muted-foreground">VPF (₹):</span>
                          <Input type="number" min="0" value={ctcBuilder.vpfAmount} onChange={e => setCtcBuilder({ ...ctcBuilder, vpfAmount: e.target.value })} className="h-7 w-20 text-xs" />
                        </div>
                      </>
                    )}
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={ctcBuilder.includeGratuity} onChange={e => setCtcBuilder({ ...ctcBuilder, includeGratuity: e.target.checked })} />
                      <span>Gratuity (4.81% Basic)</span>
                    </label>
                    {ctcBuilder.template !== 'lwa_sheet' && (
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={ctcBuilder.includeEsic} onChange={e => setCtcBuilder({ ...ctcBuilder, includeEsic: e.target.checked })} />
                        <span>Auto ESIC (≤₹21k)</span>
                      </label>
                    )}
                  </div>
                  <Button type="button" size="sm" onClick={handleAutoCalculateFromCtc} className="h-7 text-xs">
                    Auto-Calculate Breakup
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-foreground">Effective From *</label>
                  <Input type="date" required value={salaryForm.effective_from} onChange={e => setSalaryForm({ ...salaryForm, effective_from: e.target.value })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="font-medium text-foreground">Revision Reason / Remarks</label>
                  <Input value={salaryForm.revision_reason} onChange={e => setSalaryForm({ ...salaryForm, revision_reason: e.target.value })} className="mt-1 h-8 text-xs" />
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase text-emerald-500">Monthly Earnings (₹)</span>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 mt-1.5">
                  {[
                    ['Basic Salary', 'basic_salary'],
                    ['HRA', 'hra'],
                    ['Conveyance', 'conveyance'],
                    ['Special Allowance', 'special_allowance'],
                    ['Medical Allowance', 'medical_allowance'],
                    ['Other Allowances', 'other_allowances']
                  ].map(([lbl, key]) => (
                    <div key={key}>
                      <label className="text-muted-foreground">{lbl}</label>
                      <Input type="number" min="0" step="1" value={salaryForm[key]} onChange={e => setSalaryForm({ ...salaryForm, [key]: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase text-rose-500">Monthly Employee Deductions (₹)</span>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 mt-1.5">
                  {[
                    ['PF (Employee)', 'pf_employee'],
                    ['ESIC (Employee)', 'esic_employee'],
                    ['Professional Tax (PT)', 'professional_tax'],
                    ['TDS Deduction', 'tds_deduction']
                  ].map(([lbl, key]) => (
                    <div key={key}>
                      <label className="text-muted-foreground">{lbl}</label>
                      <Input type="number" min="0" step="1" value={salaryForm[key]} onChange={e => setSalaryForm({ ...salaryForm, [key]: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                  ))}
                  <div>
                    <label className="text-muted-foreground">Custom Deduction Name</label>
                    <Input placeholder="e.g. Canteen / Welfare" value={salaryForm.custom_deduction_label || ''} onChange={e => setSalaryForm({ ...salaryForm, custom_deduction_label: e.target.value })} className="mt-0.5 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="text-muted-foreground">{salaryForm.custom_deduction_label ? `${salaryForm.custom_deduction_label} (₹)` : 'Custom / Other Deduction (₹)'}</label>
                    <Input type="number" min="0" step="1" value={salaryForm.other_deductions} onChange={e => setSalaryForm({ ...salaryForm, other_deductions: e.target.value })} className="mt-0.5 h-8 text-xs" />
                  </div>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase text-blue-500">Employer Contributions &amp; Gratuity (Part of CTC)</span>
                <div className="grid grid-cols-3 gap-2.5 mt-1.5">
                  <div>
                    <label className="text-muted-foreground">PF (Employer)</label>
                    <Input type="number" min="0" step="1" value={salaryForm.pf_employer} onChange={e => setSalaryForm({ ...salaryForm, pf_employer: e.target.value })} className="mt-0.5 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="text-muted-foreground">ESIC (Employer)</label>
                    <Input type="number" min="0" step="1" value={salaryForm.esic_employer} onChange={e => setSalaryForm({ ...salaryForm, esic_employer: e.target.value })} className="mt-0.5 h-8 text-xs" />
                  </div>
                  <div>
                    <label className="text-muted-foreground">Gratuity (Monthly)</label>
                    <Input type="number" min="0" step="1" value={salaryForm.gratuity_monthly} onChange={e => setSalaryForm({ ...salaryForm, gratuity_monthly: e.target.value })} className="mt-0.5 h-8 text-xs" />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-muted/40 border border-border grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
                <div><div className="text-[10px] text-muted-foreground uppercase">Gross Salary</div><div className="text-sm font-bold text-foreground">₹{calcGross.toLocaleString('en-IN')}</div></div>
                <div><div className="text-[10px] text-muted-foreground uppercase">Deductions</div><div className="text-sm font-bold text-rose-500">₹{calcDed.toLocaleString('en-IN')}</div></div>
                <div><div className="text-[10px] text-muted-foreground uppercase">Net Monthly</div><div className="text-sm font-bold text-emerald-500">₹{calcNet.toLocaleString('en-IN')}</div></div>
                <div><div className="text-[10px] text-muted-foreground uppercase">Total CTC (Mo / Yr)</div><div className="text-xs font-bold text-primary">₹{calcCtcMonthly.toLocaleString('en-IN')} / ₹{calcCtcAnnual.toLocaleString('en-IN')}</div></div>
              </div>

              <div className="pt-2 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditModalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Save Salary Structure</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {/* Modal: Salary History */}
      {historyModalOpen && (
        <Dialog open={historyModalOpen} onClose={() => setHistoryModalOpen(false)}>
          <div className="p-6 max-w-xl w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Salary Revision History — {historyTitle}</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Effective</TableHead>
                  <TableHead className="text-xs text-right">Gross</TableHead>
                  <TableHead className="text-xs text-right">Deductions</TableHead>
                  <TableHead className="text-xs text-right">Net</TableHead>
                  <TableHead className="text-xs">Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyRows.map(h => (
                  <TableRow key={h.id}>
                    <TableCell className="text-xs font-mono">
                      {h.effective_from} {h.is_current ? <Badge variant="outline" className="text-[9px] text-emerald-500 border-emerald-500/30 ml-1">Current</Badge> : ''}
                    </TableCell>
                    <TableCell className="text-xs text-right">₹{Number(h.gross_salary).toLocaleString('en-IN')}</TableCell>
                    <TableCell className="text-xs text-right">₹{Number(h.total_deductions).toLocaleString('en-IN')}</TableCell>
                    <TableCell className="text-xs text-right font-bold">₹{Number(h.net_salary).toLocaleString('en-IN')}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{h.revision_reason || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => setHistoryModalOpen(false)}>Close</Button></div>
          </div>
        </Dialog>
      )}

      {/* Modal: Edit Draft Payslip */}
      {draftEditSlip && (
        <Dialog open={!!draftEditSlip} onClose={() => setDraftEditSlip(null)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Adjust Draft Payslip — {draftEditSlip.employee_name}</h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium text-foreground">Bonus / Overtime Payout (₹)</label>
                <Input type="number" min="0" value={draftBonus} onChange={e => setDraftBonus(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-medium text-foreground">Other Deductions / Advance Recovery (₹)</label>
                <Input type="number" min="0" value={draftOtherDed} onChange={e => setDraftOtherDed(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div>
                <label className="font-medium text-foreground">Remarks</label>
                <Input value={draftRemarks} onChange={e => setDraftRemarks(e.target.value)} className="mt-1 h-8 text-xs" />
              </div>
              <div className="pt-2 border-t border-border flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setDraftEditSlip(null)}>Cancel</Button>
                <Button size="sm" onClick={async () => {
                  try {
                    await callRpc('updatePayslip', {
                      payslip_id: draftEditSlip.id,
                      bonus_or_overtime: Number(draftBonus || 0),
                      other_deductions: Number(draftOtherDed || 0),
                      remarks: draftRemarks
                    });
                    showToast('Draft payslip updated.');
                    setDraftEditSlip(null);
                    loadAll();
                  } catch (err) {
                    showToast(err.message || 'Failed to save draft adjustments', 'error');
                  }
                }}>Save Adjustments</Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

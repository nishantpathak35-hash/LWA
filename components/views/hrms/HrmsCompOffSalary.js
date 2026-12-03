'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import {
  Calendar, CheckCircle2, XCircle, Plus, RefreshCw, IndianRupee,
  Download, History, Send, FileText, Edit3
} from 'lucide-react';
import { cn } from '../../../app/lib/utils';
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
      alert(err.message || 'Comp-Off application failed');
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
      alert(err.message || 'Review failed');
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
    revision_reason: ''
  });

  const [draftEditSlip, setDraftEditSlip] = useState(null);
  const [draftBonus, setDraftBonus] = useState(0);
  const [draftOtherDed, setDraftOtherDed] = useState(0);
  const [draftRemarks, setDraftRemarks] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sList, pList] = await Promise.all([
        callRpc('listSalaryStructures', {}),
        callRpc('listPayslips', { month, year })
      ]);
      if (Array.isArray(sList)) setStructures(sList);
      if (Array.isArray(pList)) setPayslips(pList);
    } catch (err) {
      console.error('Failed to load salary/payslips:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, month, year]);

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
      revision_reason: row.structure_id ? 'Annual Revision / Update' : 'Initial Salary Structure'
    });
    setEditModalOpen(true);
  };

  const handleSaveSalary = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveSalaryStructure', salaryForm);
      showToast(`Salary structure saved for ${salaryForm.employee_name}.`);
      setEditModalOpen(false);
      await loadAll();
    } catch (err) {
      alert(err.message || 'Failed to save salary structure');
    }
  };

  const handleViewHistory = async (row) => {
    try {
      const hist = await callRpc('listSalaryStructures', { employee_id: row.employee_id });
      setHistoryTitle(`${row.employee_name} (${row.employee_id})`);
      setHistoryRows(Array.isArray(hist) ? hist : []);
      setHistoryModalOpen(true);
    } catch (err) {
      alert(err.message || 'Failed to load salary history');
    }
  };

  const handleGeneratePayslips = async () => {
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
      alert(err.message || 'Payslip generation failed');
    }
  };

  const handlePublishAll = async () => {
    if (!window.confirm(`Publish all draft payslips for ${month}/${year}? Employees will be able to download them.`)) return;
    try {
      const res = await callRpc('updatePayslip', { action: 'publish_all', month, year });
      showToast(`Published ${res.published || 0} payslip(s).`);
      await loadAll();
    } catch (err) {
      alert(err.message || 'Publish failed');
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <Button size="sm" onClick={handleGeneratePayslips} className="text-xs gap-1.5">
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
                {structures.map(row => {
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
                })}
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
                                  alert(err.message || 'Failed to publish payslip');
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
                                alert(err.message || 'Failed to reopen payslip');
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

      {/* Modal: Configure / Revise Salary */}
      {editModalOpen && (
        <Dialog open={editModalOpen} onClose={() => setEditModalOpen(false)}>
          <div className="p-6 max-w-2xl w-full bg-card border border-border rounded-xl shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <h2 className="text-base font-bold text-foreground">
              Salary Structure — {salaryForm.employee_name} ({salaryForm.employee_id})
            </h2>
            <form onSubmit={handleSaveSalary} className="space-y-4 text-xs">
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
                <span className="text-[11px] font-bold uppercase text-rose-500">Monthly Deductions (₹)</span>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 mt-1.5">
                  {[
                    ['PF (Employee)', 'pf_employee'],
                    ['ESIC (Employee)', 'esic_employee'],
                    ['Professional Tax (PT)', 'professional_tax'],
                    ['TDS Deduction', 'tds_deduction'],
                    ['Other Deductions', 'other_deductions']
                  ].map(([lbl, key]) => (
                    <div key={key}>
                      <label className="text-muted-foreground">{lbl}</label>
                      <Input type="number" min="0" step="1" value={salaryForm[key]} onChange={e => setSalaryForm({ ...salaryForm, [key]: e.target.value })} className="mt-0.5 h-8 text-xs" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-muted/40 border border-border grid grid-cols-3 gap-3 text-center">
                <div><div className="text-[10px] text-muted-foreground uppercase">Gross Salary</div><div className="text-sm font-bold text-foreground">₹{calcGross.toLocaleString('en-IN')}</div></div>
                <div><div className="text-[10px] text-muted-foreground uppercase">Total Deductions</div><div className="text-sm font-bold text-rose-500">₹{calcDed.toLocaleString('en-IN')}</div></div>
                <div><div className="text-[10px] text-muted-foreground uppercase">Net Monthly</div><div className="text-sm font-bold text-emerald-500">₹{calcNet.toLocaleString('en-IN')}</div></div>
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
                    alert(err.message || 'Failed to save draft adjustments');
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

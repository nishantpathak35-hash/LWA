'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { Download, CheckCircle2, XCircle, RefreshCw, ShieldCheck, Calculator, FileText } from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { downloadProtectedFile } from './HrmsDocumentsOnboarding';
import { generateForm16SummaryPdf, generateFnfPdf } from '../../../app/lib/hrmsPdfGenerators';

export function HrmsComplianceFnfSection({ employees = [], callRpc, isHR, showToast, companyDetails }) {
  const [subTab, setSubTab] = useState('tax'); // 'tax' | 'pf_ecr' | 'fnf'
  const [fiscalYear, setFiscalYear] = useState(() => {
    const now = new Date();
    const sy = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
    return `${sy}-${String((sy + 1) % 100).padStart(2, '0')}`;
  });
  const [taxDeclarations, setTaxDeclarations] = useState([]);
  const [pfMonth, setPfMonth] = useState(new Date().getMonth() + 1);
  const [pfYear, setPfYear] = useState(new Date().getFullYear());
  const [pfEcrData, setPfEcrData] = useState(null);

  const [fnfEmpId, setFnfEmpId] = useState('');
  const [fnfLwd, setFnfLwd] = useState(new Date().toISOString().split('T')[0]);
  const [fnfForm, setFnfForm] = useState(null);
  const [fnfList, setFnfList] = useState([]);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [decls, fnfs] = await Promise.all([
        callRpc('listTaxDeclarations', { fiscal_year: fiscalYear }).catch(() => []),
        callRpc('listFnfSettlements', {}).catch(() => [])
      ]);
      if (Array.isArray(decls)) setTaxDeclarations(decls);
      if (Array.isArray(fnfs)) setFnfList(fnfs);
    } finally {
      setLoading(false);
    }
  }, [callRpc, fiscalYear]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const [taxReviewModal, setTaxReviewModal] = useState(null);

  const handleReviewTax = (id, status) => {
    setTaxReviewModal({ id, status, remarks: '', submitting: false });
  };

  const handleConfirmTaxReview = async (e) => {
    e.preventDefault();
    if (!taxReviewModal) return;
    setTaxReviewModal(prev => ({ ...prev, submitting: true }));
    try {
      await callRpc('reviewTaxDeclaration', { declaration_id: taxReviewModal.id, status: taxReviewModal.status, review_remarks: taxReviewModal.remarks });
      showToast(`Tax declaration marked ${taxReviewModal.status}.`);
      setTaxReviewModal(null);
      loadData();
    } catch (err) {
      showToast(err.message || 'Review failed', 'error');
      setTaxReviewModal(prev => prev ? { ...prev, submitting: false } : null);
    }
  };

  const handleDownloadForm16 = async (empId) => {
    try {
      const res = await callRpc('getTaxDeclaration', { employee_id: empId, fiscal_year: fiscalYear });
      const proj = res.declaration?.regime === 'old' ? res.projections?.oldRegime : res.projections?.newRegime;
      generateForm16SummaryPdf({
        employee: res.employee,
        fiscalYear,
        declaration: res.declaration,
        projection: proj,
        payslips: res.payslips || [],
        companyDetails
      });
    } catch (err) {
      showToast(err.message || 'Failed to generate Form 16', 'error');
    }
  };

  const handleLoadPfEcr = async () => {
    try {
      const res = await callRpc('exportPfEcrData', { month: pfMonth, year: pfYear });
      setPfEcrData(res);
    } catch (err) {
      showToast(err.message || 'Failed to fetch PF ECR', 'error');
    }
  };

  const handleDownloadPfEcrTxt = () => {
    if (!pfEcrData?.ecrText) return;
    const blob = new Blob([pfEcrData.ecrText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EPFO_ECR_${pfMonth}_${pfYear}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCalculateFnf = async () => {
    if (!fnfEmpId) {
      showToast('Select an employee first.', 'error');
      return;
    }
    try {
      const res = await callRpc('calculateFnfSettlement', { employee_id: fnfEmpId, last_working_date: fnfLwd });
      setFnfForm(res.existing || res.computed);
    } catch (err) {
      showToast(err.message || 'F&F calculation failed', 'error');
    }
  };

  const handleSaveFnf = async (action) => {
    if (!fnfForm) return;
    try {
      await callRpc('saveFnfSettlement', { ...fnfForm, action });
      showToast(`F&F Settlement ${action === 'mark_paid' ? 'marked paid' : action === 'approve' ? 'approved' : 'saved'}.`);
      setFnfForm(null);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to save F&F settlement', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant={subTab === 'tax' ? 'primary' : 'outline'} size="sm" onClick={() => setSubTab('tax')} className="text-xs">
            IT Tax Declarations & Form-16 ({taxDeclarations.length})
          </Button>
          <Button variant={subTab === 'pf_ecr' ? 'primary' : 'outline'} size="sm" onClick={() => setSubTab('pf_ecr')} className="text-xs">
            PF ECR Export (EPFO)
          </Button>
          <Button variant={subTab === 'fnf' ? 'primary' : 'outline'} size="sm" onClick={() => setSubTab('fnf')} className="text-xs">
            Full & Final Settlement ({fnfList.length})
          </Button>
        </div>

        {subTab === 'tax' && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">FY:</span>
            <Input value={fiscalYear} onChange={e => setFiscalYear(e.target.value)} className="h-8 w-28 text-xs font-mono" />
            <Button variant="outline" size="sm" onClick={loadData} className="h-8 px-2">
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            </Button>
          </div>
        )}
      </div>

      {subTab === 'tax' && (
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Employee</TableHead>
                  <TableHead className="text-xs">Regime</TableHead>
                  <TableHead className="text-xs text-right">80C</TableHead>
                  <TableHead className="text-xs text-right">80D</TableHead>
                  <TableHead className="text-xs text-right">HRA Rent</TableHead>
                  <TableHead className="text-xs text-right">Home Loan / NPS</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {taxDeclarations.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">No IT declarations submitted for FY {fiscalYear}.</TableCell></TableRow>
                ) : (
                  taxDeclarations.map(d => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <div className="text-xs font-bold">{d.employee_name}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{d.employee_id} · PAN: {d.pan_no || '—'}</div>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px] uppercase font-bold">{d.regime}</Badge></TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(d.sec_80c || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(d.sec_80d || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(d.hra_annual_rent || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{(Number(d.home_loan_interest || 0) + Number(d.sec_80ccd_nps || 0)).toLocaleString('en-IN')}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-[10px] capitalize font-bold',
                          d.status === 'verified' ? 'text-emerald-500 border-emerald-500/30' :
                          d.status === 'rejected' ? 'text-rose-500 border-rose-500/30' : 'text-amber-500 border-amber-500/30'
                        )}>{d.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        {d.proof_url && (
                          <Button variant="ghost" size="sm" onClick={() => downloadProtectedFile(d.proof_url, `Tax_Proof_${d.employee_id}.pdf`)} className="h-7 px-2 text-xs text-blue-500" title="Proof">
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        <Button variant="outline" size="sm" onClick={() => handleDownloadForm16(d.employee_id)} className="h-7 px-2 text-[11px]">
                          Form-16
                        </Button>
                        {isHR && d.status !== 'verified' && (
                          <Button size="sm" onClick={() => handleReviewTax(d.id, 'verified')} className="h-7 px-2 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">Verify</Button>
                        )}
                        {isHR && d.status === 'submitted' && (
                          <Button variant="outline" size="sm" onClick={() => handleReviewTax(d.id, 'rejected')} className="h-7 px-2 text-[11px] text-rose-500 border-rose-500/30">Reject</Button>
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

      {subTab === 'pf_ecr' && (
        <Card className="bg-card border-border shadow-xs">
          <CardHeader className="p-4 border-b border-border flex flex-wrap flex-row items-center justify-between gap-2">
            <CardTitle className="text-xs font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" /> EPFO Monthly PF ECR Generator
            </CardTitle>
            <div className="flex items-center gap-2">
              <Select value={pfMonth} onChange={e => setPfMonth(Number(e.target.value))} className="h-8 text-xs w-32">
                {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2026, i).toLocaleString('en-US', { month: 'long' })}</option>)}
              </Select>
              <Input type="number" value={pfYear} onChange={e => setPfYear(Number(e.target.value))} className="h-8 text-xs w-20" />
              <Button size="sm" onClick={handleLoadPfEcr} className="h-8 text-xs">Generate ECR</Button>
              {pfEcrData?.count > 0 && (
                <Button size="sm" variant="outline" onClick={handleDownloadPfEcrTxt} className="h-8 text-xs gap-1">
                  <Download className="w-3.5 h-3.5" /> Download ECR (.txt)
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">UAN</TableHead>
                  <TableHead className="text-xs">Member Name</TableHead>
                  <TableHead className="text-xs text-right">Gross Wages</TableHead>
                  <TableHead className="text-xs text-right">EPF Wages</TableHead>
                  <TableHead className="text-xs text-right">EE Share (12%)</TableHead>
                  <TableHead className="text-xs text-right">EPS (8.33%)</TableHead>
                  <TableHead className="text-xs text-right">ER Diff (3.67%)</TableHead>
                  <TableHead className="text-xs text-right">NCP Days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!pfEcrData || !pfEcrData.rows?.length ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-8 text-xs text-muted-foreground">Click &quot;Generate ECR&quot; for a month with generated payslips containing PF deductions.</TableCell></TableRow>
                ) : (
                  pfEcrData.rows.map(r => (
                    <TableRow key={r.employee_id}>
                      <TableCell className="text-xs font-mono">{r.uan}</TableCell>
                      <TableCell className="text-xs font-semibold">{r.memberName}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.grossWages}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.epfWages}</TableCell>
                      <TableCell className="text-xs text-right font-mono text-emerald-500">{r.eeShare}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.epsContrib}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.erEpfShare}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.ncpDays}</TableCell>
                    </TableRow>
                  ))
                )}
                {pfEcrData?.rows?.length > 0 && (
                  <TableRow className="bg-muted/40 font-bold">
                    <TableCell colSpan={2} className="text-xs">Total ({pfEcrData.rows.length} Members)</TableCell>
                    <TableCell className="text-xs text-right font-mono">{pfEcrData.rows.reduce((s, r) => s + Number(r.grossWages || 0), 0)}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{pfEcrData.rows.reduce((s, r) => s + Number(r.epfWages || 0), 0)}</TableCell>
                    <TableCell className="text-xs text-right font-mono text-emerald-500">{pfEcrData.rows.reduce((s, r) => s + Number(r.eeShare || 0), 0)}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{pfEcrData.rows.reduce((s, r) => s + Number(r.epsContrib || 0), 0)}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{pfEcrData.rows.reduce((s, r) => s + Number(r.erEpfShare || 0), 0)}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{pfEcrData.rows.reduce((s, r) => s + Number(r.ncpDays || 0), 0)}</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {subTab === 'fnf' && (
        <div className="space-y-6">
          <Card className="bg-card border-border shadow-xs">
            <CardHeader className="p-4 border-b border-border">
              <CardTitle className="text-xs font-bold flex items-center gap-2">
                <Calculator className="w-4 h-4 text-primary" /> Full & Final Settlement Calculator
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4 text-xs">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-64">
                  <label className="font-semibold text-foreground">Select Exited / On-Notice Employee</label>
                  <Select value={fnfEmpId} onChange={e => setFnfEmpId(e.target.value)} className="mt-1 h-8 text-xs">
                    <option value="">-- Choose Employee --</option>
                    {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id} · {e.status})</option>)}
                  </Select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">Last Working Date</label>
                  <Input type="date" value={fnfLwd} onChange={e => setFnfLwd(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
                <Button size="sm" onClick={handleCalculateFnf} className="h-8 text-xs">Compute F&amp;F Components</Button>
              </div>

              {fnfForm && (
                <div className="pt-4 border-t border-border space-y-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div><label>Unpaid Salary (₹)</label><Input type="number" value={fnfForm.unpaid_salary_amount} onChange={e => setFnfForm({ ...fnfForm, unpaid_salary_amount: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>EL Encashment (₹)</label><Input type="number" value={fnfForm.leave_encashment_amount} onChange={e => setFnfForm({ ...fnfForm, leave_encashment_amount: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Gratuity (₹)</label><Input type="number" value={fnfForm.gratuity_amount} onChange={e => setFnfForm({ ...fnfForm, gratuity_amount: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Expense Reimburse (₹)</label><Input type="number" value={fnfForm.approved_expense_reimbursement} onChange={e => setFnfForm({ ...fnfForm, approved_expense_reimbursement: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Notice Recovery (-₹)</label><Input type="number" value={fnfForm.notice_recovery_amount} onChange={e => setFnfForm({ ...fnfForm, notice_recovery_amount: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Loan Recovery (-₹)</label><Input type="number" value={fnfForm.loan_recovery_amount} onChange={e => setFnfForm({ ...fnfForm, loan_recovery_amount: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>TDS Deduction (-₹)</label><Input type="number" value={fnfForm.tds_on_fnf} onChange={e => setFnfForm({ ...fnfForm, tds_on_fnf: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Other Deductions (-₹)</label><Input type="number" value={fnfForm.other_deductions || 0} onChange={e => setFnfForm({ ...fnfForm, other_deductions: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label>Bonus / Other (+₹)</label><Input type="number" value={fnfForm.bonus_or_other_earnings} onChange={e => setFnfForm({ ...fnfForm, bonus_or_other_earnings: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                  </div>
                  <Textarea placeholder="F&F handover / remarks..." value={fnfForm.remarks || ''} onChange={e => setFnfForm({ ...fnfForm, remarks: e.target.value })} className="text-xs" />
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/30 p-3 rounded-lg">
                    <div className="text-sm font-bold text-foreground">
                      Estimated Net Settlement: ₹{(
                        Number(fnfForm.unpaid_salary_amount || 0) + Number(fnfForm.leave_encashment_amount || 0) +
                        Number(fnfForm.gratuity_amount || 0) + Number(fnfForm.approved_expense_reimbursement || 0) +
                        Number(fnfForm.bonus_or_other_earnings || 0) -
                        Number(fnfForm.notice_recovery_amount || 0) - Number(fnfForm.loan_recovery_amount || 0) -
                        Number(fnfForm.tds_on_fnf || 0) - Number(fnfForm.other_deductions || 0)
                      ).toLocaleString('en-IN')}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => handleSaveFnf('draft')} className="text-xs">Save Draft</Button>
                      <Button size="sm" onClick={() => handleSaveFnf('approve')} className="text-xs">Approve F&amp;F</Button>
                      <Button size="sm" onClick={() => handleSaveFnf('mark_paid')} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white">Mark Paid &amp; Settle</Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-card border-border shadow-xs">
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Employee</TableHead>
                    <TableHead className="text-xs">Last Working Day</TableHead>
                    <TableHead className="text-xs text-right">Gross Payable</TableHead>
                    <TableHead className="text-xs text-right">Recoveries</TableHead>
                    <TableHead className="text-xs text-right font-bold">Net F&amp;F</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs text-right">PDF</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fnfList.length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground">No F&amp;F settlements recorded yet.</TableCell></TableRow>
                  ) : (
                    fnfList.map(f => (
                      <TableRow key={f.id}>
                        <TableCell className="text-xs font-bold">{f.employee_name} ({f.employee_id})</TableCell>
                        <TableCell className="text-xs font-mono">{f.last_working_date}</TableCell>
                        <TableCell className="text-xs text-right font-mono">₹{Number(f.gross_payable || 0).toLocaleString('en-IN')}</TableCell>
                        <TableCell className="text-xs text-right font-mono text-rose-500">₹{Number(f.total_recoveries || 0).toLocaleString('en-IN')}</TableCell>
                        <TableCell className="text-xs text-right font-bold text-emerald-500">₹{Number(f.net_settlement_amount || 0).toLocaleString('en-IN')}</TableCell>
                        <TableCell><Badge variant="outline" className="text-[10px] uppercase">{f.status}</Badge></TableCell>
                        <TableCell className="text-right">
                          <Button variant="outline" size="sm" onClick={() => {
                            try {
                              generateFnfPdf({ settlement: f, employee: employees.find(e => e.employee_id === f.employee_id), companyDetails });
                            } catch (err) {
                              showToast(err?.message || 'Failed to generate F&F PDF', 'error');
                            }
                          }} className="h-7 text-xs gap-1">
                            <FileText className="w-3.5 h-3.5" /> Statement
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
      )}
      {taxReviewModal && (
        <Dialog open={!!taxReviewModal} onClose={() => setTaxReviewModal(null)} title={`Tax Declaration Review (${taxReviewModal.status})`} maxWidth="max-w-md">
          <form onSubmit={handleConfirmTaxReview} className="space-y-3 text-xs">
            <div>
              <label className="font-medium block mb-1">Review Remarks</label>
              <Textarea
                rows={3}
                value={taxReviewModal.remarks}
                onChange={(e) => setTaxReviewModal(prev => ({ ...prev, remarks: e.target.value }))}
                placeholder="Enter verification / rejection remarks..."
                required={taxReviewModal.status === 'rejected'}
                className="text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setTaxReviewModal(null)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={taxReviewModal.submitting}>
                {taxReviewModal.submitting ? 'Saving...' : 'Confirm'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

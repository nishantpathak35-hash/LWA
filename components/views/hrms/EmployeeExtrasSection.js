'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { ShieldCheck, Download, Target, Award, Plus } from 'lucide-react';
import { generateForm16SummaryPdf } from '../../../app/lib/hrmsPdfGenerators';

export function EmployeeTaxDeclarationSection({ callRpc, showToast, companyDetails, selfEmployeeId }) {
  const [fiscalYear, setFiscalYear] = useState(() => {
    const now = new Date();
    const sy = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
    return `${sy}-${String((sy + 1) % 100).padStart(2, '0')}`;
  });
  const [data, setData] = useState(null);
  const [form, setForm] = useState({
    regime: 'new',
    sec_80c: 0,
    sec_80d: 0,
    sec_80ccd_nps: 0,
    hra_annual_rent: 0,
    landlord_pan: '',
    home_loan_interest: 0,
    other_exemptions: 0,
    prev_employer_income: 0,
    prev_employer_tds: 0,
    remarks: '',
    file: null
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!selfEmployeeId) return;
    try {
      const res = await callRpc('getTaxDeclaration', { employee_id: selfEmployeeId, fiscal_year: fiscalYear });
      if (res) {
        setData(res);
        setForm({
          regime: res.declaration?.regime || 'new',
          sec_80c: res.declaration?.sec_80c || 0,
          sec_80d: res.declaration?.sec_80d || 0,
          sec_80ccd_nps: res.declaration?.sec_80ccd_nps || 0,
          hra_annual_rent: res.declaration?.hra_annual_rent || 0,
          landlord_pan: res.declaration?.landlord_pan || '',
          home_loan_interest: res.declaration?.home_loan_interest || 0,
          other_exemptions: res.declaration?.other_exemptions || 0,
          prev_employer_income: res.declaration?.prev_employer_income || 0,
          prev_employer_tds: res.declaration?.prev_employer_tds || 0,
          remarks: res.declaration?.remarks || '',
          file: null
        });
      }
    } catch {}
  }, [callRpc, selfEmployeeId, fiscalYear]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let payload = { ...form, employee_id: selfEmployeeId, fiscal_year: fiscalYear, submit: true };
      if (form.file) {
        const fileData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to read proof PDF'));
          reader.readAsDataURL(form.file);
        });
        payload = { ...payload, fileName: form.file.name, fileType: form.file.type, fileSize: form.file.size, fileData };
      }
      await callRpc('saveTaxDeclaration', payload);
      showToast('Income Tax declaration submitted for HR verification.');
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to submit tax declaration', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeProj = form.regime === 'old' ? data?.projections?.oldRegime : data?.projections?.newRegime;

  return (
    <div className="space-y-6">
      {/* Old vs New Regime Tax Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-4">
            <span className="text-[11px] font-semibold uppercase text-muted-foreground">New Regime Est. Annual Tax</span>
            <div className="text-2xl font-bold text-primary mt-1">₹{Number(data?.projections?.newRegime?.annualTax || 0).toLocaleString('en-IN')}</div>
            <span className="text-[11px] text-muted-foreground">Monthly TDS: ₹{Number(data?.projections?.newRegime?.monthlyTds || 0).toLocaleString('en-IN')}</span>
          </CardContent>
        </Card>
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-4">
            <span className="text-[11px] font-semibold uppercase text-muted-foreground">Old Regime Est. Annual Tax</span>
            <div className="text-2xl font-bold text-amber-500 mt-1">₹{Number(data?.projections?.oldRegime?.annualTax || 0).toLocaleString('en-IN')}</div>
            <span className="text-[11px] text-muted-foreground">Monthly TDS: ₹{Number(data?.projections?.oldRegime?.monthlyTds || 0).toLocaleString('en-IN')}</span>
          </CardContent>
        </Card>
        <Card className="bg-card border-border shadow-xs">
          <CardContent className="p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase text-muted-foreground">Form-16 / Tax Summary</span>
            <div className="text-xs text-foreground font-semibold">Status: <Badge variant="outline" className="uppercase">{data?.declaration?.status || 'draft'}</Badge></div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => generateForm16SummaryPdf({
                employee: data?.employee,
                fiscalYear,
                declaration: data?.declaration,
                projection: activeProj,
                payslips: data?.payslips || [],
                companyDetails
              })}
              className="w-full h-7 text-xs gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Download Form-16 Summary PDF
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" /> IT Investment &amp; Tax Regime Declaration (FY {fiscalYear})
          </CardTitle>
          <Input value={fiscalYear} onChange={e => setFiscalYear(e.target.value)} className="h-7 w-24 text-xs font-mono" />
        </CardHeader>
        <CardContent className="p-5">
          {data?.declaration?.review_remarks && (
            <div className={`mb-4 p-3 rounded-lg border text-xs ${data.declaration.status === 'rejected' ? 'bg-rose-500/10 border-rose-500/30 text-rose-400' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'}`}>
              <span className="font-bold">HR Review Remarks ({data.declaration.status}): </span>
              <span>{data.declaration.review_remarks}</span>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="font-semibold">Selected Tax Regime</label>
                <Select value={form.regime} onChange={e => setForm({ ...form, regime: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="new">New Tax Regime (Default — Sec 115BAC)</option>
                  <option value="old">Old Tax Regime (With 80C/80D/HRA)</option>
                </Select>
              </div>
              <div><label className="font-semibold">Sec 80C (PPF/ELSS/LIC max ₹1.5L)</label><Input type="number" value={form.sec_80c} onChange={e => setForm({ ...form, sec_80c: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Sec 80D (Health Insurance)</label><Input type="number" value={form.sec_80d} onChange={e => setForm({ ...form, sec_80d: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Annual HRA Rent Paid (₹)</label><Input type="number" value={form.hra_annual_rent} onChange={e => setForm({ ...form, hra_annual_rent: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Landlord PAN (if rent &gt; ₹1L/yr)</label><Input value={form.landlord_pan} onChange={e => setForm({ ...form, landlord_pan: e.target.value.toUpperCase() })} className="mt-1 h-8 text-xs uppercase" /></div>
              <div><label className="font-semibold">Sec 80CCD(1B) NPS (max ₹50k)</label><Input type="number" value={form.sec_80ccd_nps} onChange={e => setForm({ ...form, sec_80ccd_nps: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Home Loan Interest Sec 24(b)</label><Input type="number" value={form.home_loan_interest} onChange={e => setForm({ ...form, home_loan_interest: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Prev Employer Taxable Income</label><Input type="number" value={form.prev_employer_income} onChange={e => setForm({ ...form, prev_employer_income: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Upload Investment Proof (PDF/Img)</label><Input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => setForm({ ...form, file: e.target.files?.[0] || null })} className="mt-1 text-xs" /></div>
            </div>
            <div className="flex justify-end pt-3 border-t border-border">
              <Button type="submit" size="sm" disabled={saving}>{saving ? 'Submitting...' : 'Submit Tax Declaration'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function EmployeePmsSection({ callRpc, showToast, selfEmployeeId }) {
  const [cycles, setCycles] = useState([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [goals, setGoals] = useState([]);
  const [appraisals, setAppraisals] = useState([]);
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({ title: '', metric_target: '', weightage: 25, progress_pct: 0 });
  const [selfSummary, setSelfSummary] = useState('');
  const [selfRating, setSelfRating] = useState(4);

  const loadData = useCallback(async () => {
    const cycs = await callRpc('listAppraisalCycles', {}).catch(() => []);
    if (Array.isArray(cycs)) {
      setCycles(cycs);
      const cId = selectedCycleId || cycs[0]?.id || '';
      if (!selectedCycleId && cycs[0]?.id) setSelectedCycleId(String(cycs[0].id));
      const [gList, aList] = await Promise.all([
        callRpc('listGoals', { employee_id: selfEmployeeId, ...(cId ? { cycle_id: Number(cId) } : {}) }).catch(() => []),
        callRpc('listAppraisals', { employee_id: selfEmployeeId, ...(cId ? { cycle_id: Number(cId) } : {}) }).catch(() => [])
      ]);
      if (Array.isArray(gList)) setGoals(gList);
      if (Array.isArray(aList)) {
        setAppraisals(aList);
        if (aList[0]) {
          setSelfSummary(aList[0].self_summary || '');
          setSelfRating(aList[0].self_rating || 4);
        }
      }
    }
  }, [callRpc, selectedCycleId, selfEmployeeId]);

  useEffect(() => { if (selfEmployeeId) loadData(); }, [selfEmployeeId, loadData]);

  const handleAddGoal = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveGoal', { ...goalForm, employee_id: selfEmployeeId, cycle_id: selectedCycleId ? Number(selectedCycleId) : null });
      showToast(goalForm.id ? 'Goal updated.' : 'Goal added.');
      setGoalOpen(false);
      setGoalForm({ id: null, title: '', metric_target: '', weightage: 25, progress_pct: 0 });
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to save goal', 'error');
    }
  };

  const handleUpdateProgress = async (g, nextPct) => {
    try {
      await callRpc('saveGoal', { ...g, progress_pct: nextPct, status: nextPct >= 100 ? 'completed' : 'in_progress' });
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to update goal progress', 'error');
    }
  };

  const handleSubmitSelfReview = async (e) => {
    e.preventDefault();
    if (!selectedCycleId) return showToast('No active appraisal cycle available.', 'error');
    try {
      await callRpc('submitAppraisalReview', {
        cycle_id: Number(selectedCycleId),
        employee_id: selfEmployeeId,
        stage: 'self',
        self_summary: selfSummary,
        self_rating: Number(selfRating)
      });
      showToast('Self-appraisal submitted to your reporting manager.');
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to submit self-appraisal', 'error');
    }
  };

  const myAppraisal = appraisals[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2"><Award className="w-4 h-4 text-primary" /> My Goals (OKRs) &amp; Performance Appraisal</h3>
          <p className="text-xs text-muted-foreground">Track your targets, update progress, and submit your self-evaluation</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={selectedCycleId} onChange={e => setSelectedCycleId(e.target.value)} className="h-8 text-xs w-52">
            {cycles.length === 0 ? <option value="">No Cycles Created</option> : cycles.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Button size="sm" onClick={() => { setGoalForm({ id: null, title: '', metric_target: '', weightage: 25, progress_pct: 0 }); setGoalOpen(true); }} className="text-xs gap-1"><Plus className="w-3.5 h-3.5" /> Add Goal</Button>
        </div>
      </div>

      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border"><CardTitle className="text-xs font-bold flex items-center gap-2"><Target className="w-4 h-4 text-primary" /> My Assigned Goals ({goals.length})</CardTitle></CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow><TableHead className="text-xs">Goal</TableHead><TableHead className="text-xs">Target</TableHead><TableHead className="text-xs text-right">Weight</TableHead><TableHead className="text-xs">Progress</TableHead><TableHead className="text-xs text-right">Quick Update</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {goals.length === 0 ? <TableRow><TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">No goals yet.</TableCell></TableRow> : goals.map(g => (
                <TableRow key={g.id}>
                  <TableCell className="text-xs font-bold">{g.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{g.metric_target || '—'}</TableCell>
                  <TableCell className="text-xs text-right">{g.weightage}%</TableCell>
                  <TableCell className="text-xs font-bold text-primary">{g.progress_pct}%</TableCell>
                  <TableCell className="text-right space-x-1">
                    {[25, 50, 75, 100].map(pct => (
                      <Button key={pct} variant={g.progress_pct === pct ? 'primary' : 'outline'} size="sm" onClick={() => handleUpdateProgress(g, pct)} className="h-6 px-2 text-[10px]">{pct}%</Button>
                    ))}
                    <Button variant="ghost" size="sm" onClick={() => { setGoalForm({ id: g.id, title: g.title, metric_target: g.metric_target || '', weightage: g.weightage || 25, progress_pct: g.progress_pct || 0 }); setGoalOpen(true); }} className="h-6 px-2 text-[10px]">Edit</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {selectedCycleId && (
        <Card className="bg-card border-border shadow-xs">
          <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-bold">Self-Appraisal Review</CardTitle>
            {myAppraisal && <Badge variant="outline" className="text-[10px] uppercase">{String(myAppraisal.status).replace(/_/g, ' ')}</Badge>}
          </CardHeader>
          <CardContent className="p-4 text-xs space-y-4">
            {myAppraisal?.manager_feedback && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                <div className="font-bold text-emerald-500">Manager Feedback ({myAppraisal.manager_rating}/5 · Hike: +{myAppraisal.final_hike_pct || myAppraisal.recommended_hike_pct || 0}%)</div>
                <p className="mt-1 text-foreground">{myAppraisal.manager_feedback}</p>
              </div>
            )}
            <form onSubmit={handleSubmitSelfReview} className="space-y-3">
              <div className="w-48"><label className="font-semibold">Self Rating (1 - 5)</label><Input type="number" min="1" max="5" step="0.5" value={selfRating} onChange={e => setSelfRating(Number(e.target.value))} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-semibold">Key Achievements &amp; Highlights *</label><Textarea required rows={3} value={selfSummary} onChange={e => setSelfSummary(e.target.value)} placeholder="Summarize your deliverables, site execution highlights, and milestones..." className="mt-1 text-xs" /></div>
              <div className="flex justify-end"><Button type="submit" size="sm">Submit Self-Review</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      {goalOpen && (
        <Dialog open={goalOpen} onClose={() => setGoalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">{goalForm.id ? 'Edit Goal / KRA' : 'Add Goal / KRA'}</h2>
            <form onSubmit={handleAddGoal} className="space-y-3 text-xs">
              <div><label className="font-medium">Goal Title *</label><Input required value={goalForm.title} onChange={e => setGoalForm({ ...goalForm, title: e.target.value })} className="mt-1 h-8 text-xs" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Target Metric</label><Input value={goalForm.metric_target} onChange={e => setGoalForm({ ...goalForm, metric_target: e.target.value })} className="mt-1 h-8 text-xs" /></div>
                <div><label className="font-medium">Weightage (%)</label><Input type="number" value={goalForm.weightage} onChange={e => setGoalForm({ ...goalForm, weightage: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setGoalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Save Goal</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

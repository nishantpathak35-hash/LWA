'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { Target, Plus, TrendingUp, Award, RefreshCw } from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { useConfirm } from '../../ui/ConfirmDialog';

export function HrmsPmsSection({ employees = [], callRpc, isHR, showToast }) {
  const confirmDialog = useConfirm();
  const [cycles, setCycles] = useState([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [goals, setGoals] = useState([]);
  const [appraisals, setAppraisals] = useState([]);
  const [loading, setLoading] = useState(false);

  const [cycleModalOpen, setCycleModalOpen] = useState(false);
  const [cycleForm, setCycleForm] = useState({
    title: `FY ${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, '0')} Annual Appraisal`,
    fiscal_year: `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, '0')}`,
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0]
  });

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({ employee_id: '', title: '', metric_target: '', weightage: 25, progress_pct: 0, due_date: '', assigned_by: '' });

  const [reviewModal, setReviewModal] = useState(null);
  const [reviewForm, setReviewForm] = useState({ stage: 'manager', manager_rating: 4, manager_feedback: '', recommended_hike_pct: 10, final_rating: 4, final_hike_pct: 10, hr_remarks: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const cycs = await callRpc('listAppraisalCycles', {});
      if (Array.isArray(cycs)) {
        setCycles(cycs);
        const activeId = selectedCycleId || cycs[0]?.id || '';
        if (!selectedCycleId && cycs[0]?.id) setSelectedCycleId(String(cycs[0].id));
        const [gList, aList] = await Promise.all([
          callRpc('listGoals', activeId ? { cycle_id: Number(activeId) } : {}),
          callRpc('listAppraisals', activeId ? { cycle_id: Number(activeId) } : {})
        ]);
        if (Array.isArray(gList)) setGoals(gList);
        if (Array.isArray(aList)) setAppraisals(aList);
      }
    } finally {
      setLoading(false);
    }
  }, [callRpc, selectedCycleId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateCycle = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveAppraisalCycle', cycleForm);
      showToast('Appraisal cycle created.');
      setCycleModalOpen(false);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to create appraisal cycle', 'error');
    }
  };

  const handleSaveGoal = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveGoal', { ...goalForm, cycle_id: selectedCycleId ? Number(selectedCycleId) : null });
      showToast(goalForm.id ? 'Goal/OKR updated.' : 'Goal/OKR assigned.');
      setGoalModalOpen(false);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to save goal', 'error');
    }
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    try {
      await callRpc('submitAppraisalReview', {
        cycle_id: reviewModal.cycle_id,
        employee_id: reviewModal.employee_id,
        ...reviewForm
      });
      showToast('Appraisal review recorded.');
      setReviewModal(null);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to submit review', 'error');
    }
  };

  const handleApplyIncrement = async (appraisalId) => {
    const ok = await confirmDialog({
      title: 'Apply salary increment',
      message: 'Apply approved hike % directly to this employee\'s active salary structure?',
      confirmLabel: 'Apply increment'
    });
    if (!ok) return;
    try {
      const res = await callRpc('applyAppraisalIncrement', { appraisal_id: appraisalId });
      showToast(`Applied +${res.hike_pct}% increment. New Gross: ₹${Number(res.gross_salary).toLocaleString('en-IN')}`);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to apply increment', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">Performance Management (Appraisals & OKRs)</h3>
          <p className="text-xs text-muted-foreground">Manage goal weightage, self & manager evaluations, and trigger appraisal increments into Payroll</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={selectedCycleId} onChange={e => setSelectedCycleId(e.target.value)} className="h-8 text-xs w-56">
            <option value="">All Appraisal Cycles</option>
            {cycles.map(c => <option key={c.id} value={c.id}>{c.title} ({c.status})</option>)}
          </Select>
          {isHR && (
            <Button size="sm" variant="outline" onClick={() => setCycleModalOpen(true)} className="text-xs gap-1">
              <Plus className="w-3.5 h-3.5" /> New Cycle
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => {
              setGoalForm({ id: null, employee_id: '', title: '', metric_target: '', weightage: 25, progress_pct: 0, due_date: '', assigned_by: '', status: 'in_progress' });
              setGoalModalOpen(true);
            }}
            className="text-xs gap-1"
          >
            <Target className="w-3.5 h-3.5" /> Assign Goal
          </Button>
          <Button variant="ghost" size="sm" onClick={loadData} className="h-8 px-2">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Appraisal Reviews Queue */}
      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border">
          <CardTitle className="text-xs font-bold flex items-center gap-2">
            <Award className="w-4 h-4 text-primary" /> Appraisal Review & Increment Pipeline ({appraisals.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Employee</TableHead>
                <TableHead className="text-xs">Cycle</TableHead>
                <TableHead className="text-xs text-center">Self Rating</TableHead>
                <TableHead className="text-xs text-center">Manager Rating</TableHead>
                <TableHead className="text-xs text-right">Hike %</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {appraisals.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground">No appraisal reviews submitted yet in this cycle.</TableCell></TableRow>
              ) : (
                appraisals.map(a => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="text-xs font-bold">{a.employee_name}</div>
                      <div className="text-[11px] text-muted-foreground">{a.employee_id} · {a.designation}</div>
                    </TableCell>
                    <TableCell className="text-xs">{a.cycle_title}</TableCell>
                    <TableCell className="text-xs text-center font-mono">{a.self_rating ? `${a.self_rating}/5` : '—'}</TableCell>
                    <TableCell className="text-xs text-center font-mono font-bold text-primary">{a.manager_rating ? `${a.manager_rating}/5` : '—'}</TableCell>
                    <TableCell className="text-xs text-right font-bold text-emerald-500">+{a.final_hike_pct || a.recommended_hike_pct || 0}%</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] capitalize">{String(a.status).replace(/_/g, ' ')}</Badge></TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button variant="outline" size="sm" onClick={() => {
                        setReviewModal(a);
                        setReviewForm({
                          stage: isHR && a.status === 'manager_reviewed' ? 'hr' : 'manager',
                          manager_rating: a.manager_rating || 4,
                          manager_feedback: a.manager_feedback || '',
                          recommended_hike_pct: a.recommended_hike_pct || 10,
                          final_rating: a.final_rating || a.manager_rating || 4,
                          final_hike_pct: a.final_hike_pct || a.recommended_hike_pct || 10,
                          hr_remarks: a.hr_remarks || ''
                        });
                      }} className="h-7 text-[11px]">
                        Review
                      </Button>
                      {isHR && !a.increment_applied && (a.final_hike_pct > 0 || a.recommended_hike_pct > 0) && (
                        <Button size="sm" onClick={() => handleApplyIncrement(a.id)} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                          Apply Hike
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

      {/* Goals & OKRs */}
      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border">
          <CardTitle className="text-xs font-bold flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-primary" /> Employee Goals & OKRs ({goals.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Employee</TableHead>
                <TableHead className="text-xs">Goal / KRA</TableHead>
                <TableHead className="text-xs">Target</TableHead>
                <TableHead className="text-xs">Timeline &amp; Assigned By</TableHead>
                <TableHead className="text-xs text-right">Weight</TableHead>
                <TableHead className="text-xs text-right">Progress</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {goals.length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center py-6 text-xs text-muted-foreground">No goals assigned yet.</TableCell></TableRow>
              ) : (
                goals.map(g => (
                  <TableRow key={g.id}>
                    <TableCell className="text-xs font-bold">{g.employee_name}</TableCell>
                    <TableCell className="text-xs font-medium">{g.title}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{g.metric_target || '—'}</TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono text-[11px]">{g.due_date ? `Due: ${g.due_date}` : 'No deadline'}</div>
                      <div className="text-[10px] text-muted-foreground">By: {g.assigned_by_name || g.assigned_by || 'HR'}</div>
                    </TableCell>
                    <TableCell className="text-xs text-right">{g.weightage}%</TableCell>
                    <TableCell className="text-xs text-right font-bold text-primary">{g.progress_pct}%</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] capitalize">{String(g.status).replace(/_/g, ' ')}</Badge></TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setGoalForm({
                            id: g.id,
                            employee_id: g.employee_id,
                            title: g.title || '',
                            metric_target: g.metric_target || '',
                            weightage: g.weightage ?? 25,
                            progress_pct: g.progress_pct ?? 0,
                            due_date: g.due_date || '',
                            assigned_by: g.assigned_by || '',
                            status: g.status || 'in_progress'
                          });
                          setGoalModalOpen(true);
                        }}
                        className="h-7 text-[11px]"
                      >
                        Update
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {cycleModalOpen && (
        <Dialog open={cycleModalOpen} onClose={() => setCycleModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">New Appraisal Cycle</h2>
            <form onSubmit={handleCreateCycle} className="space-y-3 text-xs">
              <div><label className="font-medium">Cycle Title *</label><Input required value={cycleForm.title} onChange={e => setCycleForm({ ...cycleForm, title: e.target.value })} className="mt-1 h-8 text-xs" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Start Date *</label><Input type="date" required value={cycleForm.start_date} onChange={e => setCycleForm({ ...cycleForm, start_date: e.target.value })} className="mt-1 h-8 text-xs" /></div>
                <div><label className="font-medium">End Date *</label><Input type="date" required value={cycleForm.end_date} onChange={e => setCycleForm({ ...cycleForm, end_date: e.target.value })} className="mt-1 h-8 text-xs" /></div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setCycleModalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Create Cycle</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {goalModalOpen && (
        <Dialog open={goalModalOpen} onClose={() => setGoalModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">{goalForm.id ? 'Update Goal / Progress' : 'Assign Goal / OKR'}</h2>
            <form onSubmit={handleSaveGoal} className="space-y-3 text-xs">
              <div>
                <label className="font-medium">Employee *</label>
                <Select required disabled={!!goalForm.id} value={goalForm.employee_id} onChange={e => setGoalForm({ ...goalForm, employee_id: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="">-- Select Employee --</option>
                  {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
                </Select>
              </div>
              <div><label className="font-medium">Goal Title *</label><Input required value={goalForm.title} onChange={e => setGoalForm({ ...goalForm, title: e.target.value })} placeholder="e.g. Zero safety incidents on site" className="mt-1 h-8 text-xs" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Target Metric</label><Input value={goalForm.metric_target} onChange={e => setGoalForm({ ...goalForm, metric_target: e.target.value })} placeholder="100% timely DPR" className="mt-1 h-8 text-xs" /></div>
                <div><label className="font-medium">Weightage (%)</label><Input type="number" min="1" max="100" value={goalForm.weightage} onChange={e => setGoalForm({ ...goalForm, weightage: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              </div>
              {goalForm.id && (
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="font-medium">Progress (%)</label><Input type="number" min="0" max="100" value={goalForm.progress_pct ?? 0} onChange={e => setGoalForm({ ...goalForm, progress_pct: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                  <div>
                    <label className="font-medium">Status</label>
                    <Select value={goalForm.status || 'in_progress'} onChange={e => setGoalForm({ ...goalForm, status: e.target.value })} className="mt-1 h-8 text-xs">
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      <option value="on_hold">On Hold</option>
                    </Select>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium">Completion Timeline</label>
                  <Input type="date" value={goalForm.due_date || ''} onChange={e => setGoalForm({ ...goalForm, due_date: e.target.value })} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <label className="font-medium">Assigned By</label>
                  <Select value={goalForm.assigned_by || ''} onChange={e => setGoalForm({ ...goalForm, assigned_by: e.target.value })} className="mt-1 h-8 text-xs">
                    <option value="">Current User (Self / HR)</option>
                    {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
                  </Select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setGoalModalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Assign Goal</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}

      {reviewModal && (
        <Dialog open={!!reviewModal} onClose={() => setReviewModal(null)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">Review Appraisal: {reviewModal.employee_name}</h2>
            <form onSubmit={handleSubmitReview} className="space-y-3 text-xs">
              {reviewModal.self_summary && (
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                  <div className="font-bold">Employee Self-Review ({reviewModal.self_rating}/5)</div>
                  <div className="text-muted-foreground mt-1">{reviewModal.self_summary}</div>
                </div>
              )}
              <div>
                <label className="font-medium">Review Stage</label>
                <Select value={reviewForm.stage} onChange={e => setReviewForm({ ...reviewForm, stage: e.target.value })} className="mt-1 h-8 text-xs">
                  <option value="manager">Manager Assessment</option>
                  {isHR && <option value="hr">HR Finalization</option>}
                </Select>
              </div>
              {reviewForm.stage === 'manager' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="font-medium">Manager Rating (1-5)</label><Input type="number" min="1" max="5" step="0.5" value={reviewForm.manager_rating} onChange={e => setReviewForm({ ...reviewForm, manager_rating: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label className="font-medium">Recommended Hike %</label><Input type="number" step="0.5" value={reviewForm.recommended_hike_pct} onChange={e => setReviewForm({ ...reviewForm, recommended_hike_pct: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                  </div>
                  <div><label className="font-medium">Manager Feedback</label><Textarea value={reviewForm.manager_feedback} onChange={e => setReviewForm({ ...reviewForm, manager_feedback: e.target.value })} className="mt-1 text-xs" /></div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="font-medium">Final Rating (1-5)</label><Input type="number" min="1" max="5" step="0.5" value={reviewForm.final_rating} onChange={e => setReviewForm({ ...reviewForm, final_rating: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                    <div><label className="font-medium">Approved Hike %</label><Input type="number" step="0.5" value={reviewForm.final_hike_pct} onChange={e => setReviewForm({ ...reviewForm, final_hike_pct: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
                  </div>
                  <div><label className="font-medium">HR Remarks</label><Textarea value={reviewForm.hr_remarks} onChange={e => setReviewForm({ ...reviewForm, hr_remarks: e.target.value })} className="mt-1 text-xs" /></div>
                </>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setReviewModal(null)}>Cancel</Button>
                <Button type="submit" size="sm">Submit Evaluation</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

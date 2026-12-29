'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import { Laptop, LifeBuoy, FileText, Network, Plus, Download, RefreshCw, Play, Shield, ChevronDown, ChevronRight, Users, Building2, LayoutGrid, List } from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import { generateHrLetterPdf } from '../../../app/lib/hrmsPdfGenerators';

export function HrmsAssetsSection({ employees = [], callRpc, isHR, showToast, selfEmployeeId = '' }) {
  const [assets, setAssets] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ id: null, asset_code: '', name: '', category: 'Laptop / IT', serial_no: '', brand_model: '', asset_value: 0, assigned_to_employee_id: '', status: 'available', condition_status: 'good' });

  const loadAssets = useCallback(async () => {
    const res = await callRpc('listHrmsAssets', selfEmployeeId ? { employee_id: selfEmployeeId } : {}).catch(() => []);
    if (Array.isArray(res)) setAssets(res);
  }, [callRpc, selfEmployeeId]);

  useEffect(() => { loadAssets(); }, [loadAssets]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      await callRpc('saveHrmsAsset', form);
      showToast('Asset saved.');
      setModalOpen(false);
      loadAssets();
    } catch (err) {
      showToast(err.message || 'Failed to save asset', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2"><Laptop className="w-4 h-4 text-primary" /> {selfEmployeeId ? 'My Assigned Company Assets' : 'Company Assets & Equipment Inventory'}</h3>
          <p className="text-xs text-muted-foreground">Track laptops, mobiles, safety PPE kits, ID cards, and asset clearance during exit</p>
        </div>
        {isHR && !selfEmployeeId && (
          <Button size="sm" onClick={() => { setForm({ id: null, asset_code: `AST-${Math.floor(10000 + Math.random() * 90000)}`, name: '', category: 'Laptop / IT', serial_no: '', brand_model: '', asset_value: 0, assigned_to_employee_id: '', status: 'available', condition_status: 'good' }); setModalOpen(true); }} className="text-xs gap-1">
            <Plus className="w-3.5 h-3.5" /> Add Asset
          </Button>
        )}
      </div>

      <Card className="bg-card border-border shadow-xs">
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Asset Code &amp; Name</TableHead>
                <TableHead className="text-xs">Category / Serial</TableHead>
                {!selfEmployeeId && <TableHead className="text-xs">Assigned Employee</TableHead>}
                <TableHead className="text-xs">Issued Date</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                {isHR && !selfEmployeeId && <TableHead className="text-xs text-right">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {assets.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">No assets recorded yet.</TableCell></TableRow>
              ) : (
                assets.map(a => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="text-xs font-bold">{a.name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{a.asset_code}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs">{a.category}</div>
                      <div className="text-[10px] text-muted-foreground font-mono">{a.serial_no || a.brand_model || '—'}</div>
                    </TableCell>
                    {!selfEmployeeId && <TableCell className="text-xs font-medium">{a.employee_name || 'Unassigned Stock'}</TableCell>}
                    <TableCell className="text-xs font-mono">{a.assigned_date || '—'}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] uppercase">{a.status}</Badge></TableCell>
                    {isHR && !selfEmployeeId && (
                      <TableCell className="text-right space-x-1">
                        {a.status === 'assigned' && a.assigned_to_employee_id && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                              try {
                                await callRpc('saveHrmsAsset', {
                                  ...a,
                                  assigned_to_employee_id: '',
                                  status: 'available'
                                });
                                showToast(`${a.asset_code} marked available.`);
                                loadAssets();
                              } catch (err) {
                                showToast(err.message || 'Failed to return asset', 'error');
                              }
                            }}
                            className="h-7 text-[11px] text-amber-500 border-amber-500/30"
                          >
                            Return
                          </Button>
                        )}
                        <Button variant="outline" size="sm" onClick={() => { setForm({ ...a, assigned_to_employee_id: a.assigned_to_employee_id || '' }); setModalOpen(true); }} className="h-7 text-[11px]">Manage</Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {modalOpen && (
        <Dialog open={modalOpen} onClose={() => setModalOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">{form.id ? 'Update Asset' : 'Add Company Asset'}</h2>
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Asset Code *</label><Input required value={form.asset_code} onChange={e => setForm({ ...form, asset_code: e.target.value })} className="mt-1 h-8 text-xs font-mono" /></div>
                <div><label className="font-medium">Category</label><Select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="mt-1 h-8 text-xs"><option>Laptop / IT</option><option>Mobile / SIM</option><option>Safety PPE Kit</option><option>Site Tool / Tablet</option><option>Access Card / Keys</option></Select></div>
              </div>
              <div><label className="font-medium">Asset Name *</label><Input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="MacBook Air / Dell Latitude" className="mt-1 h-8 text-xs" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Serial / IMEI</label><Input value={form.serial_no || ''} onChange={e => setForm({ ...form, serial_no: e.target.value })} className="mt-1 h-8 text-xs" /></div>
                <div><label className="font-medium">Value (₹)</label><Input type="number" value={form.asset_value || 0} onChange={e => setForm({ ...form, asset_value: Number(e.target.value) })} className="mt-1 h-8 text-xs" /></div>
              </div>
              <div>
                <label className="font-medium">Allocate to Employee</label>
                <Select value={form.assigned_to_employee_id || ''} onChange={e => setForm({ ...form, assigned_to_employee_id: e.target.value, status: e.target.value ? 'assigned' : 'available' })} className="mt-1 h-8 text-xs">
                  <option value="">-- In Stock (Unassigned) --</option>
                  {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
                </Select>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Save Asset</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function HrmsHelpdeskSection({ callRpc, isHR, showToast, selfEmployeeId = '' }) {
  const [tickets, setTickets] = useState([]);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({ category: 'Payroll & Tax', priority: 'medium', subject: '', description: '' });
  const [resolveModal, setResolveModal] = useState(null);

  const loadTickets = useCallback(async () => {
    const res = await callRpc('listHelpdeskTickets', {}).catch(() => []);
    if (Array.isArray(res)) setTickets(res);
  }, [callRpc]);

  useEffect(() => { loadTickets(); }, [loadTickets]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await callRpc('createHelpdeskTicket', { ...form, employee_id: selfEmployeeId || undefined });
      showToast('Helpdesk ticket raised.');
      setNewOpen(false);
      setForm({ category: 'Payroll & Tax', priority: 'medium', subject: '', description: '' });
      loadTickets();
    } catch (err) {
      showToast(err.message || 'Failed to raise ticket', 'error');
    }
  };

  const handleUpdate = (ticketId, status) => {
    setResolveModal({ ticketId, status, notes: '', submitting: false });
  };

  const handleConfirmTicketUpdate = async (e) => {
    e.preventDefault();
    if (!resolveModal) return;
    setResolveModal(prev => ({ ...prev, submitting: true }));
    try {
      await callRpc('updateHelpdeskTicket', { ticket_id: resolveModal.ticketId, status: resolveModal.status, resolution_notes: resolveModal.notes });
      showToast(`Ticket marked ${resolveModal.status.replace('_', ' ')}.`);
      setResolveModal(null);
      loadTickets();
    } catch (err) {
      showToast(err.message || 'Failed to update ticket', 'error');
      setResolveModal(prev => prev ? { ...prev, submitting: false } : null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2"><LifeBuoy className="w-4 h-4 text-primary" /> HR Helpdesk &amp; Support Tickets</h3>
          <p className="text-xs text-muted-foreground">Raise payroll, tax, attendance, IT/asset, or policy queries directly with HR</p>
        </div>
        <Button size="sm" onClick={() => setNewOpen(true)} className="text-xs gap-1"><Plus className="w-3.5 h-3.5" /> Raise Ticket</Button>
      </div>

      <Card className="bg-card border-border shadow-xs">
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Ticket #</TableHead>
                {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                <TableHead className="text-xs">Category &amp; Subject</TableHead>
                <TableHead className="text-xs">Priority</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs">HR Resolution</TableHead>
                {isHR && !selfEmployeeId && <TableHead className="text-xs text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tickets.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">No HR tickets open.</TableCell></TableRow>
              ) : (
                tickets.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="text-xs font-mono font-bold text-primary">{t.ticket_no}</TableCell>
                    {!selfEmployeeId && <TableCell className="text-xs font-medium">{t.employee_name}</TableCell>}
                    <TableCell>
                      <div className="text-xs font-semibold">{t.subject}</div>
                      <div className="text-[11px] text-muted-foreground">{t.category}</div>
                    </TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] uppercase">{t.priority}</Badge></TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px] uppercase">{String(t.status).replace(/_/g, ' ')}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{t.resolution_notes || '—'}</TableCell>
                    {isHR && !selfEmployeeId && (
                      <TableCell className="text-right space-x-1">
                        {t.status === 'open' && (
                          <Button variant="outline" size="sm" onClick={() => handleUpdate(t.id, 'in_progress')} className="h-7 text-[11px]">Start</Button>
                        )}
                        {t.status !== 'resolved' && t.status !== 'closed' && (
                          <Button size="sm" onClick={() => handleUpdate(t.id, 'resolved')} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">Resolve</Button>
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

      {newOpen && (
        <Dialog open={newOpen} onClose={() => setNewOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl space-y-4">
            <h2 className="text-base font-bold">Raise HR Support Ticket</h2>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-medium">Category</label><Select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="mt-1 h-8 text-xs"><option>Payroll & Tax</option><option>Attendance & Leave</option><option>Asset / IT Support</option><option>HR Letters & Docs</option><option>Policy Clarification</option></Select></div>
                <div><label className="font-medium">Priority</label><Select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })} className="mt-1 h-8 text-xs"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></Select></div>
              </div>
              <div><label className="font-medium">Subject *</label><Input required value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} className="mt-1 h-8 text-xs" /></div>
              <div><label className="font-medium">Details *</label><Textarea required rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="mt-1 text-xs" /></div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setNewOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm">Submit Ticket</Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
      {resolveModal && (
        <Dialog open={!!resolveModal} onClose={() => setResolveModal(null)} title={`Update Helpdesk Ticket (${resolveModal.status.replace('_', ' ')})`} maxWidth="max-w-md">
          <form onSubmit={handleConfirmTicketUpdate} className="space-y-3 text-xs">
            <div>
              <label className="font-medium block mb-1">Resolution / HR Notes</label>
              <Textarea
                rows={3}
                value={resolveModal.notes}
                onChange={(e) => setResolveModal(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Enter resolution details for the employee..."
                required
                className="text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setResolveModal(null)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={resolveModal.submitting}>
                {resolveModal.submitting ? 'Updating...' : 'Save Resolution'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

export function HrmsLettersSection({ employees = [], callRpc, isHR, showToast, companyDetails, selfEmployeeId = '' }) {
  const [letters, setLetters] = useState([]);
  const [empId, setEmpId] = useState('');
  const [letterType, setLetterType] = useState('appointment');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split('T')[0]);

  const loadLetters = useCallback(async () => {
    const res = await callRpc('listGeneratedLetters', selfEmployeeId ? { employee_id: selfEmployeeId } : {}).catch(() => []);
    if (Array.isArray(res)) setLetters(res);
  }, [callRpc, selfEmployeeId]);

  useEffect(() => { loadLetters(); }, [loadLetters]);

  const handleGenerate = async () => {
    if (!empId) return showToast('Please select an employee.', 'error');
    try {
      const res = await callRpc('recordGeneratedLetter', { employee_id: empId, letter_type: letterType, effective_date: effectiveDate });
      showToast(`${res.title} (${res.reference_no}) issued.`);
      generateHrLetterPdf({
        letterType,
        referenceNo: res.reference_no,
        effectiveDate,
        employee: res.employee,
        salaryStructure: res.salaryStructure,
        companyDetails
      });
      loadLetters();
    } catch (err) {
      showToast(err.message || 'Failed to generate HR letter', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {isHR && !selfEmployeeId && (
        <Card className="bg-card border-border shadow-xs">
          <CardHeader className="p-4 border-b border-border"><CardTitle className="text-xs font-bold flex items-center gap-2"><FileText className="w-4 h-4 text-primary" /> Generate Official HR Letter (PDF)</CardTitle></CardHeader>
          <CardContent className="p-4 flex flex-wrap items-end gap-3 text-xs">
            <div className="w-60">
              <label className="font-semibold">Employee</label>
              <Select value={empId} onChange={e => setEmpId(e.target.value)} className="mt-1 h-8 text-xs">
                <option value="">-- Select Employee --</option>
                {employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>)}
              </Select>
            </div>
            <div className="w-52">
              <label className="font-semibold">Letter Template</label>
              <Select value={letterType} onChange={e => setLetterType(e.target.value)} className="mt-1 h-8 text-xs">
                <option value="appointment">Appointment Letter (with CTC)</option>
                <option value="confirmation">Probation Confirmation</option>
                <option value="increment">Salary Increment Letter</option>
                <option value="relieving">Experience &amp; Relieving Letter</option>
              </Select>
            </div>
            <div><label className="font-semibold">Effective Date</label><Input type="date" value={effectiveDate} onChange={e => setEffectiveDate(e.target.value)} className="mt-1 h-8 text-xs" /></div>
            <Button size="sm" onClick={handleGenerate} className="h-8 text-xs gap-1.5"><Download className="w-3.5 h-3.5" /> Issue &amp; Download PDF</Button>
          </CardContent>
        </Card>
      )}

      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border"><CardTitle className="text-xs font-bold">Issued Official HR Letters ({letters.length})</CardTitle></CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Ref No</TableHead>
                {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                <TableHead className="text-xs">Letter Title</TableHead>
                <TableHead className="text-xs">Effective Date</TableHead>
                <TableHead className="text-xs text-right">PDF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {letters.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-center py-6 text-xs text-muted-foreground">No official letters issued yet.</TableCell></TableRow>
              ) : (
                letters.map(l => (
                  <TableRow key={l.id}>
                    <TableCell className="text-xs font-mono font-semibold">{l.reference_no}</TableCell>
                    {!selfEmployeeId && <TableCell className="text-xs font-bold">{l.employee_name}</TableCell>}
                    <TableCell className="text-xs">{l.title}</TableCell>
                    <TableCell className="text-xs font-mono">{l.effective_date}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" onClick={() => generateHrLetterPdf({
                        letterType: l.letter_type,
                        referenceNo: l.reference_no,
                        effectiveDate: l.effective_date,
                        employee: { name: l.employee_name, employee_id: l.employee_id, designation: l.designation, department: l.department, joining_date: l.joining_date, confirmation_date: l.confirmation_date, exit_date: l.exit_date },
                        salaryStructure: l.gross_salary ? l : null,
                        companyDetails
                      })} className="h-7 text-xs gap-1"><Download className="w-3.5 h-3.5" /> PDF</Button>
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
}

const DEPT_COLORS = [
  'border-t-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  'border-t-primary bg-primary/10 text-primary',
  'border-t-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  'border-t-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  'border-t-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400',
  'border-t-cyan-500 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
];

function getDeptStyle(dept = '') {
  let hash = 0;
  for (let i = 0; i < dept.length; i++) hash = (hash * 31 + dept.charCodeAt(i)) >>> 0;
  return DEPT_COLORS[hash % DEPT_COLORS.length];
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function HrmsOrgChartSection({ callRpc }) {
  const [nodes, setNodes] = useState([]);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [viewMode, setViewMode] = useState('tree'); // 'tree' | 'list'
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());

  useEffect(() => {
    callRpc('getOrgChartData', {}).then(res => { if (Array.isArray(res)) setNodes(res); }).catch(() => {});
  }, [callRpc]);

  const { roots, childrenByManagerEmail, managerNameByEmail, departments, managerCount } = useMemo(() => {
    const emailSet = new Set(nodes.flatMap(n => [n.email?.toLowerCase(), n.user_email?.toLowerCase()].filter(Boolean)));
    const nameMap = new Map();
    const deptSet = new Set();
    nodes.forEach(n => {
      if (n.email) nameMap.set(n.email.trim().toLowerCase(), n.name);
      if (n.user_email) nameMap.set(n.user_email.trim().toLowerCase(), n.name);
      if (n.department) deptSet.add(n.department);
    });
    const map = new Map();
    const rts = [];
    nodes.forEach(n => {
      const mgr = (n.reporting_manager || '').trim().toLowerCase();
      const selfEmail = (n.email || n.user_email || '').trim().toLowerCase();
      if (!mgr || mgr === selfEmail || !emailSet.has(mgr)) {
        rts.push(n);
      } else {
        if (!map.has(mgr)) map.set(mgr, []);
        map.get(mgr).push(n);
      }
    });
    const getKidCount = (n) => {
      const k1 = (n.email || '').trim().toLowerCase();
      const k2 = (n.user_email || '').trim().toLowerCase();
      return (k1 ? (map.get(k1)?.length || 0) : 0) + (k2 && k2 !== k1 ? (map.get(k2)?.length || 0) : 0);
    };
    rts.sort((a, b) => getKidCount(b) - getKidCount(a) || String(a.name).localeCompare(String(b.name)));
    return {
      roots: rts,
      childrenByManagerEmail: map,
      managerNameByEmail: nameMap,
      departments: Array.from(deptSet).sort(),
      managerCount: map.size
    };
  }, [nodes]);

  const getKids = useCallback((node) => {
    const key1 = (node.email || '').trim().toLowerCase();
    const key2 = (node.user_email || '').trim().toLowerCase();
    const list = [
      ...(key1 ? (childrenByManagerEmail.get(key1) || []) : []),
      ...(key2 && key2 !== key1 ? (childrenByManagerEmail.get(key2) || []) : [])
    ];
    return deptFilter === 'all' ? list : list.filter(k => k.department === deptFilter);
  }, [childrenByManagerEmail, deptFilter]);

  const toggleCollapse = (empId) => {
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(empId)) next.delete(empId);
      else next.add(empId);
      return next;
    });
  };

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nodes.filter(n => {
      if (deptFilter !== 'all' && n.department !== deptFilter) return false;
      if (!q) return viewMode === 'list';
      return (
        n.name?.toLowerCase().includes(q) ||
        n.employee_id?.toLowerCase().includes(q) ||
        n.department?.toLowerCase().includes(q) ||
        n.designation?.toLowerCase().includes(q)
      );
    });
  }, [nodes, search, deptFilter, viewMode]);

  const visibleRoots = useMemo(() => {
    if (deptFilter === 'all') return roots;
    const hasMatchingDescendant = (n, seen = new Set()) => {
      if (seen.has(n.employee_id)) return false;
      seen.add(n.employee_id);
      if (n.department === deptFilter) return true;
      const k1 = (n.email || '').trim().toLowerCase();
      const k2 = (n.user_email || '').trim().toLowerCase();
      const allKids = [...(k1 ? (childrenByManagerEmail.get(k1) || []) : []), ...(k2 && k2 !== k1 ? (childrenByManagerEmail.get(k2) || []) : [])];
      return allKids.some(k => hasMatchingDescendant(k, seen));
    };
    return roots.filter(r => hasMatchingDescendant(r));
  }, [roots, deptFilter, childrenByManagerEmail]);

  const renderTreeNode = (node, depth = 0, visited = new Set()) => {
    if (visited.has(node.employee_id) || depth > 6) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(node.employee_id);
    const kids = getKids(node);
    const isCollapsed = collapsedIds.has(node.employee_id);
    const deptStyle = getDeptStyle(node.department || 'Operations');
    const borderColor = deptStyle.split(' ')[0];
    const badgeTint = deptStyle.split(' ').slice(1).join(' ');

    return (
      <div key={node.employee_id} className="flex flex-col items-center">
        {/* Employee Node Card */}
        <div className={cn(
          'relative w-56 rounded-xl bg-card border border-border border-t-[3px] shadow-sm hover:shadow-md transition-all p-3 text-left',
          borderColor
        )}>
          <div className="flex items-start gap-2.5">
            <div className={cn('w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ring-1 ring-border/60', badgeTint)}>
              {getInitials(node.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-foreground truncate" title={node.name}>{node.name}</div>
              <div className="text-[11px] text-muted-foreground truncate" title={node.designation}>{node.designation || 'Staff'}</div>
              <div className="mt-1 flex items-center gap-1 flex-wrap">
                <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{node.employee_id}</span>
                {node.department && (
                  <span className={cn('text-[9px] font-medium px-1.5 py-0.5 rounded truncate max-w-[110px]', badgeTint)} title={node.department}>
                    {node.department}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between gap-1 text-[10px]">
            <span className="text-muted-foreground truncate">{node.primary_project || 'HQ / General'}</span>
            {kids.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleCollapse(node.employee_id)}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold hover:bg-primary/20 transition-colors shrink-0"
              >
                {isCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {kids.length}
              </button>
            ) : (
              <span className={cn('text-[9px] uppercase font-semibold px-1.5 py-0.5 rounded', node.status === 'active' ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' : 'text-amber-600 bg-amber-500/10')}>
                {node.status}
              </span>
            )}
          </div>
        </div>

        {/* Tree Connectors & Children */}
        {kids.length > 0 && !isCollapsed && (
          <div className="flex flex-col items-center">
            <div className="w-[2px] h-5 bg-slate-300 dark:bg-slate-600" />
            <div className="relative flex items-start justify-center">
              {kids.map((kid, idx) => (
                <div key={kid.employee_id} className="relative flex flex-col items-center px-2.5">
                  {/* Seamless Horizontal Connector Bar */}
                  {kids.length > 1 && (
                    <div
                      className={cn(
                        'absolute top-0 h-[2px] bg-slate-300 dark:bg-slate-600',
                        idx === 0 ? 'left-1/2 right-0' : idx === kids.length - 1 ? 'left-0 right-1/2' : 'left-0 right-0'
                      )}
                    />
                  )}
                  <div className="w-[2px] h-5 bg-slate-300 dark:bg-slate-600" />
                  {renderTreeNode(kid, depth + 1, nextVisited)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Network className="w-4 h-4 text-primary" /> Organization Reporting Hierarchy
          </h3>
          <p className="text-xs text-muted-foreground">Interactive reporting tree built from employee manager assignments</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={cn('inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors', viewMode === 'tree' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Tree
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn('inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors', viewMode === 'list' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
            >
              <List className="w-3.5 h-3.5" /> Directory
            </button>
          </div>
          <Select value={deptFilter} onChange={e => setDeptFilter(e.target.value)} className="h-8 text-xs w-44">
            <option value="all">All Departments</option>
            {departments.map(d => <option key={d} value={d}>{d}</option>)}
          </Select>
          <Input placeholder="Search name, ID, role..." value={search} onChange={e => setSearch(e.target.value)} className="h-8 text-xs w-52" />
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="p-2.5 rounded-xl bg-card border border-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center"><Users className="w-4 h-4" /></div>
          <div><div className="text-[10px] text-muted-foreground uppercase font-semibold">Active Staff</div><div className="text-sm font-bold">{nodes.length}</div></div>
        </div>
        <div className="p-2.5 rounded-xl bg-card border border-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center"><Network className="w-4 h-4" /></div>
          <div><div className="text-[10px] text-muted-foreground uppercase font-semibold">Reporting Leads</div><div className="text-sm font-bold">{managerCount}</div></div>
        </div>
        <div className="p-2.5 rounded-xl bg-card border border-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center"><Building2 className="w-4 h-4" /></div>
          <div><div className="text-[10px] text-muted-foreground uppercase font-semibold">Departments</div><div className="text-sm font-bold">{departments.length}</div></div>
        </div>
      </div>

      {/* Chart / Directory Body */}
      {search.trim() || viewMode === 'list' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredNodes.length === 0 ? (
            <p className="text-xs text-muted-foreground col-span-full py-6 text-center">No matching employees found.</p>
          ) : (
            filteredNodes.map(n => {
              const deptStyle = getDeptStyle(n.department || 'Operations');
              const borderColor = deptStyle.split(' ')[0];
              const badgeTint = deptStyle.split(' ').slice(1).join(' ');
              const mgrKey = (n.reporting_manager || '').trim().toLowerCase();
              const mgrLabel = mgrKey ? (managerNameByEmail.get(mgrKey) || n.reporting_manager) : null;
              return (
                <div key={n.employee_id} className={cn('p-3.5 rounded-xl bg-card border border-border border-t-[3px] shadow-xs flex items-start gap-3', borderColor)}>
                  <div className={cn('w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0', badgeTint)}>
                    {getInitials(n.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-xs font-bold text-foreground truncate">{n.name}</div>
                      <span className="font-mono text-[10px] text-muted-foreground">{n.employee_id}</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">{n.designation || 'Staff'} · {n.department}</div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">{n.primary_project || 'HQ / General'}</div>
                    {mgrLabel && <div className="text-[10px] text-primary mt-1 font-medium truncate">Reports to: {mgrLabel}</div>}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : visibleRoots.length === 0 ? (
        <p className="text-xs text-muted-foreground py-8 text-center">No organization records yet.</p>
      ) : (
        <div className="space-y-5">
          {visibleRoots.filter(r => getKids(r).length > 0).map(r => (
            <div key={r.employee_id} className="rounded-xl border border-border bg-muted/20 p-6 overflow-x-auto">
              <div className="w-max mx-auto">
                {renderTreeNode(r, 0)}
              </div>
            </div>
          ))}
          {visibleRoots.filter(r => getKids(r).length === 0).length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Independent / Unassigned Reporting Staff ({visibleRoots.filter(r => getKids(r).length === 0).length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {visibleRoots.filter(r => getKids(r).length === 0).map(n => {
                  const deptStyle = getDeptStyle(n.department || 'Operations');
                  const borderColor = deptStyle.split(' ')[0];
                  const badgeTint = deptStyle.split(' ').slice(1).join(' ');
                  return (
                    <div key={n.employee_id} className={cn('p-3.5 rounded-xl bg-card border border-border border-t-[3px] shadow-xs flex items-start gap-3', borderColor)}>
                      <div className={cn('w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0', badgeTint)}>
                        {getInitials(n.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <div className="text-xs font-bold text-foreground truncate">{n.name}</div>
                          <span className="font-mono text-[10px] text-muted-foreground">{n.employee_id}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">{n.designation || 'Staff'} · {n.department}</div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{n.primary_project || 'HQ / General'}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function HrmsLeaveAutomationSection({ callRpc, isHR, showToast }) {
  const [chains, setChains] = useState([]);
  const [logs, setLogs] = useState([]);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());

  const loadData = useCallback(async () => {
    const [ch, lg] = await Promise.all([
      callRpc('getApprovalChains', {}).catch(() => []),
      isHR ? callRpc('getLeaveAccrualLogs', { limit: 25 }).catch(() => []) : Promise.resolve([])
    ]);
    if (Array.isArray(ch)) setChains(ch);
    if (Array.isArray(lg)) setLogs(lg);
  }, [callRpc, isHR]);

  useEffect(() => { loadData(); }, [loadData]);

  const getChain = (entityType) => chains.find(c => c.entity_type === entityType) || { entity_type: entityType, requires_l2: 0, min_days_for_l2: 2, min_amount_for_l2: 5000 };

  const handleToggleChain = async (entityType, requiresL2, minVal) => {
    try {
      await callRpc('saveApprovalChain', {
        entity_type: entityType,
        requires_l2: requiresL2,
        min_days_for_l2: entityType === 'leave' ? minVal : 0,
        min_amount_for_l2: entityType === 'expense' ? minVal : 0
      });
      showToast(`Updated ${entityType} multi-level approval rule.`);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to update approval chain', 'error');
    }
  };

  const handleRunAccrual = async (mode) => {
    try {
      const res = await callRpc('runLeaveAccrual', { month, year, mode });
      showToast(`${mode === 'monthly_accrual' ? 'Monthly Accrual' : 'Year-End Carry Forward'} complete: ${res.creditedCount} credited, ${res.skippedCount} skipped.`);
      loadData();
    } catch (err) {
      showToast(err.message || 'Failed to run leave accrual', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border"><CardTitle className="text-xs font-bold flex items-center gap-2"><Shield className="w-4 h-4 text-primary" /> Multi-Level Approval Workflow Rules (L1 Manager → L2 HR)</CardTitle></CardHeader>
        <CardContent className="p-4 space-y-3 text-xs">
          {['leave', 'expense'].map(et => {
            const c = getChain(et);
            const activeL2 = Boolean(c.requires_l2);
            return (
              <div key={et} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-muted/30 border border-border">
                <div>
                  <div className="font-bold capitalize">{et} Multi-Level Approval</div>
                  <div className="text-[11px] text-muted-foreground">
                    {activeL2 ? `L1 Reporting Manager → L2 HR/Admin (${et === 'leave' ? `>= ${c.min_days_for_l2 || 0} days` : `>= ₹${c.min_amount_for_l2 || 0}`})` : 'Single-step approval (Reporting Manager OR HR)'}
                  </div>
                </div>
                {isHR && (
                  <Button variant={activeL2 ? 'outline' : 'primary'} size="sm" onClick={() => handleToggleChain(et, !activeL2, et === 'leave' ? (c.min_days_for_l2 || 2) : (c.min_amount_for_l2 || 5000))} className="h-7 text-xs">
                    {activeL2 ? 'Switch to 1-Level' : 'Enable L1 → L2 Chain'}
                  </Button>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border flex flex-wrap flex-row items-center justify-between gap-2">
          <CardTitle className="text-xs font-bold">Leave Monthly Accrual &amp; Year-End Carry-Forward Engine</CardTitle>
          {isHR && (
            <div className="flex items-center gap-2">
              <Select value={month} onChange={e => setMonth(Number(e.target.value))} className="h-8 text-xs w-28">
                {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2026, i).toLocaleString('en-US', { month: 'short' })}</option>)}
              </Select>
              <Input type="number" value={year} onChange={e => setYear(Number(e.target.value))} className="h-8 text-xs w-20" />
              <Button size="sm" onClick={() => handleRunAccrual('monthly_accrual')} className="h-8 text-xs gap-1"><Play className="w-3 h-3" /> Credit Monthly Quota</Button>
              <Button size="sm" variant="outline" onClick={() => handleRunAccrual('year_end_carryforward')} className="h-8 text-xs">Year-End Carry Forward</Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto max-h-60 overflow-y-auto">
          <Table>
            <TableHeader><TableRow><TableHead className="text-xs">Employee</TableHead><TableHead className="text-xs">Type</TableHead><TableHead className="text-xs">Period</TableHead><TableHead className="text-xs text-right">Days Credited</TableHead></TableRow></TableHeader>
            <TableBody>
              {logs.length === 0 ? <TableRow><TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">No leave accrual runs logged yet.</TableCell></TableRow> : logs.map(l => (
                <TableRow key={l.id}>
                  <TableCell className="text-xs font-medium">{l.employee_name || l.employee_id}</TableCell>
                  <TableCell className="text-xs">{l.leave_type_code} ({l.accrual_type})</TableCell>
                  <TableCell className="text-xs font-mono">{l.month}/{l.year}</TableCell>
                  <TableCell className="text-xs text-right font-bold text-emerald-500">+{l.days_credited}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

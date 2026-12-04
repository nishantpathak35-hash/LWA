'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../../ui/core';
import {
  FileText, Upload, Download, CheckCircle2, XCircle, Trash2,
  ClipboardCheck, UserCheck, AlertCircle, Search, RefreshCw, Eye
} from 'lucide-react';
import { cn } from '../../../app/lib/utils';

export const DOC_CATEGORIES = [
  { value: 'aadhaar', label: 'Aadhaar Card' },
  { value: 'pan', label: 'PAN Card' },
  { value: 'address_proof', label: 'Address Proof' },
  { value: 'education', label: 'Educational Certificate' },
  { value: 'experience', label: 'Experience / Relieving Letter' },
  { value: 'appointment_letter', label: 'Appointment Letter' },
  { value: 'bank_proof', label: 'Bank Proof / Cancelled Cheque' },
  { value: 'resume', label: 'Resume / CV' },
  { value: 'police_verification', label: 'Police Verification' },
  { value: 'other', label: 'Other Employment Document' }
];

export async function previewProtectedFile(fileUrl) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('lx_auth_token') : '';
  const url = fileUrl.includes('?') ? `${fileUrl}&disposition=inline` : `${fileUrl}?disposition=inline`;
  const res = await fetch(url, { headers: token ? { 'x-lwa-token': token } : {} });
  if (!res.ok) throw new Error(`Unable to open supporting document (${res.status})`);
  const blob = await res.blob();
  const mimeType = res.headers.get('content-type') || blob.type || 'application/octet-stream';
  const blobUrl = URL.createObjectURL(blob);
  return { blobUrl, mimeType };
}

export async function downloadProtectedFile(fileUrl, fallbackName = 'document') {
  const token = typeof window !== 'undefined' ? localStorage.getItem('lx_auth_token') : '';
  const url = fileUrl.includes('?') ? `${fileUrl}&disposition=attachment` : `${fileUrl}?disposition=attachment`;
  const res = await fetch(url, { headers: token ? { 'x-lwa-token': token } : {} });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export function HrmsDocumentsSection({ employees = [], callRpc, isHR, showToast, selfEmployeeId = null }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [empFilter, setEmpFilter] = useState(selfEmployeeId || 'all');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    employee_id: selfEmployeeId || '',
    doc_type: 'aadhaar',
    title: '',
    expiry_date: '',
    notes: '',
    file: null
  });

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await callRpc('listEmployeeDocuments', {
        employee_id: selfEmployeeId || empFilter,
        doc_type: catFilter,
        verification_status: statusFilter
      });
      if (Array.isArray(res)) setDocs(res);
    } catch (err) {
      console.error('Failed to load documents:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, selfEmployeeId, empFilter, catFilter, statusFilter]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleFileSubmit = async (e) => {
    e.preventDefault();
    const targetEmp = selfEmployeeId || form.employee_id;
    if (!targetEmp) {
      alert('Please select an employee');
      return;
    }
    if (!form.file) {
      alert('Please choose a PDF, JPG, JPEG, or PNG file');
      return;
    }
    if (form.file.size > 3.5 * 1024 * 1024) {
      alert('File exceeds 3.5MB limit');
      return;
    }

    setUploading(true);
    try {
      const base64Data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = ev => resolve(String(ev.target.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(form.file);
      });

      await callRpc('uploadEmployeeDocument', {
        employee_id: targetEmp,
        doc_type: form.doc_type,
        title: form.title.trim() || form.file.name,
        expiry_date: form.expiry_date || null,
        notes: form.notes,
        fileName: form.file.name,
        fileType: form.file.type,
        fileSize: form.file.size,
        fileData: base64Data
      });
      showToast('Employee document uploaded securely.');
      setUploadOpen(false);
      setForm({ employee_id: selfEmployeeId || '', doc_type: 'aadhaar', title: '', expiry_date: '', notes: '', file: null });
      await loadDocs();
    } catch (err) {
      alert(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleVerify = async (docId, status) => {
    try {
      await callRpc('verifyEmployeeDocument', { document_id: docId, status });
      showToast(`Document marked as ${status}.`);
      await loadDocs();
    } catch (err) {
      alert(err.message || 'Verification failed');
    }
  };

  const handleDelete = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"?`)) return;
    try {
      await callRpc('deleteEmployeeDocument', { document_id: doc.id });
      showToast('Document deleted.');
      await loadDocs();
    } catch (err) {
      alert(err.message || 'Delete failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">Employee Statutory & Onboarding Documents</h3>
          <p className="text-xs text-muted-foreground">
            Upload, verify and download Aadhaar, PAN, Address Proof, Educational, Experience & Appointment documents (PDF, JPG, PNG)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadDocs} className="text-xs gap-1.5">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} /> Refresh
          </Button>
          <Button size="sm" onClick={() => setUploadOpen(true)} className="text-xs gap-1.5">
            <Upload className="w-3.5 h-3.5" /> Upload Document
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="p-3.5 rounded-xl border border-border bg-card flex flex-wrap items-center gap-2.5">
        {!selfEmployeeId && (
          <Select value={empFilter} onChange={e => setEmpFilter(e.target.value)} className="h-8 text-xs w-52">
            <option value="all">All Employees</option>
            {employees.map(e => (
              <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>
            ))}
          </Select>
        )}
        <Select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="h-8 text-xs w-48">
          <option value="all">All Categories</option>
          {DOC_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
        <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="h-8 text-xs w-40">
          <option value="all">All Statuses</option>
          <option value="pending">Pending Verification</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
        </Select>
      </div>

      <Card className="bg-card border-border shadow-xs">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {!selfEmployeeId && <TableHead className="text-xs">Employee</TableHead>}
                <TableHead className="text-xs">Category</TableHead>
                <TableHead className="text-xs">Document Title</TableHead>
                <TableHead className="text-xs">Uploaded On</TableHead>
                <TableHead className="text-xs">Verification</TableHead>
                <TableHead className="text-xs text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {docs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={selfEmployeeId ? 5 : 6} className="text-center py-8 text-xs text-muted-foreground">
                    {loading ? 'Loading documents...' : 'No employee documents uploaded yet.'}
                  </TableCell>
                </TableRow>
              ) : (
                docs.map(doc => {
                  const catLabel = DOC_CATEGORIES.find(c => c.value === doc.doc_type)?.label || doc.doc_type;
                  return (
                    <TableRow key={doc.id}>
                      {!selfEmployeeId && (
                        <TableCell>
                          <div className="text-xs font-bold text-foreground">{doc.employee_name || doc.employee_id}</div>
                          <div className="text-[11px] text-muted-foreground font-mono">{doc.employee_id}</div>
                        </TableCell>
                      )}
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-semibold">{catLabel}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-foreground">{doc.title}</div>
                        {doc.file_name && <div className="text-[10px] text-muted-foreground">{doc.file_name}</div>}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {doc.created_at ? new Date(doc.created_at).toLocaleDateString('en-IN') : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn(
                          'text-[10px] font-bold capitalize',
                          doc.verification_status === 'verified' ? 'text-emerald-500 border-emerald-500/30' :
                          doc.verification_status === 'rejected' ? 'text-rose-500 border-rose-500/30' :
                          'text-amber-500 border-amber-500/30'
                        )}>
                          {doc.verification_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => downloadProtectedFile(doc.file_url, doc.file_name || doc.title).catch(e => alert(e.message))}
                            className="h-7 px-2 text-xs text-blue-500"
                            title="Download Document"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                          {isHR && doc.verification_status !== 'verified' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleVerify(doc.id, 'verified')}
                              className="h-7 px-2 text-[11px] text-emerald-500 border-emerald-500/30"
                            >
                              Verify
                            </Button>
                          )}
                          {isHR && doc.verification_status !== 'rejected' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleVerify(doc.id, 'rejected')}
                              className="h-7 px-2 text-[11px] text-rose-500 border-rose-500/30"
                            >
                              Reject
                            </Button>
                          )}
                          {(isHR || doc.verification_status === 'pending') && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(doc)}
                              className="h-7 px-2 text-xs text-destructive"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {uploadOpen && (
        <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)}>
          <div className="p-6 max-w-md w-full bg-card border border-border rounded-xl shadow-xl space-y-4">
            <h2 className="text-base font-bold text-foreground">Upload Employee Document</h2>
            <form onSubmit={handleFileSubmit} className="space-y-3 text-xs">
              {!selfEmployeeId && (
                <div>
                  <label className="font-medium text-foreground">Employee *</label>
                  <Select
                    required
                    value={form.employee_id}
                    onChange={e => setForm({ ...form, employee_id: e.target.value })}
                    className="mt-1 h-8 text-xs"
                  >
                    <option value="">Select Employee...</option>
                    {employees.map(e => (
                      <option key={e.employee_id} value={e.employee_id}>{e.name} ({e.employee_id})</option>
                    ))}
                  </Select>
                </div>
              )}

              <div>
                <label className="font-medium text-foreground">Document Category *</label>
                <Select
                  value={form.doc_type}
                  onChange={e => setForm({ ...form, doc_type: e.target.value })}
                  className="mt-1 h-8 text-xs"
                >
                  {DOC_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </Select>
              </div>

              <div>
                <label className="font-medium text-foreground">Document Title</label>
                <Input
                  placeholder="e.g. PAN Card - Verified Copy"
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-foreground">Select File (PDF, JPG, JPEG, PNG — Max 3.5MB) *</label>
                <Input
                  type="file"
                  required
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={e => setForm({ ...form, file: e.target.files?.[0] || null })}
                  className="mt-1 text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-foreground">Expiry Date (Optional)</label>
                <Input
                  type="date"
                  value={form.expiry_date}
                  onChange={e => setForm({ ...form, expiry_date: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-medium text-foreground">Notes</label>
                <Textarea
                  placeholder="Optional remarks..."
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  className="mt-1 text-xs"
                />
              </div>

              <div className="pt-2 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setUploadOpen(false)}>Cancel</Button>
                <Button type="submit" size="sm" disabled={uploading}>
                  {uploading ? 'Uploading...' : 'Upload & Save'}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function HrmsOnboardingChecklistSection({ employees = [], callRpc, isHR, showToast }) {
  const [overview, setOverview] = useState([]);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [empChecklist, setEmpChecklist] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!isHR) return;
    setLoading(true);
    try {
      const res = await callRpc('getOnboardingChecklist', { employee_id: 'all' });
      if (Array.isArray(res)) setOverview(res);
    } catch (err) {
      console.error('Failed to load onboarding overview:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, isHR]);

  const loadEmpChecklist = useCallback(async (empId) => {
    if (!empId) {
      setEmpChecklist(null);
      return;
    }
    try {
      const res = await callRpc('getOnboardingChecklist', { employee_id: empId });
      setEmpChecklist(res);
    } catch (err) {
      console.error('Failed to load employee checklist:', err);
    }
  }, [callRpc]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedEmpId) loadEmpChecklist(selectedEmpId);
  }, [selectedEmpId, loadEmpChecklist]);

  const handleToggleTask = async (task, nextStatus) => {
    try {
      await callRpc('updateOnboardingTask', { task_id: task.id, status: nextStatus });
      showToast(`Updated "${task.title}" to ${nextStatus}`);
      await Promise.all([loadEmpChecklist(selectedEmpId), loadOverview()]);
    } catch (err) {
      alert(err.message || 'Failed to update checklist task');
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-card border-border shadow-xs">
        <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-primary" />
            Employee Onboarding Checklist & Documentation Status
          </CardTitle>
          <Button variant="outline" size="sm" onClick={loadOverview} className="text-xs h-7">
            <RefreshCw className={cn('w-3 h-3 mr-1', loading && 'animate-spin')} /> Refresh
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Employee</TableHead>
                <TableHead className="text-xs">Joined</TableHead>
                <TableHead className="text-xs">Checklist Progress</TableHead>
                <TableHead className="text-xs">Docs (Verified / Total)</TableHead>
                <TableHead className="text-xs">Status</TableHead>
                <TableHead className="text-xs text-right">Manage</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overview.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-6 text-xs text-muted-foreground">
                    No active employees in onboarding queue.
                  </TableCell>
                </TableRow>
              ) : (
                overview.map(row => (
                  <TableRow key={row.employee_id}>
                    <TableCell>
                      <div className="text-xs font-bold text-foreground">{row.name}</div>
                      <div className="text-[11px] text-muted-foreground">{row.employee_id} · {row.designation}</div>
                    </TableCell>
                    <TableCell className="text-xs font-mono">{row.joining_date || '—'}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-500" style={{ width: `${row.completion_pct}%` }} />
                        </div>
                        <span className="text-xs font-semibold">{row.completed_tasks}/{row.total_tasks} ({row.completion_pct}%)</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="text-emerald-500 font-semibold">{row.docs_verified}</span> / {row.docs_uploaded}
                      {row.docs_pending > 0 && <span className="text-amber-500 ml-1">({row.docs_pending} pending)</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(
                        'text-[10px] font-bold capitalize',
                        row.mandatory_pending === 0 ? 'text-emerald-500 border-emerald-500/30' : 'text-amber-500 border-amber-500/30'
                      )}>
                        {row.mandatory_pending === 0 ? 'Completed' : `${row.mandatory_pending} Mandatory Pending`}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant={selectedEmpId === row.employee_id ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setSelectedEmpId(selectedEmpId === row.employee_id ? '' : row.employee_id)}
                        className="text-xs h-7"
                      >
                        {selectedEmpId === row.employee_id ? 'Hide Checklist' : 'Open Checklist'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {empChecklist && (
        <Card className="bg-card border-primary/30 shadow-xs">
          <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-xs font-bold">
                Checklist for {employees.find(e => e.employee_id === selectedEmpId)?.name || selectedEmpId}
              </CardTitle>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {empChecklist.summary.completed} of {empChecklist.summary.total} items completed ({empChecklist.summary.percent}%)
              </p>
            </div>
            <Badge variant="outline" className="text-xs font-bold text-primary border-primary/30">
              {empChecklist.summary.mandatoryPending === 0 ? 'All Mandatory Items Complete' : `${empChecklist.summary.mandatoryPending} Mandatory Remaining`}
            </Badge>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Checklist Item</TableHead>
                  <TableHead className="text-xs">Category</TableHead>
                  <TableHead className="text-xs">Required</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs text-right">Update</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {empChecklist.tasks.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="text-xs font-medium text-foreground">{t.title}</TableCell>
                    <TableCell className="text-xs capitalize text-muted-foreground">{t.category}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">{t.is_mandatory ? 'Mandatory' : 'Optional'}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn(
                        'text-[10px] font-bold capitalize',
                        t.status === 'completed' ? 'text-emerald-500 border-emerald-500/30' :
                        t.status === 'in_review' ? 'text-blue-500 border-blue-500/30' :
                        t.status === 'waived' ? 'text-slate-400 border-slate-400/30' :
                        'text-amber-500 border-amber-500/30'
                      )}>
                        {t.status.replace('_', ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {isHR && (
                        <div className="flex justify-end gap-1">
                          {t.status !== 'completed' ? (
                            <Button size="sm" onClick={() => handleToggleTask(t, 'completed')} className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white">
                              Mark Complete
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" onClick={() => handleToggleTask(t, 'pending')} className="h-7 text-[11px]">
                              Reopen
                            </Button>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

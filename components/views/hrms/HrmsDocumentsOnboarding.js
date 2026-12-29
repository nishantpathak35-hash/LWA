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
import { useConfirm } from '../../ui/ConfirmDialog';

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
  const confirmDialog = useConfirm();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(selfEmployeeId || 'all');
  const [empSearch, setEmpSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Inline Preview Modal state (view without downloading)
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewMime, setPreviewMime] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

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
        employee_id: selfEmployeeId || 'all',
        doc_type: 'all',
        verification_status: 'all'
      });
      if (Array.isArray(res)) setDocs(res);
    } catch (err) {
      console.error('Failed to load documents:', err);
    } finally {
      setLoading(false);
    }
  }, [callRpc, selfEmployeeId]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  // Revoke object URL on unmount / close
  const closePreview = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewDoc(null);
    setPreviewUrl('');
    setPreviewMime('');
    setPreviewError('');
    setPreviewLoading(false);
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const openInlinePreview = async (doc) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewDoc(doc);
    setPreviewUrl('');
    setPreviewMime('');
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const { blobUrl, mimeType } = await previewProtectedFile(doc.file_url);
      setPreviewUrl(blobUrl);
      setPreviewMime(mimeType);
    } catch (err) {
      setPreviewError(err.message || 'Unable to preview document');
    } finally {
      setPreviewLoading(false);
    }
  };

  // Document counts per employee
  const docStatsByEmp = React.useMemo(() => {
    const map = {};
    for (const d of docs) {
      const eid = d.employee_id;
      if (!map[eid]) map[eid] = { total: 0, verified: 0, pending: 0, rejected: 0 };
      map[eid].total += 1;
      if (d.verification_status === 'verified') map[eid].verified += 1;
      else if (d.verification_status === 'rejected') map[eid].rejected += 1;
      else map[eid].pending += 1;
    }
    return map;
  }, [docs]);

  const filteredEmployees = React.useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(e =>
      String(e.name || '').toLowerCase().includes(q) ||
      String(e.employee_id || '').toLowerCase().includes(q) ||
      String(e.department || '').toLowerCase().includes(q) ||
      String(e.designation || '').toLowerCase().includes(q)
    );
  }, [employees, empSearch]);

  const activeEmployeeObj = React.useMemo(() => {
    if (selfEmployeeId) return employees.find(e => e.employee_id === selfEmployeeId) || null;
    if (selectedEmp === 'all') return null;
    return employees.find(e => e.employee_id === selectedEmp) || null;
  }, [employees, selectedEmp, selfEmployeeId]);

  const visibleDocs = React.useMemo(() => {
    const targetEmp = selfEmployeeId || selectedEmp;
    return docs.filter(d => {
      if (targetEmp !== 'all' && d.employee_id !== targetEmp) return false;
      if (catFilter !== 'all' && d.doc_type !== catFilter) return false;
      if (statusFilter !== 'all' && d.verification_status !== statusFilter) return false;
      return true;
    });
  }, [docs, selfEmployeeId, selectedEmp, catFilter, statusFilter]);

  const activeStats = React.useMemo(() => {
    const targetEmp = selfEmployeeId || selectedEmp;
    if (targetEmp === 'all') {
      return {
        total: docs.length,
        verified: docs.filter(d => d.verification_status === 'verified').length,
        pending: docs.filter(d => d.verification_status === 'pending').length,
        rejected: docs.filter(d => d.verification_status === 'rejected').length
      };
    }
    return docStatsByEmp[targetEmp] || { total: 0, verified: 0, pending: 0, rejected: 0 };
  }, [docs, selfEmployeeId, selectedEmp, docStatsByEmp]);

  const openUploadFor = (empId = '') => {
    const presetEmp = selfEmployeeId || empId || (selectedEmp !== 'all' ? selectedEmp : '');
    setForm({
      employee_id: presetEmp,
      doc_type: 'aadhaar',
      title: '',
      expiry_date: '',
      notes: '',
      file: null
    });
    setUploadOpen(true);
  };

  const handleFileSubmit = async (e) => {
    e.preventDefault();
    const targetEmp = selfEmployeeId || form.employee_id;
    if (!targetEmp) {
      showToast('Please select an employee.', 'error');
      return;
    }
    if (!form.file) {
      showToast('Please choose a PDF, JPG, JPEG, or PNG file.', 'error');
      return;
    }
    if (form.file.size > 3.5 * 1024 * 1024) {
      showToast('File exceeds 3.5 MB limit.', 'error');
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
      showToast(err.message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleVerify = async (docId, status) => {
    try {
      await callRpc('verifyEmployeeDocument', { document_id: docId, status });
      showToast(`Document marked as ${status}.`);
      if (previewDoc && previewDoc.id === docId) {
        setPreviewDoc({ ...previewDoc, verification_status: status });
      }
      await loadDocs();
    } catch (err) {
      showToast(err.message || 'Verification failed', 'error');
    }
  };

  const handleDelete = async (doc) => {
    const ok = await confirmDialog({
      title: 'Delete document',
      message: `Delete "${doc.title}"? This action cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'destructive'
    });
    if (!ok) return;
    try {
      await callRpc('deleteEmployeeDocument', { document_id: doc.id });
      showToast('Document deleted.');
      if (previewDoc && previewDoc.id === doc.id) closePreview();
      await loadDocs();
    } catch (err) {
      showToast(err.message || 'Delete failed', 'error');
    }
  };

  const isPdfPreview = previewMime.includes('pdf') || String(previewDoc?.file_name || '').toLowerCase().endsWith('.pdf');
  const isImagePreview = previewMime.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(String(previewDoc?.file_name || ''));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">Employee Document Vault</h3>
          <p className="text-xs text-muted-foreground">
            Click any employee to browse their KYC, onboarding &amp; statutory files — click any document to view inline without downloading.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadDocs} className="text-xs gap-1.5">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} /> Refresh
          </Button>
          <Button size="sm" onClick={() => openUploadFor()} className="text-xs gap-1.5">
            <Upload className="w-3.5 h-3.5" /> Upload Document
          </Button>
        </div>
      </div>

      <div className={cn('grid gap-4', !selfEmployeeId ? 'grid-cols-1 lg:grid-cols-12 items-start' : 'grid-cols-1')}>
        {/* Left: Employee List (HR View) */}
        {!selfEmployeeId && (
          <Card className="lg:col-span-4 bg-card border-border shadow-xs overflow-hidden">
            <div className="p-3 border-b border-border space-y-2.5 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground uppercase tracking-wider">Employees</span>
                <Badge variant="outline" className="text-[10px] font-mono">{employees.length}</Badge>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={empSearch}
                  onChange={e => setEmpSearch(e.target.value)}
                  placeholder="Search name, ID or department..."
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>
            <div className="max-h-[540px] overflow-y-auto divide-y divide-border/60">
              {/* All Employees Overview option */}
              <button
                type="button"
                onClick={() => setSelectedEmp('all')}
                className={cn(
                  'w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer',
                  selectedEmp === 'all' ? 'bg-primary/10 border-l-2 border-l-primary' : 'hover:bg-muted/40'
                )}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground">All Employees</div>
                  <div className="text-[11px] text-muted-foreground">Company-wide document overview</div>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono shrink-0">{docs.length} docs</Badge>
              </button>

              {filteredEmployees.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No employees match &ldquo;{empSearch}&rdquo;.
                </div>
              ) : (
                filteredEmployees.map(emp => {
                  const st = docStatsByEmp[emp.employee_id] || { total: 0, verified: 0, pending: 0, rejected: 0 };
                  const active = selectedEmp === emp.employee_id;
                  const initials = String(emp.name || emp.employee_id || '?')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map(s => s[0])
                    .join('')
                    .toUpperCase();
                  return (
                    <button
                      key={emp.employee_id}
                      type="button"
                      onClick={() => setSelectedEmp(emp.employee_id)}
                      className={cn(
                        'w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors cursor-pointer',
                        active ? 'bg-primary/10 border-l-2 border-l-primary' : 'hover:bg-muted/40'
                      )}
                    >
                      <div className={cn(
                        'w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 border',
                        active
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-muted text-foreground border-border'
                      )}>
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-foreground truncate">{emp.name || emp.employee_id}</div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {emp.employee_id}{emp.department ? ` · ${emp.department}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={cn(
                          'text-[10px] font-semibold px-1.5 py-0.5 rounded-full border',
                          st.total === 0
                            ? 'text-muted-foreground border-border bg-muted/40'
                            : st.pending > 0
                              ? 'text-amber-500 border-amber-500/30 bg-amber-500/10'
                              : st.rejected > 0
                                ? 'text-rose-500 border-rose-500/30 bg-rose-500/10'
                                : 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10'
                        )}>
                          {st.total} {st.total === 1 ? 'doc' : 'docs'}
                        </span>
                        {st.pending > 0 && (
                          <span className="text-[9px] text-amber-500 font-medium">{st.pending} pending</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </Card>
        )}

        {/* Right: Selected Employee Document Vault */}
        <div className={cn('space-y-3', !selfEmployeeId ? 'lg:col-span-8' : '')}>
          {/* Summary Header */}
          <Card className="bg-card border-border shadow-xs">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    {activeEmployeeObj
                      ? `${activeEmployeeObj.name} (${activeEmployeeObj.employee_id})`
                      : selfEmployeeId
                        ? 'My Documents'
                        : 'All Employee Documents'}
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    {activeEmployeeObj
                      ? [activeEmployeeObj.designation, activeEmployeeObj.department].filter(Boolean).join(' · ') || 'Employee record'
                      : 'Select any document to open and review directly in your browser'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-center px-2.5 py-1 rounded-lg bg-muted/40 border border-border">
                    <div className="text-xs font-bold text-foreground tabular-nums">{activeStats.total}</div>
                    <div className="text-[9px] text-muted-foreground uppercase">Total</div>
                  </div>
                  <div className="text-center px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                    <div className="text-xs font-bold text-emerald-500 tabular-nums">{activeStats.verified}</div>
                    <div className="text-[9px] text-emerald-500/80 uppercase">Verified</div>
                  </div>
                  <div className="text-center px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20">
                    <div className="text-xs font-bold text-amber-500 tabular-nums">{activeStats.pending}</div>
                    <div className="text-[9px] text-amber-500/80 uppercase">Pending</div>
                  </div>
                  {activeStats.rejected > 0 && (
                    <div className="text-center px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20">
                      <div className="text-xs font-bold text-rose-500 tabular-nums">{activeStats.rejected}</div>
                      <div className="text-[9px] text-rose-500/80 uppercase">Rejected</div>
                    </div>
                  )}
                </div>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'pending', label: 'Pending' },
                    { key: 'verified', label: 'Verified' },
                    { key: 'rejected', label: 'Rejected' }
                  ].map(pill => (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setStatusFilter(pill.key)}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer border',
                        statusFilter === pill.key
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      )}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <Select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="h-8 text-xs w-48">
                  <option value="all">All Categories</option>
                  {DOC_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Document Cards Grid */}
          {visibleDocs.length === 0 ? (
            <Card className="bg-card border-border border-dashed">
              <CardContent className="py-12 flex flex-col items-center justify-center text-center gap-2">
                <FileText className="w-8 h-8 text-muted-foreground/50" />
                <div className="text-xs font-semibold text-foreground">
                  {loading ? 'Loading documents...' : 'No documents found'}
                </div>
                <p className="text-[11px] text-muted-foreground max-w-xs">
                  {activeEmployeeObj
                    ? `No documents match the current filters for ${activeEmployeeObj.name}.`
                    : 'Upload KYC, appointment letters, or statutory documents to get started.'}
                </p>
                {!loading && (
                  <Button size="sm" variant="outline" onClick={() => openUploadFor()} className="mt-2 text-xs gap-1.5">
                    <Upload className="w-3.5 h-3.5" /> Upload Document
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleDocs.map(doc => {
                const catLabel = DOC_CATEGORIES.find(c => c.value === doc.doc_type)?.label || doc.doc_type;
                const isPdf = String(doc.file_name || '').toLowerCase().endsWith('.pdf');
                return (
                  <Card
                    key={doc.id}
                    className="bg-card border-border hover:border-primary/40 transition-all shadow-xs overflow-hidden group"
                  >
                    <CardContent className="p-3.5 space-y-3">
                      <button
                        type="button"
                        onClick={() => openInlinePreview(doc)}
                        className="w-full text-left flex items-start gap-3 cursor-pointer"
                      >
                        <div className={cn(
                          'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border',
                          isPdf
                            ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                            : 'bg-blue-500/10 text-blue-500 border-blue-500/20'
                        )}>
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-foreground group-hover:text-primary transition-colors truncate">
                            {doc.title}
                          </div>
                          {!selfEmployeeId && selectedEmp === 'all' && (
                            <div className="text-[11px] text-foreground/80 truncate">
                              {doc.employee_name || doc.employee_id} <span className="text-muted-foreground font-mono">({doc.employee_id})</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <Badge variant="outline" className="text-[9px] font-semibold">{catLabel}</Badge>
                            <Badge variant="outline" className={cn(
                              'text-[9px] font-bold capitalize',
                              doc.verification_status === 'verified' ? 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10' :
                              doc.verification_status === 'rejected' ? 'text-rose-500 border-rose-500/30 bg-rose-500/10' :
                              'text-amber-500 border-amber-500/30 bg-amber-500/10'
                            )}>
                              {doc.verification_status}
                            </Badge>
                          </div>
                          <div className="text-[10px] text-muted-foreground mt-1 truncate">
                            {doc.file_name || 'Document'} · {doc.created_at ? new Date(doc.created_at).toLocaleDateString('en-IN') : '—'}
                          </div>
                        </div>
                      </button>

                      <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openInlinePreview(doc)}
                            className="h-7 px-2.5 text-[11px] gap-1 text-primary border-primary/30 hover:bg-primary/10"
                          >
                            <Eye className="w-3 h-3" /> View
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => downloadProtectedFile(doc.file_url, doc.file_name || doc.title).catch(e => showToast(e.message || 'Download failed', 'error'))}
                            className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                            title="Download Document"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                        </div>

                        <div className="flex items-center gap-1">
                          {isHR && doc.verification_status !== 'verified' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleVerify(doc.id, 'verified')}
                              className="h-7 px-2 text-[10px] text-emerald-500 border-emerald-500/30"
                            >
                              Verify
                            </Button>
                          )}
                          {isHR && doc.verification_status !== 'rejected' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleVerify(doc.id, 'rejected')}
                              className="h-7 px-2 text-[10px] text-rose-500 border-rose-500/30"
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
                              title="Delete Document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inline Document Preview Modal (Opens without downloading) */}
      {previewDoc && (
        <Dialog open={Boolean(previewDoc)} onClose={closePreview}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-[min(960px,95vw)] h-[88vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/20 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground truncate">{previewDoc.title}</div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {previewDoc.employee_name || previewDoc.employee_id} · {DOC_CATEGORIES.find(c => c.value === previewDoc.doc_type)?.label || previewDoc.doc_type} · {previewDoc.file_name}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isHR && previewDoc.verification_status !== 'verified' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleVerify(previewDoc.id, 'verified')}
                    className="h-8 text-xs text-emerald-500 border-emerald-500/30 gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verify
                  </Button>
                )}
                {isHR && previewDoc.verification_status !== 'rejected' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleVerify(previewDoc.id, 'rejected')}
                    className="h-8 text-xs text-rose-500 border-rose-500/30 gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadProtectedFile(previewDoc.file_url, previewDoc.file_name || previewDoc.title).catch(e => showToast(e.message || 'Download failed', 'error'))}
                  className="h-8 text-xs gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </Button>
                <Button variant="ghost" size="sm" onClick={closePreview} className="h-8 text-xs">
                  Close
                </Button>
              </div>
            </div>
            <div className="flex-1 bg-muted/30 flex items-center justify-center overflow-auto p-3">
              {previewLoading ? (
                <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
                  <RefreshCw className="w-5 h-5 animate-spin text-primary" />
                  Opening document preview...
                </div>
              ) : previewError ? (
                <div className="text-center space-y-2 max-w-sm">
                  <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                  <div className="text-xs font-medium text-foreground">{previewError}</div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadProtectedFile(previewDoc.file_url, previewDoc.file_name || previewDoc.title).catch(e => showToast(e.message || 'Download failed', 'error'))}
                    className="text-xs gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Instead
                  </Button>
                </div>
              ) : isPdfPreview ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.title}
                  className="w-full h-full rounded-lg border border-border bg-white"
                />
              ) : isImagePreview ? (
                <img
                  src={previewUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-md"
                />
              ) : (
                <div className="text-center space-y-2">
                  <FileText className="w-8 h-8 text-muted-foreground mx-auto" />
                  <div className="text-xs text-muted-foreground">Inline preview is not supported for this file format.</div>
                  <Button
                    size="sm"
                    onClick={() => downloadProtectedFile(previewDoc.file_url, previewDoc.file_name || previewDoc.title).catch(e => showToast(e.message || 'Download failed', 'error'))}
                    className="text-xs gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Download File
                  </Button>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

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
      showToast(err.message || 'Failed to update checklist task', 'error');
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

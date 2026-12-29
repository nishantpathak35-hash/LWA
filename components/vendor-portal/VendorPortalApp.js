import React, { useState, useEffect } from 'react';
import { Building2, ShoppingBag, Receipt, LogOut, Download, FilePlus, Loader2, CheckCircle2, Clock, XCircle, Eye, ShieldCheck, UserCheck, Search, Sparkles } from 'lucide-react';
import { Button, Table, TableHeader, TableRow, TableHead, TableBody, TableCell, Badge } from '../ui/core';
import { toast } from '../ui/Toast';
import { prepareInvoiceForOcr } from '../../app/lib/invoiceOcrClient';

export default function VendorPortalApp() {
  const [sessionKey, setSessionKey] = useState(0);
  return <VendorPortalSession key={sessionKey} onSessionEnd={() => setSessionKey(key => key + 1)} />;
}

function VendorPortalSession({ onSessionEnd }) {
  const [token, setToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem('lx_vendor_token') || '';
  });
  const [vendorSession, setVendorSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Portal View Tab
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'pos', 'invoices', 'profile'

  // Data states
  const [pos, setPos] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [dataError, setDataError] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [downloadingInvId, setDownloadingInvId] = useState(null);

  // Selected PO Modal
  const [selectedPO, setSelectedPO] = useState(null);

  // Upload Invoice Modal State
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [targetPO, setTargetPO] = useState(null);
  const [uploadForm, setUploadForm] = useState({
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().split('T')[0],
    subtotal: '',
    taxAmount: '',
    invoiceTotal: '',
    remarks: ''
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const handleAiAutoFill = async () => {
    if (!selectedFile) return;
    setAiLoading(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    try {
      // Preprocess file for OCR (renders PDF page 1 to crisp ~200KB image or downscales large photo)
      const { fileData, fileType } = await prepareInvoiceForOcr(selectedFile);

      const res = await fetch('/api/ai/parse-invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-lwa-token': token || ''
        },
        body: JSON.stringify({
          fileData,
          fileType
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const rawText = await res.text();
      let result;
      try {
        result = JSON.parse(rawText);
      } catch {
        throw new Error('Server returned invalid response. Please enter invoice details manually.');
      }

      if (!res.ok || result.error) {
        throw new Error(result.error || 'AI parsing failed');
      }
      const data = result.data || {};
      
      setUploadForm(prev => ({
        ...prev,
        invoiceNumber: data.invoiceNumber || prev.invoiceNumber,
        invoiceDate: data.invoiceDate || prev.invoiceDate,
        subtotal: data.subtotal ? String(data.subtotal) : prev.subtotal,
        taxAmount: data.taxAmount ? String(data.taxAmount) : prev.taxAmount,
        invoiceTotal: data.invoiceTotal ? String(data.invoiceTotal) : prev.invoiceTotal
      }));
      const hasAnyData = Boolean(data.invoiceNumber || (data.invoiceTotal && Number(data.invoiceTotal) > 0));
      if (result.isEmpty || !hasAnyData) {
        toast.warning(result.warning || 'Could not auto-read fields from this document. Please enter details manually.');
      } else {
        toast.success("OCR auto-filled invoice details successfully!");
      }
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        toast.error('OCR scan timed out. Please enter invoice details manually.');
      } else {
        toast.error("AI parsing failed: " + (err.message || 'Unknown error'));
      }
    } finally {
      setAiLoading(false);
    }
  };

  // RPC helper for vendor API calls
  const callVendorApi = async (method, ...args) => {
    const res = await fetch('/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-lwa-token': token
      },
      body: JSON.stringify({ method, args })
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  };

  // Validate session on mount
  useEffect(() => {
    let active = true;
    async function checkVendorSession() {
      if (!token) {
        setAuthLoading(false);
        return;
      }
      try {
        setAuthLoading(true);
        const session = await callVendorApi('getVendorPortalSession', token);
        if (active) setVendorSession(session);
      } catch (err) {
        console.error('Vendor session invalid:', err);
        if (active) {
          localStorage.removeItem('lx_vendor_token');
          onSessionEnd();
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    checkVendorSession();
    return () => { active = false; };
  }, [token]);

  // Fetch Vendor POs and Invoices when logged in
  const loadPortalData = async () => {
    if (!vendorSession) return;
    try {
      setDataError('');
      setLoadingData(true);
      const [posData, invoicesData] = await Promise.all([
        callVendorApi('getVendorPortalPOs'),
        callVendorApi('getVendorPortalInvoices')
      ]);
      setPos(posData || []);
      setInvoices(invoicesData || []);
    } catch (err) {
      setDataError(err.message || 'Could not load purchase orders and invoices.');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (vendorSession) {
      loadPortalData();
    }
  }, [vendorSession]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginError(null);
    setLoginSubmitting(true);
    try {
      const res = await fetch('/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'vendorLogin', args: [loginEmail, loginPassword] })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Invalid credentials');
      }
      localStorage.setItem('lx_vendor_token', data.token);
      setToken(data.token);
    } catch (err) {
      setLoginError(err.message || 'Login failed');
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try { await callVendorApi('logoutVendor'); }
    catch { toast.error('Logout failed. Please retry.'); return; }
    localStorage.removeItem('lx_vendor_token');
    onSessionEnd();
  };

  const handleOpenUploadModal = (po) => {
    setTargetPO(po);
    setUploadForm({
      invoiceNumber: '',
      invoiceDate: new Date().toISOString().split('T')[0],
      subtotal: '',
      taxAmount: '',
      invoiceTotal: '',
      remarks: ''
    });
    setSelectedFile(null);
    setUploadModalOpen(true);
  };

  const handleInvoiceUploadSubmit = async (e) => {
    e.preventDefault();
    if (!targetPO || !uploadForm.invoiceNumber || !uploadForm.invoiceTotal || !selectedFile) {
      toast.error("Invoice Number, Total Amount, and PDF Document are required.");
      return;
    }

    setUploadSubmitting(true);
    try {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const base64Data = event.target.result.split(',')[1];
          await callVendorApi('submitVendorInvoice', {
            poNo: targetPO.po_no,
            invoiceNumber: uploadForm.invoiceNumber,
            invoiceDate: uploadForm.invoiceDate,
            subtotal: Number(uploadForm.subtotal || 0),
            taxAmount: Number(uploadForm.taxAmount || 0),
            invoiceTotal: Number(uploadForm.invoiceTotal),
            remarks: uploadForm.remarks,
            fileName: selectedFile.name,
            fileType: selectedFile.type,
            fileSize: selectedFile.size,
            fileData: base64Data
          });
          setUploadModalOpen(false);
          await loadPortalData();
          toast.success("Invoice submitted successfully!");
        } catch (err) {
          toast.error("Submission failed: " + (err.message || err));
        } finally {
          setUploadSubmitting(false);
        }
      };
      reader.readAsDataURL(selectedFile);
    } catch (err) {
      toast.error("Error reading file: " + (err.message || 'Unknown error'));
      setUploadSubmitting(false);
    }
  };

  const handleDownloadInvoice = async (inv) => {
    setDownloadingInvId(inv.invoice_id);
    try {
      const url = `/api/attachments/${encodeURIComponent(inv.invoice_id)}?entityType=invoice&disposition=attachment`;
      const res = await fetch(url, { headers: { 'x-lwa-token': token } });
      if (!res.ok) throw new Error(`Download failed (${res.status}): ${res.statusText}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      const disposition = res.headers.get('Content-Disposition') || '';
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const plainName = disposition.match(/filename="([^"]+)"/i)?.[1];
      const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[blob.type];
      a.download = encodedName ? decodeURIComponent(encodedName) : plainName || [inv.invoice_number || 'invoice', extension].filter(Boolean).join('.');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      toast.error('Download failed: ' + (err.message || 'Network error'));
    } finally {
      setDownloadingInvId(null);
    }
  };

  const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

  const getStatusBadge = (status) => {
    const s = String(status || '').toLowerCase();
    if (s === 'approved') return <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/20">Approved</Badge>;
    if (s === 'paid') return <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/20">Paid</Badge>;
    if (s === 'rejected') return <Badge className="bg-red-500/10 text-red-400 border-red-500/20">Rejected</Badge>;
    if (s === 'under review') return <Badge className="bg-amber-500/10 text-amber-400 border-amber-500/20">Under Review</Badge>;
    return <Badge className="bg-slate-500/10 text-muted-foreground border-border">Submitted</Badge>;
  };

  // 1. Loading state
  if (authLoading) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-background text-muted-foreground gap-3">
        <Loader2 className="w-10 h-10 animate-spin text-amber-400" />
        <span className="text-xs font-semibold uppercase tracking-widest text-amber-400/80">Authenticating Vendor Portal...</span>
      </div>
    );
  }

  // 2. Unauthenticated Login Screen
  if (!vendorSession) {
    return (
      <div className="min-h-screen w-screen bg-background flex flex-col items-center justify-center p-4 font-sans">
        <div className="w-full max-w-md bg-card border border-border rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto text-amber-400">
              <Building2 className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold text-foreground tracking-tight">Luxeworx Vendor Portal</h1>
            <p className="text-xs text-muted-foreground">Secure B2B Supplier Login</p>
          </div>

          {loginError && (
            <div className="p-3 bg-red-950/40 border border-red-800/60 rounded-lg text-center text-xs text-red-400">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="text-xs text-muted-foreground block mb-1 font-medium">Vendor Account Email</label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="vendor@company.com"
                className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-xs text-foreground focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1 font-medium">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-background border border-border rounded-lg px-4 py-2.5 text-xs text-foreground focus:outline-none focus:border-amber-400"
              />
            </div>

            <Button
              type="submit"
              disabled={loginSubmitting}
              className="w-full bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-bold text-xs py-3 rounded-lg shadow-lg shadow-amber-500/10 flex items-center justify-center gap-2"
            >
              {loginSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {loginSubmitting ? 'Signing In...' : 'Sign In to Vendor Portal'}
            </Button>
          </form>

          <div className="border-t border-border pt-4 text-center text-[11px] text-muted-foreground">
            Forgot credentials or need access? Contact the Luxeworx Procurement Team.
          </div>
        </div>
      </div>
    );
  }

  // KPI Calculations
  const kpis = {
    approvedPOs: pos.length,
    invoicesUnderReview: invoices.filter(i => String(i.status).toLowerCase() === 'submitted' || String(i.status).toLowerCase() === 'under review').length,
    invoicesApproved: invoices.filter(i => String(i.status).toLowerCase() === 'approved' || String(i.status).toLowerCase() === 'paid').length,
    totalInvoiced: invoices.reduce((acc, i) => acc + (Number(i.invoice_total) || 0), 0)
  };

  // 3. Authenticated Vendor Portal Dashboard
  return (
    <div className="min-h-screen w-screen bg-background text-foreground font-sans flex flex-col">
      {/* Header */}
      <header className="h-16 px-6 bg-card/80 border-b border-border flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground">{vendorSession.vendor_name}</h1>
            <p className="text-[11px] text-muted-foreground">Vendor Code: <span className="font-mono text-amber-400">{vendorSession.vendor_code}</span></p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="hidden md:flex items-center gap-1 bg-background p-1 rounded-lg border border-border">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'dashboard' ? 'bg-amber-400 text-slate-950' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Dashboard
          </button>
          <button
            onClick={() => setActiveTab('pos')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'pos' ? 'bg-amber-400 text-slate-950' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Approved POs ({pos.length})
          </button>
          <button
            onClick={() => setActiveTab('invoices')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'invoices' ? 'bg-amber-400 text-slate-950' : 'text-muted-foreground hover:text-foreground'}`}
          >
            My Invoices ({invoices.length})
          </button>
          <button
            onClick={() => setActiveTab('profile')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'profile' ? 'bg-amber-400 text-slate-950' : 'text-muted-foreground hover:text-foreground'}`}
          >
            Company Profile
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground hidden sm:inline">{vendorSession.email}</span>
          <Button variant="ghost" size="sm" onClick={handleLogout} className="text-xs text-red-400 hover:text-red-300 hover:bg-red-950/30">
            <LogOut className="w-4 h-4 mr-1" /> Logout
          </Button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-8 space-y-6">
        {dataError && <div role="alert" className="flex items-center gap-3"><span>{dataError}</span><Button onClick={loadPortalData}>Retry</Button></div>}
        {activeTab === 'dashboard' && (
          <div className="space-y-6 animate-fade-in">
            {/* KPI Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-card/60 border border-border rounded-2xl p-5">
                <span className="text-xs text-muted-foreground font-medium">Approved Purchase Orders</span>
                <p className="text-2xl font-bold text-foreground mt-1">{kpis.approvedPOs}</p>
              </div>
              <div className="bg-card/60 border border-border rounded-2xl p-5">
                <span className="text-xs text-muted-foreground font-medium">Invoices Under Review</span>
                <p className="text-2xl font-bold text-amber-400 mt-1">{kpis.invoicesUnderReview}</p>
              </div>
              <div className="bg-card/60 border border-border rounded-2xl p-5">
                <span className="text-xs text-muted-foreground font-medium">Approved / Paid Invoices</span>
                <p className="text-2xl font-bold text-emerald-400 mt-1">{kpis.invoicesApproved}</p>
              </div>
              <div className="bg-card/60 border border-border rounded-2xl p-5">
                <span className="text-xs text-muted-foreground font-medium">Total Invoiced Amount</span>
                <p className="text-2xl font-bold text-amber-400 mt-1">{formatCurrency(kpis.totalInvoiced)}</p>
              </div>
            </div>

            {/* Quick Action & PO Overview */}
            <div className="bg-card/50 border border-border rounded-2xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-400" /> Recent Approved Purchase Orders
              </h3>
              {loadingData ? (
                <div className="text-center py-6 text-xs text-muted-foreground italic">Loading purchase orders...</div>
              ) : pos.length === 0 ? (
                <div className="text-center py-6 text-xs text-muted-foreground">No approved POs issued to your account.</div>
              ) : (
                <div className="border border-border rounded-lg overflow-hidden bg-background/40">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-border hover:bg-transparent">
                        <TableHead className="text-xs text-muted-foreground">PO Number</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Date</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Project</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">PO Value</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pos.slice(0, 5).map(p => (
                        <TableRow key={p.po_no} className="border-b border-border hover:bg-card/60">
                          <TableCell className="font-semibold text-xs text-foreground font-mono">{p.po_no}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{p.po_date}</TableCell>
                          <TableCell className="text-xs text-foreground/80">{p.project || 'General'}</TableCell>
                          <TableCell className="text-xs text-foreground font-bold text-right">{formatCurrency(p.revised_po_value || p.po_value)}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              onClick={() => handleOpenUploadModal(p)}
                              className="bg-amber-400 text-slate-950 hover:bg-amber-300 font-semibold text-xs h-7"
                            >
                              <FilePlus className="w-3.5 h-3.5 mr-1" /> Submit Invoice
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'pos' && (
          <div className="space-y-4 animate-fade-in">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-amber-400" /> Approved Purchase Orders
            </h2>
            <div className="border border-border rounded-2xl overflow-hidden bg-card/50">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border hover:bg-transparent">
                    <TableHead className="text-xs text-muted-foreground">PO Number</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Date</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Project</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">PO Total</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">Invoiced</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">Remaining Balance</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pos.map(p => (
                    <TableRow key={p.po_no} className="border-b border-border hover:bg-card/80">
                      <TableCell className="font-semibold text-xs text-foreground font-mono">{p.po_no}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{p.po_date}</TableCell>
                      <TableCell className="text-xs text-foreground/80">{p.project || 'General'}</TableCell>
                      <TableCell className="text-xs text-foreground font-bold text-right">{formatCurrency(p.revised_po_value || p.po_value)}</TableCell>
                      <TableCell className="text-xs text-amber-400 font-medium text-right">{formatCurrency(p.total_invoiced)}</TableCell>
                      <TableCell className="text-xs text-emerald-400 font-medium text-right">{formatCurrency(p.remaining_balance)}</TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedPO(p)}
                          className="text-xs text-blue-400 hover:text-blue-300 h-7"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" /> View PO
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleOpenUploadModal(p)}
                          className="bg-amber-400 text-slate-950 hover:bg-amber-300 font-semibold text-xs h-7"
                        >
                          <FilePlus className="w-3.5 h-3.5 mr-1" /> Submit Invoice
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {activeTab === 'invoices' && (
          <div className="space-y-4 animate-fade-in">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <Receipt className="w-5 h-5 text-amber-400" /> Submitted Invoices
            </h2>
            <div className="border border-border rounded-2xl overflow-hidden bg-card/50">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border hover:bg-transparent">
                    <TableHead className="text-xs text-muted-foreground">Invoice Number</TableHead>
                    <TableHead className="text-xs text-muted-foreground">PO Number</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Invoice Date</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">Amount</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Status</TableHead>
                    <TableHead className="text-xs text-muted-foreground text-right">Document</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                        No invoices submitted yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    invoices.map(inv => (
                      <TableRow key={inv.invoice_id} className="border-b border-border hover:bg-card/80">
                        <TableCell className="font-semibold text-xs text-foreground">{inv.invoice_number}</TableCell>
                        <TableCell className="text-xs text-foreground/80 font-mono">{inv.po_no}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{inv.invoice_date}</TableCell>
                        <TableCell className="text-xs text-foreground font-bold text-right">{formatCurrency(inv.invoice_total)}</TableCell>
                        <TableCell>
                          <div>
                            {getStatusBadge(inv.status)}
                            {inv.rejection_reason ? (
                              <span className="block text-[11px] text-red-400 mt-0.5">Reason: {inv.rejection_reason}</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <button
                            type="button"
                            onClick={() => handleDownloadInvoice(inv)}
                            disabled={downloadingInvId === inv.invoice_id}
                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 font-medium disabled:opacity-50 transition-colors"
                          >
                            {downloadingInvId === inv.invoice_id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            PDF
                          </button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="max-w-2xl bg-card/60 border border-border rounded-2xl p-6 space-y-4 animate-fade-in">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2 border-b border-border pb-3">
              <ShieldCheck className="w-5 h-5 text-amber-400" /> Vendor Account Profile
            </h2>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-muted-foreground font-medium block">Legal Entity Name</span>
                <span className="text-foreground font-bold text-sm">{vendorSession.vendor_name}</span>
              </div>
              <div>
                <span className="text-muted-foreground font-medium block">Vendor Code</span>
                <span className="text-amber-400 font-mono font-bold text-sm">{vendorSession.vendor_code}</span>
              </div>
              <div>
                <span className="text-muted-foreground font-medium block">GSTIN</span>
                <span className="text-foreground font-mono">{vendorSession.gstin || 'N/A'}</span>
              </div>
              <div>
                <span className="text-muted-foreground font-medium block">PAN</span>
                <span className="text-foreground font-mono">{vendorSession.pan || 'N/A'}</span>
              </div>
              <div>
                <span className="text-muted-foreground font-medium block">Account Email</span>
                <span className="text-foreground">{vendorSession.email}</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* PO View Modal */}
      {selectedPO && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground font-mono">PO Details: {selectedPO.po_no}</h3>
              <Button variant="ghost" size="sm" onClick={() => setSelectedPO(null)} className="text-xs">Close</Button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs bg-background p-3 rounded-lg border border-border">
              <div><span className="text-muted-foreground">Date:</span> <p className="font-semibold text-foreground">{selectedPO.po_date}</p></div>
              <div><span className="text-muted-foreground">Project:</span> <p className="font-semibold text-foreground">{selectedPO.project || 'General'}</p></div>
              <div><span className="text-muted-foreground">PO Total:</span> <p className="font-bold text-amber-400">{formatCurrency(selectedPO.revised_po_value || selectedPO.po_value)}</p></div>
            </div>
            <div className="flex justify-end">
              <Button
                onClick={() => { const po = selectedPO; setSelectedPO(null); handleOpenUploadModal(po); }}
                className="bg-amber-400 text-slate-950 hover:bg-amber-300 font-bold text-xs"
              >
                <FilePlus className="w-3.5 h-3.5 mr-1" /> Submit Invoice for this PO
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Upload Modal */}
      {uploadModalOpen && targetPO && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl animate-fade-in">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2 border-b border-border pb-3">
              <FilePlus className="w-4 h-4 text-amber-400" /> Submit Invoice against PO: <span className="font-mono text-amber-400">{targetPO.po_no}</span>
            </h3>

            <form onSubmit={handleInvoiceUploadSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground block mb-1 font-medium">Invoice Number *</label>
                  <input
                    type="text"
                    required
                    value={uploadForm.invoiceNumber}
                    onChange={(e) => setUploadForm({ ...uploadForm, invoiceNumber: e.target.value })}
                    placeholder="e.g. INV-2026-001"
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1 font-medium">Invoice Date *</label>
                  <input
                    type="date"
                    required
                    value={uploadForm.invoiceDate}
                    onChange={(e) => setUploadForm({ ...uploadForm, invoiceDate: e.target.value })}
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground block mb-1 font-medium">Subtotal (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={uploadForm.subtotal}
                    onChange={(e) => setUploadForm({ ...uploadForm, subtotal: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1 font-medium">Tax Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={uploadForm.taxAmount}
                    onChange={(e) => setUploadForm({ ...uploadForm, taxAmount: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1 font-medium">Invoice Total (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={uploadForm.invoiceTotal}
                    onChange={(e) => setUploadForm({ ...uploadForm, invoiceTotal: e.target.value })}
                    placeholder="0.00"
                    className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400 font-bold text-amber-400"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-muted-foreground block mb-1 font-medium">Invoice PDF Document *</label>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  required
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-amber-500/10 file:text-amber-400 hover:file:bg-amber-500/20 cursor-pointer"
                />
                {selectedFile && (
                  <div className="mt-2.5 flex flex-col items-start gap-2">
                    <div className="text-xs text-emerald-400 font-mono font-bold">
                      ✓ {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </div>
                    <Button
                      type="button"
                      onClick={handleAiAutoFill}
                      disabled={aiLoading}
                      className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                    >
                      {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {aiLoading ? 'AI Reading Document...' : '✨ AI Auto-Fill Invoice Details'}
                    </Button>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs text-muted-foreground block mb-1 font-medium">Remarks</label>
                <textarea
                  rows={2}
                  value={uploadForm.remarks}
                  onChange={(e) => setUploadForm({ ...uploadForm, remarks: e.target.value })}
                  placeholder="Additional notes for procurement team..."
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onClick={() => setUploadModalOpen(false)} disabled={uploadSubmitting} className="text-xs">
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={uploadSubmitting}
                  className="bg-amber-400 text-slate-950 hover:bg-amber-300 font-bold text-xs flex items-center gap-1.5"
                >
                  {uploadSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {uploadSubmitting ? 'Submitting Invoice...' : 'Submit Invoice'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

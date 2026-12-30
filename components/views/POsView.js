'use client';

import { toast } from '../ui/Toast';
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { useAppState } from '../StateProvider';
import {
  Card, CardHeader, CardTitle, CardContent,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
  Badge, Button, Input, Select, Dialog, Textarea
} from '../ui/core';
import AttachmentsSection from '../ui/AttachmentsSection';
import { formatCurrency, formatDate } from '../../app/lib/utils';
import { isSuperAdmin } from '../../app/lib/config';
import { hasUserPermission } from '../../app/lib/permissions';
import {
  PlusCircle, Search, Receipt, Send, ShieldAlert, Plus, Trash2, Edit2,
  Eye, CheckCircle, XCircle, Clock, History, Wallet, ChevronDown, ChevronUp,
  AlertTriangle, Copy, Download
} from 'lucide-react';

import POFilters from './purchase-orders/POFilters';
import POListTable from './purchase-orders/POListTable';
import dynamic from 'next/dynamic';
import POApprovalModal from './purchase-orders/POApprovalModal';
import POHistoryModal from './purchase-orders/POHistoryModal';
import POManualPaymentModal from './purchase-orders/POManualPaymentModal';
import {
  EmailPOModal,
  ShortClosePOModal,
  DeletePOModal,
  SubmitForApprovalModal
} from './purchase-orders/POActionModals';

const POFormModal = dynamic(() => import('./purchase-orders/POFormModal'), { ssr: false });
import { GST_RATES, PAYMENT_MODES, UOM_OPTIONS } from './purchase-orders/po-constants';

// ─── Helpers ─────────────────────────────────────────────────────────────────
function getStatusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'active') return <Badge variant="success">Approved</Badge>;
  if (s === 'open') return <Badge variant="info">Open</Badge>;
  if (s === 'billed' || s === 'partially billed') return <Badge variant="info">{status}</Badge>;
  if (s === 'short closed' || s === 'short_closed' || s === 'closed') return <Badge variant="warning">Short Closed</Badge>;
  if (s === 'pending approval' || s === 'pending_approval' || s.includes('pending') || s.includes('submitted')) return <Badge variant="warning">Pending Approval</Badge>;
  if (s === 'rejected') return <Badge variant="error">Rejected</Badge>;
  return <Badge variant="default">{status || 'Draft'}</Badge>;
}

function getPaymentStatusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'fully paid')      return <Badge variant="success">Fully Paid</Badge>;
  if (s === 'partially paid')  return <Badge variant="warning">Partially Paid</Badge>;
  return <Badge variant="default">Unpaid</Badge>;
}

function calcItem(item) {
  const qty  = Number(item?.quantity || item?.qty) || 0;
  const rate = Number(item?.rate) || 0;
  const gst  = Number(item?.gstPct) || 0;
  const gross = qty * rate;
  const gstAmt = Math.round(gross * gst / 100);
  return { gross, gstAmt, total: gross + gstAmt };
}

function getVendorSelectValue(vendor, index = 0) {
  if (vendor?.recordId !== undefined && vendor?.recordId !== null) return `id:${vendor.recordId}`;
  return `legacy:${vendor?.code || ''}:${vendor?.name || ''}:${index}`;
}

function findVendorBySelection(vendors, selection) {
  const indexed = vendors.map((vendor, index) => ({ vendor, index }));
  return indexed.find(({ vendor, index }) => getVendorSelectValue(vendor, index) === selection)?.vendor || null;
}

function findVendorSelection(vendors, code, name) {
  const indexed = vendors.map((vendor, index) => ({ vendor, index }));
  const match = indexed.find(({ vendor }) => vendor?.code === code && (!name || vendor?.name === name || vendor?.legalName === name))
    || indexed.find(({ vendor }) => name && (vendor?.name === name || vendor?.legalName === name))
    || indexed.find(({ vendor }) => vendor?.code === code)
    || indexed[0];
  return match ? getVendorSelectValue(match.vendor, match.index) : '';
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function POsView() {
  const { pos, setPos, vendors, projects, user, call, refreshData, tdsSections, hasMorePOs, loadMorePOs } = useAppState();
  const [searchQuery, setSearchQuery] = useState('');
  const [openActionMenuPoNo, setOpenActionMenuPoNo] = useState(null);
  const [poDateSortDir, setPoDateSortDir] = useState('desc');
  const [statusFilter, setStatusFilter] = useState('all');
  const [exportingPOs, setExportingPOs] = useState(false);

  // ── PO Form Modal ──
  const [modalOpen, setModalOpen]       = useState(false);
  const [editingPoNo, setEditingPoNo]   = useState(null);
  const [editingPO, setEditingPO]       = useState(null); // full PO data when editing

  // PO form fields
  const [poNo, setPoNo]                 = useState('');
  const [project, setProject]           = useState('');
  const [vendorCode, setVendorCode]     = useState('');
  const [poDate, setPoDate]             = useState(new Date().toISOString().substring(0, 10));
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [category, setCategory]         = useState('Goods');
  const [gstMode, setGstMode]           = useState('inter');
  const [items, setItems]               = useState([{ description: '', hsnSac: '', quantity: 1, unit: 'Nos', rate: 0, gstPct: 18 }]);
  const [tdsSection, setTdsSection]     = useState('');
  const [tdsPct, setTdsPct]             = useState(0);
  const [terms, setTerms]               = useState('');
  const [paymentDeliveryTerms, setPaymentDeliveryTerms] = useState('');
  const [generalTerms, setGeneralTerms]                 = useState('');
  const [savingGlobalTerms, setSavingGlobalTerms]       = useState(false);
  const [notes, setNotes]               = useState('');
  const [formError, setFormError]       = useState(null);
  const [submitting, setSubmitting]     = useState(false);

  // ── Approval Modal ──
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [approvalTarget, setApprovalTarget]       = useState(null);
  const [approvalAction, setApprovalAction]       = useState('approve');
  const [approvalRemarks, setApprovalRemarks]     = useState('');
  const [approvingPO, setApprovingPO]             = useState(false);

  // ── History Modal ──
  const [historyModalOpen, setHistoryModalOpen]   = useState(false);
  const [historyTrail, setHistoryTrail]           = useState([]);
  const [loadingHistory, setLoadingHistory]       = useState(false);
  const [historyTarget, setHistoryTarget]         = useState(null);

  // ── Payment Panel (inside Edit Modal) ──
  const [paymentData, setPaymentData]             = useState(null); // { payments, summary }
  const [loadingPayments, setLoadingPayments]     = useState(false);
  const [showPayments, setShowPayments]           = useState(false);

  // ── Manual Payment Modal ──
  const [manualPayModalOpen, setManualPayModalOpen] = useState(false);
  const [mpDate, setMpDate]     = useState(new Date().toISOString().substring(0, 10));
  const [mpAmount, setMpAmount] = useState('');
  const [mpMode, setMpMode]     = useState('Bank Transfer');
  const [mpUtr, setMpUtr]       = useState('');
  const [mpBank, setMpBank]     = useState('');
  const [mpRef, setMpRef]       = useState('');
  const [mpRemarks, setMpRemarks] = useState('');
  const [mpError, setMpError]   = useState(null);

  // ── PO Action Modals (replaces native alert/confirm/prompt) ──
  const [emailModalPO, setEmailModalPO]         = useState(null);
  const [defaultEmail, setDefaultEmail]         = useState('');
  const [sendingPOEmail, setSendingPOEmail]     = useState(false);

  const [shortClosePO, setShortClosePO]         = useState(null);
  const [shortClosingPO, setShortClosingPO]     = useState(false);

  const [deletePO, setDeletePO]                 = useState(null);
  const [deletingPO, setDeletingPO]             = useState(false);

  const [submitApprovalPO, setSubmitApprovalPO] = useState(null);
  const [submittingApprovalPO, setSubmittingApprovalPO] = useState(false);
  const [mpSubmitting, setMpSubmitting] = useState(false);

  // ── User Roles ──
  const isSuper       = isSuperAdmin(user?.email);
  const roles        = isSuper ? Array.from(new Set([...(user?.roles || []), 'admin', 'director', 'finance', 'procurement', 'proc', 'accountant', 'maker'])) : (user?.roles || []);
  const isProcurement = isSuper || roles.some(role => ['proc', 'procurement', 'maker'].includes(role));
  const isAdmin      = isSuper || roles.includes('admin');
  const isDirector   = isSuper || roles.includes('director');
  const isFinance    = isSuper || roles.includes('finance');
  const isAccountant = isSuper || roles.includes('accountant');
  const canCreate    = isProcurement || isAdmin || isDirector;
  const canApprove   = isSuper || (user?.permissions?.pts_po_approve !== false && (hasUserPermission(user, 'pts_po_approve') || isDirector || isAdmin || isFinance));
  const canManualPay = isAccountant || isAdmin; // Manual Payment: Accountant role only (+ Admin)

  // ── Derived Totals ──
  const summaryTotals = items.reduce((acc, item) => {
    const { gross, gstAmt, total } = calcItem(item);
    return { subtotal: acc.subtotal + gross, gstTotal: acc.gstTotal + gstAmt, grandTotal: acc.grandTotal + total };
  }, { subtotal: 0, gstTotal: 0, grandTotal: 0 });

  const tdsAmount = Math.round(summaryTotals.subtotal * (tdsPct / 100));
  const netPayable = summaryTotals.grandTotal - tdsAmount;

  // ── Filtered POs ──
  // ── Filtered POs ──
  const filteredPOs = useMemo(() => {
    return pos.filter(po => {
      const q = searchQuery.toLowerCase();
      return (po.po_no || '').toLowerCase().includes(q) ||
             (po.vendor_name || '').toLowerCase().includes(q) ||
             (po.project || '').toLowerCase().includes(q);
    }).sort((a, b) => {
      const aTime = new Date(a.po_date || '1900-01-01').getTime() || 0;
      const bTime = new Date(b.po_date || '1900-01-01').getTime() || 0;
      if (aTime === bTime) return String(b.po_no || '').localeCompare(String(a.po_no || ''));
      return poDateSortDir === 'desc' ? bTime - aTime : aTime - bTime;
    });
  }, [pos, searchQuery, poDateSortDir]);

  const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

  const handleExportPOs = async () => {
    setExportingPOs(true);
    try {
      let fullList = [];
      if (typeof call === 'function') {
        const res = await call('getPOsOnly', { limit: 0, offset: 0 });
        if (res && Array.isArray(res.pos) && res.pos.length > 0) {
          fullList = res.pos;
        }
      }
      if (!fullList.length) fullList = pos || [];

      const q = (searchQuery || '').trim().toLowerCase();
      let list = fullList.filter(po => {
        if (!q) return true;
        return (po.po_no || '').toLowerCase().includes(q) ||
               (po.vendor_name || '').toLowerCase().includes(q) ||
               (po.project || '').toLowerCase().includes(q);
      });

      if (statusFilter === 'pending') {
        list = list.filter(p => {
          const s = String(p.status || '').toLowerCase();
          const as = String(p.approval_status || '').toLowerCase();
          return s.includes('pending') || s.includes('submitted') || s === 'under approval' ||
                 as.includes('pending') || as.includes('submitted') || as === 'under approval';
        });
      } else if (statusFilter === 'approved') {
        list = list.filter(p => {
          const s = String(p.status || '').toLowerCase();
          const as = String(p.approval_status || '').toLowerCase();
          return as === 'approved' || s === 'approved' || s === 'active' || s === 'open' || s === 'partially billed' || s === 'billed';
        });
      } else if (statusFilter === 'paid') {
        list = list.filter(p => {
          const ps = String(p.payment_status || '').toLowerCase();
          return ps === 'fully paid' || ps === 'paid';
        });
      } else if (statusFilter === 'closed') {
        list = list.filter(p => {
          const s = String(p.status || '').toLowerCase();
          const as = String(p.approval_status || '').toLowerCase();
          return s === 'short closed' || s === 'short_closed' || s === 'closed' || as === 'short closed' || as === 'short_closed' || as === 'closed';
        });
      }

      list = list.sort((a, b) => {
        const aTime = new Date(a.po_date || '1900-01-01').getTime() || 0;
        const bTime = new Date(b.po_date || '1900-01-01').getTime() || 0;
        if (aTime === bTime) return String(b.po_no || '').localeCompare(String(a.po_no || ''));
        return poDateSortDir === 'desc' ? bTime - aTime : aTime - bTime;
      });

      const headers = [
        'PO Number',
        'PO Date',
        'Vendor',
        'Project',
        'Status',
        'Payment Status',
        'PO Value',
        'Invoice Received',
        'Invoice Count',
        'Paid Amount',
        'Balance',
        'Expected Delivery',
        'Category'
      ];
      const rows = list.map(po => {
        const poValue = Number(po.po_value || 0);
        const paid = Number(po.paid || 0);
        const totalInvoiced = Number(po.total_invoiced || 0);
        const invoiceCount = Number(po.invoice_count || 0);
        const s = String(po.status || '').toLowerCase();
        const as = String(po.approval_status || '').toLowerCase();
        const isShortClosed = s === 'short closed' || s === 'short_closed' || s === 'closed' || as === 'short closed' || as === 'short_closed' || as === 'closed';
        return [
          po.po_no || '',
          po.po_date ? formatDate(po.po_date) : '',
          po.vendor_name || po.vendor_key || '',
          po.project || '',
          po.status || po.approval_status || 'Draft',
          po.payment_status || 'Unpaid',
          poValue,
          totalInvoiced,
          invoiceCount,
          paid,
          isShortClosed ? 0 : (poValue - paid),
          po.expected_delivery_date ? formatDate(po.expected_delivery_date) : '',
          po.category || ''
        ];
      });

      const csv = [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Purchase_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setExportingPOs(false);
    }
  };

  // ─── Open Create / Edit Modal ──────────────────────────────────────────────
  const handleOpenModal = useCallback(async (existingPoNo = null) => {
    const poToLoad = typeof existingPoNo === 'string' ? existingPoNo : null;

    if (poToLoad) {
      setSubmitting(true);
      try {
        const localPO = pos.find(p => p.po_no === poToLoad) || {};
        const [itemsRes, paymentsRes] = await Promise.all([
          call('getPOItems', poToLoad),
          call('getPOPayments', poToLoad)
        ]);
        const poDetails = { ...localPO, items: itemsRes || [] };
        if (poDetails) {
          setEditingPoNo(poToLoad);
          setEditingPO(poDetails);
          setPoNo(poDetails.po_no);
          setProject(poDetails.project || '');
          setVendorCode(findVendorSelection(vendors, poDetails.vendor_key || '', poDetails.vendor_name || ''));
          setPoDate(poDetails.po_date || new Date().toISOString().substring(0, 10));
          setExpectedDelivery(poDetails.expected_delivery_date || '');
          setCategory(poDetails.category || 'Goods');
          setGstMode(poDetails.gst_mode || 'inter');
          setItems(poDetails.items?.length
            ? poDetails.items.map(it => ({
                boq_item_id: it.boq_item_id, boq_id: it.boq_id, boq_version_id: it.boq_version_id,
                description: it.description || '',
                hsnSac: it.hsnSac || it.hsn_sac || '',
                quantity: it.quantity || it.qty || 1,
                unit: it.unit || it.uom || 'Nos',
                rate: it.rate || 0,
                gstPct: (it.gstPct !== undefined && it.gstPct !== null) ? Number(it.gstPct) : ((it.tax_pct !== undefined && it.tax_pct !== null) ? Number(it.tax_pct) : 18)
              }))
            : [{ description: '', hsnSac: '', quantity: 1, unit: 'Nos', rate: 0, gstPct: 18 }]
          );
          setTdsSection(poDetails.tds_section || '');
          setTdsPct(Number(poDetails.tds_pct) || 0);
          setTerms(poDetails.terms || '');
          setPaymentDeliveryTerms(poDetails.payment_delivery_terms || poDetails.terms || '');
          setGeneralTerms(poDetails.general_terms || '');
          setNotes(poDetails.notes || '');
          setPaymentData(paymentsRes || null);
          setShowPayments(false);
          setFormError(null);
          setModalOpen(true);
        }
      } catch (err) {
        toast.error('Failed to load PO: ' + err.message);
      } finally {
        setSubmitting(false);
      }
    } else {
      setEditingPoNo(null);
      setEditingPO(null);
      setProject(projects[0]?.name || '');
      setVendorCode(findVendorSelection(vendors, vendors[0]?.code || '', vendors[0]?.name || ''));
      setPoDate(new Date().toISOString().substring(0, 10));
      setExpectedDelivery('');
      setCategory('Goods');
      setGstMode('inter');
      setItems([{ description: '', hsnSac: '', quantity: 1, unit: 'Nos', rate: 0, gstPct: 18 }]);
      const defaultTds = tdsSections?.find(s => s.is_default);
      setTdsSection(defaultTds?.section_code || '');
      setTdsPct(defaultTds?.rate || 0);
      setTerms('');
      setPaymentDeliveryTerms('');
      call('getDefaultPOGeneralTerms')
        .then(def => setGeneralTerms(def || ''))
        .catch(() => setGeneralTerms(''));
      setNotes('');
      setPaymentData(null);
      setShowPayments(false);
      setPoNo('');
      setFormError(null);
      setModalOpen(true);
      call('getNextPONumber')
        .then(nextNo => setPoNo(nextNo || ''))
        .catch(() => setPoNo(''));
    }
  }, [call, projects, vendors, tdsSections]);

  const handleApplyDefaultGeneralTerms = async () => {
    try {
      const defTerms = await call('getDefaultPOGeneralTerms');
      if (defTerms) {
        setGeneralTerms(defTerms);
        toast('Loaded global default General Terms & Conditions');
      }
    } catch (e) {
      toast.error('Failed to load global default terms: ' + e.message);
    }
  };

  const handleSaveGlobalGeneralTerms = async () => {
    if (!generalTerms.trim()) {
      toast.error('General terms cannot be empty');
      return;
    }
    setSavingGlobalTerms(true);
    try {
      await call('setDefaultPOGeneralTerms', generalTerms.trim());
      toast.success('Saved General Terms & Conditions as Global Default for all POs!');
    } catch (e) {
      toast.error('Failed to save global default terms: ' + e.message);
    } finally {
      setSavingGlobalTerms(false);
    }
  };

  // ── Keyboard shortcut: G → O → N opens New PO modal ──
  useEffect(() => {
    const handler = () => { if (canCreate) handleOpenModal(); };
    window.addEventListener('lx:new-po', handler);
    return () => window.removeEventListener('lx:new-po', handler);
  }, [canCreate, handleOpenModal]);

  // ─── Item Handlers ────────────────────────────────────────────────────────
  const handleAddItemLine    = () => setItems([...items, { description: '', hsnSac: '', quantity: 1, unit: 'Nos', rate: 0, gstPct: 18 }]);
  const handleRemoveItemLine = (idx) => { if (items.length > 1) setItems(items.filter((_, i) => i !== idx)); };
  const handleItemChange     = (idx, field, value) => {
    const n = [...items]; n[idx] = { ...n[idx], [field]: value }; setItems(n);
  };
  const handleTdsSectionChange = (code) => {
    setTdsSection(code);
    setTdsPct(tdsSections?.find(s => s.section_code === code)?.rate || 0);
  };

  // Helper to render exact HTML PO sheet (/po/[poNo]) to PDF using hidden iframe + html2pdf.js
  const generatePOPdfFromHtml = async (poNumber) => {
    if (typeof window === 'undefined') {
      throw new Error('PDF generation is only available in the browser.');
    }
    const html2pdf = (await import('html2pdf.js')).default;
    const encodedPoNo = encodeURIComponent(poNumber);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '-9999px';
    iframe.style.width = '720px';
    iframe.style.height = '1200px';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('PO print page load timeout')), 20000);
        iframe.onload = () => { clearTimeout(timeout); resolve(); };
        iframe.onerror = () => { clearTimeout(timeout); reject(new Error('PO print page load error')); };
        iframe.src = `/po/${encodedPoNo}`;
      });

      const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;

      // Brief settle time for styles/base64 images without blocking unnecessarily
      await new Promise(r => setTimeout(r, 150));
      if (iframeDoc.fonts?.ready) {
        await Promise.race([iframeDoc.fonts.ready.catch(() => {}), new Promise(r => setTimeout(r, 800))]);
      }
      const imgs = Array.from(iframeDoc.querySelectorAll('img'));
      await Promise.all(
        imgs.map(img => {
          if (img.complete) return Promise.resolve();
          return new Promise(resolve => {
            img.onload = resolve;
            img.onerror = resolve;
          });
        })
      );

      const sheetEl = iframeDoc.querySelector('.printable-sheet');
      if (!sheetEl) {
        throw new Error(`Could not locate printable sheet for PO ${poNumber}.`);
      }

      const opt = {
        margin: [5, 8, 5, 8],
        filename: `${poNumber.replace(/\//g, '_')}.pdf`,
        image: { type: 'jpeg', quality: 0.85 },
        pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' },
        html2canvas: {
          scale: 1.5,
          useCORS: true,
          logging: false,
          backgroundColor: '#ffffff',
          windowWidth: 720,
          onclone: (clonedDoc) => {
            const style = clonedDoc.createElement('style');
            style.textContent = `
              html, body { background: #ffffff !important; padding: 0 !important; margin: 0 !important; }
              .no-print { display: none !important; }
              img { display: inline-block; vertical-align: middle; }
              .printable-sheet {
                border: none !important;
                box-shadow: none !important;
                padding: 0 !important;
                margin: 0 !important;
                max-width: none !important;
                width: 100% !important;
              }
              .printable-sheet th, .printable-sheet td { vertical-align: middle !important; line-height: 1.35 !important; }
            `;
            clonedDoc.head.appendChild(style);
          }
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      const pdfDataUri = await html2pdf().from(sheetEl).set(opt).outputPdf('datauristring');
      if (!pdfDataUri || !pdfDataUri.includes('base64,')) {
        throw new Error('Generated PDF data was empty.');
      }

      const content = pdfDataUri.split('base64,')[1];
      if (!content || content.length < 500) {
        throw new Error('Generated PDF attachment is invalid or too small.');
      }
      // Keep JSON RPC body safely under Vercel Hobby's 4.5 MB limit
      if (content.length > 4 * 1024 * 1024) {
        throw new Error('Generated PO PDF exceeds 4 MB upload limit. Please reduce embedded image size.');
      }

      return {
        filename: `${poNumber.replace(/\//g, '_')}.pdf`,
        content
      };
    } finally {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }
  };


  const handleSendPOEmail = (poNumber) => {
    const poObj = pos.find(p => p.po_no === poNumber) || { po_no: poNumber };
    const vendorCode = poObj?.vendor_key || poObj?.vendor_code;
    const vendor = vendors.find(v => v.code === vendorCode || (v.name && v.name === poObj?.vendor_name));
    const masterEmail = vendor?.email || poObj?.vendor_email || '';
    setDefaultEmail(masterEmail);
    setEmailModalPO(poObj);
  };

  const handleConfirmSendPOEmail = async (email) => {
    if (!emailModalPO) return;
    const poNumber = emailModalPO.po_no;
    // Close dialog immediately so UI never feels frozen during PDF generation + email send
    setEmailModalPO(null);
    setSendingPOEmail(true);
    toast(`Generating official PO ${poNumber} PDF & sending email...`);
    // Yield one frame so dialog close paints smoothly before html2canvas work starts
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      const clientPdfAttachment = await generatePOPdfFromHtml(poNumber);
      const res = await call('sendPOToVendor', poNumber, email, clientPdfAttachment);
      toast.success(`PO ${poNumber} emailed successfully to ${res?.email || email}.`);
    } catch (e) {
      toast.error('Failed to send PO via email: ' + (e.message || 'Unknown error'));
    } finally {
      setSendingPOEmail(false);
    }
  };

  // ─── Save PO ──────────────────────────────────────────────────────────────
  const handleSavePO = async (e) => {
    e.preventDefault();
    if (!poNo) { setFormError('PO Number is required.'); return; }
    if (!project) {
      setFormError('Please select a project.');
      return;
    }
    if (items.length === 0 || items.some(i => !i.description || Number(i.rate) <= 0)) {
      setFormError('All items must have a description and rate > 0.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const selectedVendor = findVendorBySelection(vendors, vendorCode);
      const selectedVendorCode = selectedVendor?.code || '';
      const payload = {
        poNo: poNo.trim(), project, poDate,
        expectedDeliveryDate: expectedDelivery,
        category, vendorCode: selectedVendorCode,
        vendor_key: selectedVendorCode,
        vendorName: selectedVendor?.name || '',
        vendor: selectedVendor?.name || '',
        poValue: netPayable, grandTotal: netPayable,
        subtotal: summaryTotals.subtotal,
        gst_total: summaryTotals.gstTotal,
        tds_section: tdsSection, tdsSection,
        tds_pct: tdsPct, tdsPct,
        tds_amount: tdsAmount,
        gst_mode: gstMode,
        terms: (paymentDeliveryTerms.trim() || terms.trim()),
        paymentDeliveryTerms: paymentDeliveryTerms.trim(),
        payment_delivery_terms: paymentDeliveryTerms.trim(),
        generalTerms: generalTerms.trim(),
        general_terms: generalTerms.trim(),
        notes: notes.trim(),
        status: 'Draft',
        expectedVersion: editingPO?.version,
        items: items.map(item => {
          const { gstAmt, total } = calcItem(item);
          return {
            description: item.description,
            hsn_sac: item.hsnSac,
            qty: Number(item.quantity), unit: item.unit || 'Nos', rate: Number(item.rate),
            tax_pct: (item.gstPct !== undefined && item.gstPct !== null) ? Number(item.gstPct) : 18,
            gst_amount: gstAmt, amount: total,
            boq_item_id: item.boq_item_id || null,
            boq_id: item.boq_id || null,
            boq_version_id: item.boq_version_id || null
          };
        })
      };

      let result;
      if (editingPoNo) {
        // Remove optimistic update for editing as well to be completely safe against render crashes
        result = await call('updatePOFull', editingPoNo, payload);
        let msg = `Purchase Order ${editingPoNo} updated.`;
        if (result?.newStatus && result.newStatus !== (editingPO?.approval_status || editingPO?.status)) {
          msg += `\n\nNote: Approved PO was modified — status set to ${result.newStatus} and sent for approval again.`;
        }
        toast(msg);
      } else {
        await call('savePO', payload);
        toast('Purchase Order created as Draft. Submit for approval from the PO list.');
      }
      await refreshData();
      setModalOpen(false);
    } catch (err) {
      setFormError(err.message || 'Failed to save Purchase Order.');
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Approval handlers ────────────────────────────────────────────────────
  const handleOpenApproval = (po, action) => {
    setApprovalTarget(po); setApprovalAction(action);
    setApprovalRemarks(''); setApprovalModalOpen(true);
  };

  const handleApprovalSubmit = async (e) => {
    e.preventDefault();
    if (!approvalTarget) return;
    setApprovingPO(true);
    try {
      await call('approvePO', approvalTarget.po_no, approvalAction, approvalRemarks);
      await refreshData();
      setApprovalModalOpen(false);
      toast(`PO ${approvalTarget.po_no} has been ${approvalAction === 'approve' ? 'Approved' : 'Rejected'}.`);
    } catch (err) { toast.error('Failed: ' + err.message); }
    finally { setApprovingPO(false); }
  };

  const handleSubmitForApproval = (poNumber) => {
    const poObj = pos.find(p => p.po_no === poNumber) || { po_no: poNumber };
    setSubmitApprovalPO(poObj);
  };

  const handleConfirmSubmitForApproval = async () => {
    if (!submitApprovalPO) return;
    const poNumber = submitApprovalPO.po_no;
    setSubmittingApprovalPO(true);
    try {
      await call('submitPOForApproval', poNumber);
      await refreshData();
      toast.success(`PO ${poNumber} submitted for approval.`);
      setSubmitApprovalPO(null);
    } catch (err) { toast.error('Failed: ' + err.message); }
    finally { setSubmittingApprovalPO(false); }
  };

  const handleDeletePO = (poNumber) => {
    const poObj = pos.find(p => p.po_no === poNumber) || { po_no: poNumber };
    setDeletePO(poObj);
  };

  const handleConfirmDeletePO = async () => {
    if (!deletePO) return;
    const poNumber = deletePO.po_no;
    setDeletingPO(true);
    try {
      await call('deletePOFull', poNumber);
      await refreshData();
      toast.success(`PO ${poNumber} deleted.`);
      setDeletePO(null);
    } catch (err) { toast.error('Failed: ' + err.message); }
    finally { setDeletingPO(false); }
  };

  const handleShortClosePO = (poNumberOrObj) => {
    const poNumber = typeof poNumberOrObj === 'object' ? poNumberOrObj.po_no : poNumberOrObj;
    const poObj = pos.find(p => p.po_no === poNumber) || (typeof poNumberOrObj === 'object' ? poNumberOrObj : { po_no: poNumber });
    setShortClosePO(poObj);
  };

  const handleConfirmShortClosePO = async (optionsOrRemarks) => {
    if (!shortClosePO) return;
    const poNumber = shortClosePO.po_no;
    setShortClosingPO(true);
    try {
      await call('shortClosePO', poNumber, optionsOrRemarks);
      await refreshData();
      const revisedVal = typeof optionsOrRemarks === 'object' ? optionsOrRemarks.finalPoValue : undefined;
      const msg = revisedVal !== undefined
        ? `PO #${poNumber} short closed successfully at ₹${Number(revisedVal).toLocaleString('en-IN')}.`
        : `PO #${poNumber} short closed successfully.`;
      toast.success(msg);
      setShortClosePO(null);
    } catch (err) {
      toast.error('Failed to short close PO: ' + err.message);
    } finally {
      setShortClosingPO(false);
    }
  };

  const handleDuplicatePO = async (po) => {
    try {
      const details = await call('getPOFullDetails', po.po_no);
      if (!details) throw new Error("Could not load PO details");
      setEditingPoNo(null);
      setEditingPO(null);
      setPoNo(`${po.po_no}-DUP`);
      setProject(details.project || '');
      setVendorCode(findVendorSelection(vendors, details.vendor_key || '', details.vendor_name || ''));
      setPoDate(new Date().toISOString().substring(0, 10));
      setExpectedDelivery(details.expected_delivery_date || '');
      setCategory(details.category || 'Goods');
      setGstMode(details.gst_mode || 'inter');
      setTerms(details.terms || '');
      setPaymentDeliveryTerms(details.payment_delivery_terms || details.terms || '');
      setGeneralTerms(details.general_terms || '');
      setNotes(details.notes || '');
      setItems(details.items.map(it => ({
        description: it.description || '',
        hsnSac: it.hsn_sac || '',
        quantity: it.qty || 1,
        unit: it.unit || 'Nos',
        rate: it.rate || 0,
        gstPct: (it.tax_pct !== undefined && it.tax_pct !== null) ? Number(it.tax_pct) : 18
      })));
      setTdsSection(details.tds_section || '');
      setTdsPct(details.tds_pct || 0);
      setFormError(null);
      setModalOpen(true);
    } catch (err) {
      toast.error("Failed to duplicate PO: " + err.message);
    }
  };

  // ─── History ──────────────────────────────────────────────────────────────
  const handleViewPOHistory = async (po) => {
    setHistoryTarget(po); setLoadingHistory(true);
    setHistoryTrail([]); setHistoryModalOpen(true);
    try {
      const h = await call('getPOApprovalHistory', po.po_no);
      setHistoryTrail(h || []);
    } catch (e) { console.error(e); }
    finally { setLoadingHistory(false); }
  };

  // Reloads the history trail in-place after a comment is added (no modal close needed)
  const handlePOCommentAdded = async (po) => {
    try {
      const h = await call('getPOApprovalHistory', po.po_no);
      setHistoryTrail(h || []);
    } catch (e) { console.error('Failed to reload PO history:', e); }
  };

  // ─── Reload Payments (inside modal) ──────────────────────────────────────
  const reloadPayments = useCallback(async (poNumber) => {
    if (!poNumber) return;
    setLoadingPayments(true);
    try {
      const res = await call('getPOPayments', poNumber);
      setPaymentData(res);
    } catch (e) { console.error(e); }
    finally { setLoadingPayments(false); }
  }, [call]);

  // ─── Manual Payment Submit ────────────────────────────────────────────────
  const handleManualPaySubmit = async (e) => {
    e.preventDefault();
    if (!mpAmount || Number(mpAmount) <= 0) { setMpError('Amount must be greater than zero.'); return; }
    if (!mpDate) { setMpError('Payment date is required.'); return; }
    setMpSubmitting(true); setMpError(null);
    try {
      await call('addManualPayment', {
        poNo: editingPoNo,
        paymentDate: mpDate,
        amount: Number(mpAmount),
        paymentMode: mpMode,
        utrRef: mpUtr.trim(),
        bankName: mpBank.trim(),
        referenceNo: mpRef.trim(),
        remarks: mpRemarks.trim()
      });
      await reloadPayments(editingPoNo);
      await refreshData();
      setManualPayModalOpen(false);
      // Reset fields
      setMpDate(new Date().toISOString().substring(0, 10));
      setMpAmount(''); setMpMode('Bank Transfer');
      setMpUtr(''); setMpBank(''); setMpRef(''); setMpRemarks('');
    } catch (err) {
      setMpError(err.message || 'Failed to record payment.');
    } finally { setMpSubmitting(false); }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-8 animate-fade-in font-sans">
      {/* Header / Filters */}

      <POFilters
        pos={pos}
        canCreate={canCreate}
        filteredPOs={filteredPOs}
        handleExportPOs={handleExportPOs}
        exportingPOs={exportingPOs}
        handleOpenModal={handleOpenModal}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
      />

      {/* PO Table */}
      <POListTable
        filteredPOs={filteredPOs}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        poDateSortDir={poDateSortDir} setPoDateSortDir={setPoDateSortDir}
        openActionMenuPoNo={openActionMenuPoNo} setOpenActionMenuPoNo={setOpenActionMenuPoNo}
        canCreate={canCreate} canApprove={canApprove} canManualPay={canManualPay} isAdmin={isAdmin}
        handleOpenModal={handleOpenModal} handleSubmitForApproval={handleSubmitForApproval}
        handleOpenApproval={handleOpenApproval} handleDuplicatePO={handleDuplicatePO} handleDeletePO={handleDeletePO}
        handleShortClosePO={handleShortClosePO}
        reloadPayments={reloadPayments} setMpDate={setMpDate} setMpAmount={setMpAmount}
        setMpMode={setMpMode} setMpUtr={setMpUtr} setMpBank={setMpBank} setMpRef={setMpRef}
        setMpRemarks={setMpRemarks} setMpError={setMpError} setManualPayModalOpen={setManualPayModalOpen}
        setEditingPoNo={setEditingPoNo}
        handleViewPOHistory={handleViewPOHistory}
        handleSendPOEmail={handleSendPOEmail}
        getStatusBadge={getStatusBadge} getPaymentStatusBadge={getPaymentStatusBadge}
        hasMorePOs={hasMorePOs} loadMorePOs={loadMorePOs}
        call={call}
      />


      <POFormModal
        modalOpen={modalOpen} setModalOpen={setModalOpen} editingPoNo={editingPoNo}
        projects={projects} editingPO={editingPO} calcItem={calcItem}
        tdsPct={tdsPct} setTdsPct={setTdsPct} getPaymentStatusBadge={getPaymentStatusBadge}
        poNo={poNo} setPoNo={setPoNo} project={project} setProject={setProject}
        vendorCode={vendorCode} setVendorCode={setVendorCode} vendors={vendors}
        poDate={poDate} setPoDate={setPoDate} expectedDelivery={expectedDelivery} setExpectedDelivery={setExpectedDelivery}
        category={category} setCategory={setCategory} items={items} setItems={setItems} handleItemChange={handleItemChange}
        handleRemoveItemLine={handleRemoveItemLine} handleAddItemLine={handleAddItemLine}
        tdsSection={tdsSection} handleTdsSectionChange={handleTdsSectionChange}
        gstMode={gstMode} setGstMode={setGstMode} terms={terms} setTerms={setTerms}
        paymentDeliveryTerms={paymentDeliveryTerms} setPaymentDeliveryTerms={setPaymentDeliveryTerms}
        generalTerms={generalTerms} setGeneralTerms={setGeneralTerms}
        handleApplyDefaultGeneralTerms={handleApplyDefaultGeneralTerms}
        handleSaveGlobalGeneralTerms={handleSaveGlobalGeneralTerms}
        savingGlobalTerms={savingGlobalTerms}
        notes={notes} setNotes={setNotes} formError={formError} submitting={submitting}
        handleSavePO={handleSavePO} summaryTotals={summaryTotals} tdsAmount={tdsAmount}
        netPayable={netPayable} showPayments={showPayments} setShowPayments={setShowPayments}
        loadingPayments={loadingPayments} paymentData={paymentData} getVendorSelectValue={getVendorSelectValue}
        findVendorBySelection={findVendorBySelection} tdsSections={tdsSections}
      />
      
      <POApprovalModal
        approvalModalOpen={approvalModalOpen} setApprovalModalOpen={setApprovalModalOpen}
        approvalTarget={approvalTarget} approvalAction={approvalAction}
        approvalRemarks={approvalRemarks} setApprovalRemarks={setApprovalRemarks}
        approvingPO={approvingPO} handleConfirmApproval={handleApprovalSubmit}
      />
      
      <POHistoryModal
        historyModalOpen={historyModalOpen} setHistoryModalOpen={setHistoryModalOpen}
        historyTarget={historyTarget} loadingHistory={loadingHistory} historyTrail={historyTrail}
        onCommentAdded={handlePOCommentAdded}
      />
      
      <POManualPaymentModal
        manualPayModalOpen={manualPayModalOpen} setManualPayModalOpen={setManualPayModalOpen}
        editingPoNo={editingPoNo} mpDate={mpDate} setMpDate={setMpDate}
        mpAmount={mpAmount} setMpAmount={setMpAmount} mpMode={mpMode} setMpMode={setMpMode}
        mpUtr={mpUtr} setMpUtr={setMpUtr} mpBank={mpBank} setMpBank={setMpBank}
        mpRef={mpRef} setMpRef={setMpRef} mpRemarks={mpRemarks} setMpRemarks={setMpRemarks}
        mpError={mpError} mpSubmitting={mpSubmitting} handleAddManualPayment={handleManualPaySubmit}
      />

      {/* Action Modals replacing native browser confirm/prompt */}
      <EmailPOModal
        open={Boolean(emailModalPO)}
        po={emailModalPO}
        defaultEmail={defaultEmail}
        onClose={() => setEmailModalPO(null)}
        onConfirm={handleConfirmSendPOEmail}
        sending={sendingPOEmail}
      />

      <ShortClosePOModal
        open={Boolean(shortClosePO)}
        po={shortClosePO}
        onClose={() => setShortClosePO(null)}
        onConfirm={handleConfirmShortClosePO}
        loading={shortClosingPO}
      />

      <DeletePOModal
        open={Boolean(deletePO)}
        po={deletePO}
        onClose={() => setDeletePO(null)}
        onConfirm={handleConfirmDeletePO}
        loading={deletingPO}
      />

      <SubmitForApprovalModal
        open={Boolean(submitApprovalPO)}
        po={submitApprovalPO}
        onClose={() => setSubmitApprovalPO(null)}
        onConfirm={handleConfirmSubmitForApproval}
        loading={submittingApprovalPO}
      />

    </div>
  );
}


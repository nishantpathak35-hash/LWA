'use client';

import { toast } from '../ui/Toast';
import React, { useState, useEffect, useMemo } from 'react';
import { useAppState } from '../StateProvider';
import { Card, CardHeader, CardTitle, CardContent, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Button, Input, Select, Dialog } from '../ui/core';
import { formatCurrency, formatDate } from '../../app/lib/utils';
import { isPOEligibleForPayment } from '../../app/lib/poEligibility';
import { isSuperAdmin } from '../../app/lib/config';
import { hasUserPermission } from '../../app/lib/permissions';
import { PlusCircle, Search, CreditCard, ShieldCheck, ShieldAlert, History, Ban, CheckSquare, Eye, Mail, AlertTriangle } from 'lucide-react';

import PaymentFilters from './payments/PaymentFilters';
import PaymentAttentionPanel from './payments/PaymentAttentionPanel';
import { DEFAULT_CONTROL_POLICIES, normalizeControlPolicies, getPaymentAttention, isPaymentPending, getPaymentStageKey, isPaymentSettled } from '../../app/lib/paymentStatus';
import { exportToCSV } from '../../app/lib/exportUtils';
import PaymentListTable from './payments/PaymentListTable';
import dynamic from 'next/dynamic';
import PaymentApprovalModal from './payments/PaymentApprovalModal';
import PaymentHistoryModal from './payments/PaymentHistoryModal';
import MultiSelectActionBar from './payments/MultiSelectActionBar';
import BulkApprovalReviewModal from './payments/BulkApprovalReviewModal';
import BulkRejectModal from './payments/BulkRejectModal';
import QueryClarificationModal from './payments/QueryClarificationModal';

const PaymentFormModal = dynamic(() => import('./payments/PaymentFormModal'), { ssr: false });

export default function PaymentsView() {
  const { payments, setPayments, vendors, pos, user, call, refreshData, tdsSections, hasMorePayments, loadMorePayments, setActiveView } = useAppState();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('pending'); // pending (awaiting approval), approved (ready to remit), all
  const [attentionFilter, setAttentionFilter] = useState(null);
  const [controlPolicies, setControlPolicies] = useState(DEFAULT_CONTROL_POLICIES);
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [policyError, setPolicyError] = useState(false);
  const [policyRefresh, setPolicyRefresh] = useState(0);
  const [attentionNow, setAttentionNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    setLoadingPolicies(true);
    call('getControlPolicies').then(value => {
      if (!active) return;
      const policies = normalizeControlPolicies(value);
      setControlPolicies(policies);
      setPolicyError(false);
      if (!policies.show_payment_attention) setAttentionFilter(null);
      if (!policies.overdue_approval_alerts) setAttentionFilter(current => current === 'overdue' ? null : current);
    }).catch(() => { if (active) setPolicyError(true); })
      .finally(() => { if (active) setLoadingPolicies(false); });
    return () => { active = false; };
  }, [call, policyRefresh]);
  useEffect(() => {
    const timer = window.setInterval(() => setAttentionNow(Date.now()), 60000);
    const refresh = () => { setAttentionNow(Date.now()); setPolicyRefresh(value => value + 1); };
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const attentionItems = useMemo(() => payments.map(payment => ({
    payment, queue: getPaymentAttention(payment, controlPolicies, attentionNow),
  })), [payments, controlPolicies, attentionNow]);
  
  // Query Modal state
  const [queryModalOpen, setQueryModalOpen] = useState(false);
  const [queryModalPayment, setQueryModalPayment] = useState(null);
  const [queryModalMode, setQueryModalMode] = useState('ask');
  
  // Payment Request Form state
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [editingPrId, setEditingPrId] = useState(null); // Edit mode state
  const [editPrVersion, setEditPrVersion] = useState(null);
  const [vendorCode, setVendorCode] = useState('');
  const [poNo, setPoNo] = useState('');
  const [grossAmount, setGrossAmount] = useState('');
  const [tdsSection, setTdsSection] = useState('');
  const [tdsPct, setTdsPct] = useState(0);
  const [tdsAmount, setTdsAmount] = useState(0);
  const [invoiceRef, setInvoiceRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [paymentMode, setPaymentMode] = useState('NEFT');
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Workflow modals
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [workflowAction, setWorkflowAction] = useState('approve'); // approve, reject, remit
  const [comment, setComment] = useState('');
  const [utr, setUtr] = useState('');
  const [approvalTdsSec, setApprovalTdsSec] = useState('');
  const [approvalTdsAmt, setApprovalTdsAmt] = useState(0);
  const [approvalApprovedAmount, setApprovalApprovedAmount] = useState(0);

  // Multi-Select & Bulk Workflow state
  const [selectedPayments, setSelectedPayments] = useState([]);
  const [activeMultiSelectProjectIndex, setActiveMultiSelectProjectIndex] = useState(0);
  const [bulkApproveModalOpen, setBulkApproveModalOpen] = useState(false);
  const [bulkRejectModalOpen, setBulkRejectModalOpen] = useState(false);
  const [bulkRejectComment, setBulkRejectComment] = useState('');
  const [bulkApprovalData, setBulkApprovalData] = useState([]); // Array of request details for review grid

  // Project Financial Summary state
  const [projectSummary, setProjectSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [progressWidths, setProgressWidths] = useState({ current: 0, projected: 0 });

  useEffect(() => {
    const timer = setTimeout(() => {
      setProgressWidths(projectSummary
        ? {
            current: Math.min(projectSummary.currentUtilisation, 100),
            projected: Math.min(projectSummary.projectedUtilisation, 100)
          }
        : { current: 0, projected: 0 });
    }, projectSummary ? 100 : 0);
    return () => clearTimeout(timer);
  }, [projectSummary]);

  const getHealthTheme = (pct) => {
    if (pct <= 70) {
      return {
        text: 'text-emerald-400',
        bg: 'bg-emerald-500/10',
        border: 'border-emerald-500/20',
        bar: 'bg-emerald-500',
        lightBar: 'bg-emerald-500/30'
      };
    }
    if (pct <= 90) {
      return {
        text: 'text-amber-550',
        bg: 'bg-amber-500/10',
        border: 'border-amber-500/20',
        bar: 'bg-amber-500',
        lightBar: 'bg-amber-500/30'
      };
    }
    if (pct <= 100) {
      return {
        text: 'text-red-400',
        bg: 'bg-red-500/10',
        border: 'border-red-500/20',
        bar: 'bg-red-500',
        lightBar: 'bg-red-500/30'
      };
    }
    return {
      text: 'text-rose-500 font-bold',
      bg: 'bg-rose-950/20',
      border: 'border-rose-900/40 border-2',
      bar: 'bg-rose-600',
      lightBar: 'bg-rose-600/30',
      overBudget: true
    };
  };

  // History modal
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyTrail, setHistoryTrail] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const isSuper = isSuperAdmin(user?.email);
  const roles = isSuper ? Array.from(new Set([...(user?.roles || []), 'admin', 'director', 'finance', 'procurement', 'proc', 'accountant', 'maker'])) : (user?.roles || []);
  const isDirector = isSuper || roles.includes('director');
  const isFinance = isSuper || roles.includes('finance');
  const isProcurement = isSuper || roles.some(role => ['proc', 'procurement', 'maker'].includes(role));
  const isAdmin = isSuper || roles.includes('admin');
  const canOnboard = isProcurement || isAdmin;

  const allAvailableVendors = useMemo(() => {
    if (!Array.isArray(vendors)) return [];
    const map = new Map();
    vendors.forEach(v => {
      const key = String(v.code || v.vendor_code || v.name || v.legal_name || v.id || '').toLowerCase().trim();
      if (key) map.set(key, v);
    });
    (pos || []).forEach(po => {
      const pName = String(po.vendor_name || po.vendor || '').trim();
      const pCode = String(po.vendor_key || po.vendorCode || po.vendor_code || '').trim();
      const key = (pCode || pName).toLowerCase();
      if (pName && !map.has(key) && !map.has(pName.toLowerCase())) {
        map.set(key, {
          recordId: po.vendor_id || undefined,
          vendor_id: po.vendor_id || undefined,
          code: pCode || pName,
          vendorId: pCode || pName,
          vendor_code: pCode || '',
          name: pName,
          legalName: pName,
          tradeName: '',
          status: 'Active'
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => 
      String(a.name || a.legal_name || '').localeCompare(String(b.name || b.legal_name || ''))
    );
  }, [vendors, pos]);

  const getVendorPOs = (vCode) => {
    if (!vCode) return [];
    const vCodeStr = String(vCode).trim().toLowerCase();
    const vObj = allAvailableVendors.find(v => 
      String(v.code || v.vendor_code || v.vendorId || v.recordId || v.id || '').trim().toLowerCase() === vCodeStr ||
      String(v.name || v.legal_name || v.legalName || '').trim().toLowerCase() === vCodeStr
    );
    const vNames = [vObj?.name, vObj?.legalName, vObj?.legal_name, vObj?.tradeName, vObj?.trade_name, vCode]
      .filter(Boolean)
      .map(s => String(s).trim().toLowerCase());
    const vCodes = [vObj?.code, vObj?.vendor_code, vObj?.vendorId, vCode]
      .filter(Boolean)
      .map(s => String(s).trim().toLowerCase());

    return pos.filter(po => {
      const pKey = String(po.vendor_key || po.vendorCode || po.vendor_code || '').trim().toLowerCase();
      const pName = String(po.vendor_name || po.vendor || '').trim().toLowerCase();
      const codeMatches = pKey && vCodes.includes(pKey);
      const nameMatches = pName && vNames.some(vn => vn === pName || vn.includes(pName) || pName.includes(vn));
      const directMatch = (pKey && pKey === vCodeStr) || (pName && pName === vCodeStr);
      return (codeMatches || nameMatches || directMatch) && isPOEligibleForPayment(po);
    });
  };

  // Find payment-eligible POs for payment request creation.
  const vendorPOs = getVendorPOs(vendorCode);
  const selectedPO = pos.find(p => p.po_no === poNo);

  // Handle PO selection to auto-calculate TDS
  const handlePOChange = (selectedPONo) => {
    setPoNo(selectedPONo);
    const selectedPO = pos.find(p => p.po_no === selectedPONo);
    if (selectedPO) {
      const pct = Number(selectedPO.tds_pct) || 0;
      setTdsSection(selectedPO.tds_section || '');
      setTdsPct(pct);
      setTdsAmount(Math.round((Number(grossAmount) || 0) * (pct / 100)));
      const poTerms = `${selectedPO.terms || ''} ${selectedPO.notes || ''}`.toLowerCase();
      if (poTerms.includes('cheque') || poTerms.includes('chq') || poTerms.includes('pdc')) {
        setPaymentMode('Cheque');
      }
    } else {
      setTdsSection('');
      setTdsPct(0);
      setTdsAmount(0);
    }
  };

  const handleTdsSectionChange = (sectionCode) => {
    setTdsSection(sectionCode);
    const matched = tdsSections?.find(s => s.section_code === sectionCode);
    const pct = sectionCode ? Number(matched?.rate || 0) : 0;
    setTdsPct(pct);
    setTdsAmount(Math.round((Number(grossAmount) || 0) * (pct / 100)));
  };

  const handleEditPayment = (pr) => {
    setEditingPrId(pr.id || pr.pr_id || pr.sNo);
    setEditPrVersion(pr.version || null);
    
    // Find the vendor code for this vendor name
    const prVendor = vendors.find(v => v.name === pr.vendor_name || v.name === pr.vendor) || vendors[0];
    if (prVendor) {
      setVendorCode(prVendor.code);
    }
    
    setPoNo(pr.po_no || '');
    setGrossAmount(Number(pr.amount_requested || pr.gross_amount || 0));
    const relatedPO = pos.find(p => p.po_no === pr.po_no);
    const resolvedSec = pr.tds_section ?? relatedPO?.tds_section ?? '';
    const matchedSec = tdsSections?.find(s => s.section_code === resolvedSec);
    setTdsSection(resolvedSec);
    setTdsPct(pr.tds_percentage !== undefined ? Number(pr.tds_percentage) : Number(matchedSec?.rate ?? relatedPO?.tds_pct ?? 0));
    setTdsAmount(Number(pr.tds_amount || 0));
    setRemarks(pr.remarks || '');
    const prMode = pr.payment_mode || pr.paymentMode || (
      `${pr.remarks || ''} ${pr.po_terms || ''} ${pr.po_notes || ''}`.toLowerCase().match(/cheque|chq|pdc/) ? 'Cheque' : 'NEFT'
    );
    setPaymentMode(prMode);
    // Invoice ref is part of remarks or payload? The codebase sets invoiceRef into remarks.
    setInvoiceRef('');
    setFormError(null);
    setRequestModalOpen(true);
  };

  const handleGrossAmountChange = (val) => {
    setGrossAmount(val);
    const numVal = Number(val) || 0;
    const selectedPO = pos.find(p => p.po_no === poNo);
    const effectivePct = tdsSection ? Number(tdsPct || 0) : (selectedPO && !tdsSection ? 0 : Number(selectedPO?.tds_pct || 0));
    setTdsAmount(Math.round(numVal * (effectivePct / 100)));
  };

  const netAmount = Math.max((Number(grossAmount) || 0) - (Number(tdsAmount) || 0), 0);
  const selectedRequestStage = String(selectedRequest?.approval_stage || selectedRequest?.stage || '').toLowerCase();
  const selectedRequestGross = Number(selectedRequest?.amount_requested || selectedRequest?.gross_amount || selectedRequest?.amountRequested || 0);
  const selectedRequestStoredTds = Number(selectedRequest?.tds_amount || 0);
  const canEditApprovalTds = workflowAction === 'approve' && (
    isAdmin ||
    isDirector ||
    isFinance ||
    String(user?.role || '').toLowerCase().includes('finance') ||
    String(user?.role || '').toLowerCase().includes('director') ||
    String(user?.role || '').toLowerCase().includes('admin') ||
    selectedRequestStage.includes('finance') ||
    selectedRequestStage.includes('director')
  );
  const displayedTdsHold = canEditApprovalTds ? Number(approvalTdsAmt) : selectedRequestStoredTds;
  const displayedApprovedAmount = canEditApprovalTds ? Number(approvalApprovedAmount) : Number(selectedRequest?.approved_amount ?? selectedRequestGross);
  const displayedNetAfterTds = Math.max(displayedApprovedAmount - displayedTdsHold, 0);

  const assertWorkflowResult = (result, fallbackMessage) => {
    if (!result || result.ok === false || (Array.isArray(result.errors) && result.errors.length > 0)) {
      const message = Array.isArray(result?.errors) && result.errors.length > 0
        ? result.errors.join(', ')
        : fallbackMessage;
      throw new Error(message);
    }
  };

  // Filter requests
  const filteredRequests = useMemo(() => {
    if (attentionFilter) {
      const q = searchQuery.trim().toLowerCase();
      return attentionItems.filter(item => item.queue === attentionFilter)
        .map(item => item.payment)
        .filter(p => !isPaymentSettled(p) && getPaymentStageKey(p) !== 'rejected')
        .filter(p => [p.vendor_name, p.po_no, p.id, p.project].some(value => String(value || '').toLowerCase().includes(q)))
        .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0));
    }
    return payments.filter(p => {
      const stageKey = getPaymentStageKey(p);
      const isSettled = isPaymentSettled(p);

      // Operational Payments view: ONLY show requests actively awaiting approval
      // Ready to Remit and Remitted orders already exist in Reports!
      if (isSettled || stageKey === 'readyToRemit' || stageKey === 'rejected') return false;

      const q = searchQuery.toLowerCase();
      const matchesSearch = (p.vendor_name || '').toLowerCase().includes(q) || 
                            (p.po_no || '').toLowerCase().includes(q) || 
                            (p.project || '').toLowerCase().includes(q) ||
                            (p.payment_mode || p.paymentMode || '').toLowerCase().includes(q) ||
                            String(p.id).includes(q);
      
      if (!matchesSearch) return false;

      if (activeTab === 'proc') return stageKey === 'pendingProc';
      if (activeTab === 'finance') return stageKey === 'pendingFinance';
      if (activeTab === 'director') return stageKey === 'pendingDirector';

      // Default ('all' or 'pending'): show all requests awaiting approval
      return true;
    });
  }, [payments, searchQuery, activeTab, isAdmin, isProcurement, isFinance, isDirector, attentionFilter, attentionItems]);

  // Multi-Select Computation Logic
  const selectedRequestsData = useMemo(() => {
    return payments.filter(p => selectedPayments.includes(p.id));
  }, [payments, selectedPayments]);

  const handleExportCSV = () => {
    const columns = [
      { label: 'PR ID', key: 'id' },
      { label: 'Date', key: 'created_at', formatter: (v) => formatDate(v) },
      { label: 'Vendor', key: 'vendor_name', formatter: (v, r) => r.vendor_name || r.vendor },
      { label: 'Project', key: 'project' },
      { label: 'PO Number', key: 'po_no' },
      { label: 'Payment Mode', key: 'payment_mode', formatter: (v, r) => r.payment_mode || r.paymentMode || 'NEFT' },
      { label: 'Gross Amount', key: 'amount_requested', formatter: (v, r) => Number(r.approved_amount ?? r.approvedAmount ?? r.amount_requested ?? r.gross_amount ?? 0) },
      { label: 'TDS Amount', key: 'tds_amount', formatter: (v, r) => Number(r.tds_amount || 0) },
      { label: 'Net Payable', key: 'net_amount', formatter: (v, r) => Number(r.net_amount ?? (Number(r.approved_amount ?? r.approvedAmount ?? r.amount_requested ?? 0) - Number(r.tds_amount ?? 0))) },
      { label: 'Status', key: 'status' },
      { label: 'Current Stage', key: 'approval_stage', formatter: (v, r) => r.approval_stage || r.stage }
    ];
    exportToCSV('Payment_Requests.csv', columns, filteredRequests);
  };

  const projectsForSelection = useMemo(() => {
    const projectsMap = new Map(); // Project Name -> [Requests]
    selectedRequestsData.forEach(req => {
      const proj = req.project || 'Unassigned Project';
      if (!projectsMap.has(proj)) projectsMap.set(proj, []);
      projectsMap.get(proj).push(req);
    });
    return Array.from(projectsMap.entries()).map(([name, requests]) => ({ name, requests }));
  }, [selectedRequestsData]);

  const overallSelectionSummary = useMemo(() => {
    let totalProjects = projectsForSelection.length;
    let totalRequests = selectedRequestsData.length;
    let totalVendors = new Set(selectedRequestsData.map(r => r.vendor_name)).size;
    let totalRequestedAmount = selectedRequestsData.reduce((sum, r) => sum + Number(r.approved_amount ?? r.approvedAmount ?? r.gross_amount ?? r.amount_requested ?? 0), 0);
    let totalPendingApproval = selectedRequestsData.reduce((sum, r) => {
      const stage = String(r.approval_stage || r.stage || '').toLowerCase();
      // If it is pending or not fully remitted yet, count it as pending approval
      if (!stage.includes('remitted') && !stage.includes('reject')) return sum + Number(r.approved_amount ?? r.approvedAmount ?? r.gross_amount ?? r.amount_requested ?? 0);
      return sum;
    }, 0);

    return { totalProjects, totalRequests, totalVendors, totalRequestedAmount, totalPendingApproval };
  }, [projectsForSelection, selectedRequestsData]);

  const activeMultiSelectProject = projectsForSelection[activeMultiSelectProjectIndex];

  const activeProjectMultiSelectSummary = useMemo(() => {
    if (!activeMultiSelectProject) return null;
    const requests = activeMultiSelectProject.requests;
    const selectedAmount = requests.reduce((sum, r) => sum + Number(r.approved_amount ?? r.approvedAmount ?? r.gross_amount ?? r.amount_requested ?? 0), 0);
    // Find ALL requests for this project to calculate total requested/approved, remaining, pending
    const allProjectRequests = payments.filter(p => p.project === activeMultiSelectProject.name);
    const totalRequested = allProjectRequests.reduce((sum, r) => sum + Number(r.approved_amount ?? r.approvedAmount ?? r.gross_amount ?? r.amount_requested ?? 0), 0);
    const remainingOutstanding = totalRequested - selectedAmount;
    
    const pendingApproval = allProjectRequests.reduce((sum, r) => {
      const stage = String(r.approval_stage || r.stage || '').toLowerCase();
      if (!stage.includes('remitted') && !stage.includes('reject')) return sum + Number(r.approved_amount ?? r.approvedAmount ?? r.gross_amount ?? r.amount_requested ?? 0);
      return sum;
    }, 0);

    return {
      totalRequested,
      selectedAmount,
      remainingOutstanding: Math.max(0, remainingOutstanding),
      pendingApproval
    };
  }, [activeMultiSelectProject, payments]);

  // Fetch Project Financials automatically when activeMultiSelectProject changes
  useEffect(() => {
    if (!activeMultiSelectProject) return;
    const req = activeMultiSelectProject.requests[0];
    if (req) {
      setLoadingSummary(true);
      call('getProjectFinancialSummary', req.id)
        .then(summary => setProjectSummary(summary))
        .catch(err => {
          console.error("Failed to fetch multi-select project summary", err);
          setProjectSummary(null);
        })
        .finally(() => setLoadingSummary(false));
    }
  }, [activeMultiSelectProject, call]);

  const canActOnReq = (req) => {
    const stage = String(req.approval_stage || req.stage || '').toLowerCase();
    const status = String(req.status || '').toLowerCase();
    const isRemitStage = stage.includes('remit');
    const isPending = status === 'pending' || stage.includes('pending') || stage.includes('proc') || stage.includes('finance') || stage.includes('director') || isRemitStage;
    if (!isPending && !isRemitStage) return false;
    if (isSuperAdmin(user?.email)) return true;
    if (isRemitStage) {
      if (user?.permissions?.pts_payment_remit === false) return false;
      if (hasUserPermission(user, 'pts_payment_remit')) return true;
      return isAdmin || isFinance;
    }
    if (user?.permissions?.pts_payment_approve === false) return false;
    if (user?.permissions?.pts_payment_approve === true) return true;
    if (isAdmin) return true;
    if (isProcurement && (stage.includes('proc') || stage.includes('procurement'))) return true;
    if (isFinance && stage.includes('finance')) return true;
    if (isDirector && stage.includes('director')) return true;
    return false;
  };

  const handleSelectPayment = (id) => {
    setSelectedPayments(prev => 
      prev.includes(id) ? prev.filter(pid => pid !== id) : [...prev, id]
    );
  };

  const handleSelectAllPayments = (checked) => {
    if (checked) {
      // Only select rows the user actually has permission to act on
      setSelectedPayments(filteredRequests.filter(canActOnReq).map(r => r.id));
    } else {
      setSelectedPayments([]);
    }
  };

  const handleOpenRequestModal = (initialData = null) => {
    const defaultVendor = initialData?.vendorCode || initialData?.vendor_code || vendors[0]?.code || '';
    setVendorCode(defaultVendor);
    const validPOs = getVendorPOs(defaultVendor);
    const targetPoNo = initialData?.poNo || initialData?.po_no || validPOs[0]?.po_no || '';
    setPoNo(targetPoNo);
    const initGross = initialData?.gross_amount ?? initialData?.amountRequested ?? '';
    setGrossAmount(initGross !== '' ? Number(initGross) : '');
    const poObj = pos.find(p => p.po_no === targetPoNo);
    const initSec = initialData?.tds_section ?? poObj?.tds_section ?? '';
    const matchedInitSec = tdsSections?.find(s => s.section_code === initSec);
    const initPct = Number(initialData?.tds_percentage ?? matchedInitSec?.rate ?? poObj?.tds_pct ?? 0);
    const numGross = Number(initGross) || 0;
    setTdsSection(initSec);
    setTdsPct(initSec ? initPct : 0);
    setTdsAmount(Number(initialData?.tds_amount || (numGross > 0 && initSec ? Math.round(numGross * (initPct / 100)) : 0)));
    setInvoiceRef(initialData?.invoice_number || initialData?.invoiceRef || '');
    setRemarks(initialData?.remarks || '');
    const initMode = initialData?.payment_mode || initialData?.paymentMode || (
      poObj && `${poObj.terms || ''} ${poObj.notes || ''}`.toLowerCase().match(/cheque|chq|pdc/) ? 'Cheque' : 'NEFT'
    );
    setPaymentMode(initMode);
    setFormError(null);
    setEditingPrId(null);
    setRequestModalOpen(true);
  };

  // ── Keyboard shortcut: G → P → N opens New Payment Request modal ──
  useEffect(() => {
    const handler = (e) => {
      if (canOnboard) handleOpenRequestModal(e?.detail || null);
    };
    window.addEventListener('lx:new-payment-request', handler);
    return () => window.removeEventListener('lx:new-payment-request', handler);
  }, [canOnboard, vendors, pos]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    const numGross = Number(grossAmount) || 0;
    if (!vendorCode || !poNo || numGross <= 0) {
      setFormError('Please fill all required fields and enter a valid amount');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const v = vendors.find(x => x.code === vendorCode) || {};
      const selectedPO = pos.find(p => p.po_no === poNo);
      const poTotal = Number(selectedPO?.po_value || 0);
      const poPaid = Number(selectedPO?.paid || 0);
      const poPending = payments
        .filter(p => {
          if (p.po_no !== poNo) return false;
          if (editingPrId && (p.id === editingPrId || p.pr_id === editingPrId)) return false;
          const s = String(p.approval_stage || p.stage || p.status || '').toLowerCase();
          const r = String(p.remittance || '').toLowerCase();
          return !['remitted', 'paid', 'settled', 'rejected', 'cancelled', 'canceled'].includes(s) &&
                 !['remitted', 'paid', 'settled', 'rejected', 'cancelled', 'canceled'].includes(r);
        })
        .reduce((sum, p) => sum + Number(p.approved_amount ?? p.amount_requested ?? p.gross_amount ?? 0), 0);
      const poRemaining = Math.max(0, poTotal - poPaid - poPending);

      if (poTotal > 0 && numGross > poRemaining + 0.05) {
        setFormError(`Requested amount (₹${numGross.toLocaleString('en-IN')}) exceeds available buffer of ₹${Math.round(poRemaining).toLocaleString('en-IN')} on PO #${poNo}.${poPending > 0 ? ` (₹${Math.round(poPending).toLocaleString('en-IN')} is currently reserved in pending requests awaiting approval).` : ''}`);
        setSubmitting(false);
        return;
      }

      const payload = {
        vendor: v.name || v.legalName || v.vendor_name || vendorCode,
        vendorCode: v.code || vendorCode,
        poNo: poNo,
        project: selectedPO ? selectedPO.project : '',
        amountRequested: numGross,
        gross_amount: numGross,
        approved_amount: numGross,
        approvedAmount: numGross,
        tds_deducted: tdsAmount,
        tds_amount: tdsAmount,
        tds_percentage: Number(tdsPct || 0),
        tds_section: tdsSection || '',
        net_amount: netAmount,
        invoice_no: invoiceRef.trim(),
        invoiceRef,
        payment_mode: paymentMode || 'NEFT',
        paymentMode: paymentMode || 'NEFT',
        remarks: remarks.trim(),
        expectedVersion: editPrVersion
      };
      
      let res;
      if (editingPrId) {
        if (isAdmin || isDirector || isFinance) payload.adminOverride = true;
        res = await call('updatePaymentRequest', editingPrId, payload);
      } else {
        res = await call('createPaymentRequest', payload);
      }
      
      if (res && res.ok) {
        toast.success(editingPrId ? 'Payment Request Updated' : 'Payment Request Created');
        setRequestModalOpen(false);
        setEditingPrId(null);
        setVendorCode('');
        setPoNo('');
        setGrossAmount('');
        setTdsSection('');
        setTdsPct(0);
        setTdsAmount(0);
        setInvoiceRef('');
        setRemarks('');
        setPaymentMode('NEFT');
        await refreshData();
      } else {
        setFormError(res?.error || 'Failed to save request');
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenWorkflowModal = (req, action) => {
    const relatedPO = pos.find(p => p.po_no === req.po_no || p.po_no === req.poNo || p.po_no === req.po_number);
    setSelectedRequest(req);
    setWorkflowAction(action);
    setComment('');
    setUtr('');
    const defaultTds = tdsSections?.find(s => s.is_default)?.section_code || '';
    setApprovalTdsSec(req?.tds_section || relatedPO?.tds_section || defaultTds);
    const baseRequestedAmt = Number(req?.amount_requested || req?.gross_amount || 0);
    setApprovalApprovedAmount(Number(req?.approved_amount ?? baseRequestedAmt));
    setApprovalTdsAmt(Number(req?.tds_amount || 0));
    setFormError(null);
    setWorkflowModalOpen(true);
    setProjectSummary(null);

    const canViewProjectSummary = isAdmin || isDirector || isFinance || isProcurement || canActOnReq(req);
    if (canViewProjectSummary && req?.id) {
      setLoadingSummary(true);
      call('getProjectFinancialSummary', req.id)
        .then(res => {
          setProjectSummary(res);
        })
        .catch(e => {
          console.error("Failed to load project financial summary:", e);
        })
        .finally(() => {
          setLoadingSummary(false);
        });
    }
  };

  const handleWorkflowActionSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    const prevPayments = payments;
    try {
      if (workflowAction === 'approve') {
        let payload = {
          approval_status: 'Approved',
          comments: comment.trim()
        };
        setPayments(prev => prev.map(p => p.id === selectedRequest.id ? { ...p, status: 'approved', approval_stage: 'Approved', stage: 'Approved' } : p));
        if (canEditApprovalTds) {
          const matchedApprovalSec = tdsSections?.find(s => s.section_code === approvalTdsSec);
          payload.tds_configs = {
            [selectedRequest.id]: {
              approved_amount: displayedApprovedAmount,
              amount: displayedTdsHold,
              section: approvalTdsSec,
              percentage: approvalTdsSec ? Number(matchedApprovalSec?.rate || 0) : 0
            }
          };
        }
        const result = await call('bulkApprovePayments', [selectedRequest.id], payload);
        assertWorkflowResult(result, 'Payment approval failed.');
        toast.success('Payment approved successfully');
      } else if (workflowAction === 'reject') {
        const payload = {
          comments: comment.trim()
        };
        setPayments(prev => prev.map(p => p.id === selectedRequest.id ? { ...p, status: 'rejected', approval_stage: 'Rejected', stage: 'Rejected' } : p));
        const result = await call('bulkRejectPayments', [selectedRequest.id], payload);
        assertWorkflowResult(result, 'Payment rejection failed.');
        toast.success('Payment rejected');
      } else if (workflowAction === 'remit') {
        if (!utr) {
          throw new Error('UTR / Reference is required for remittance.');
        }
        setPayments(prev => prev.map(p => p.id === selectedRequest.id ? { ...p, status: 'approved', stage: 'Remitted' } : p));
        const payload = {
          utr_ref: utr.trim(),
          comments: comment.trim()
        };
        const result = await call('bulkRemitPayments', [selectedRequest.id], payload);
        assertWorkflowResult(result, 'Payment remittance failed.');
        toast.success('Payment remitted successfully');
      }
      setWorkflowModalOpen(false);
      refreshData().catch(err => console.error("Background refresh failed:", err));
    } catch (err) {
      setPayments(prevPayments);
      setFormError(err.message || 'Workflow transition failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewHistory = async (req) => {
    setSelectedRequest(req);
    setLoadingHistory(true);
    setHistoryTrail([]);
    setHistoryModalOpen(true);
    try {
      const history = await call('getApprovalHistory', req.id);
      setHistoryTrail(history || []);
    } catch (e) {
      console.error('History load failed:', e);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Reloads the history trail in-place after a comment is added (no modal close needed)
  const handlePaymentCommentAdded = async (req) => {
    try {
      const history = await call('getApprovalHistory', req.id);
      setHistoryTrail(history || []);
    } catch (e) { console.error('Failed to reload payment history:', e); }
  };

  const [adviceModalOpen, setAdviceModalOpen] = useState(false);
  const [adviceTargetIds, setAdviceTargetIds] = useState([]);
  const [adviceContact, setAdviceContact] = useState('');
  const [adviceContactSource, setAdviceContactSource] = useState(''); // 'vendor_master' | 'empty'
  
  // Bug 1 helper (PaymentsView parity): find vendor email for a given payment request ID
  const findVendorEmailForReqId = (reqId) => {
    const rawId = typeof reqId === 'object' && reqId !== null ? (reqId.id || reqId.pr_id || reqId.prId) : reqId;
    const cleanId = String(rawId || '').replace(/^(TDS|PR)-/i, '').trim();

    const payment = (typeof reqId === 'object' && reqId !== null)
      ? reqId
      : payments.find(p => {
          const pId = String(p.id || p.pr_id || p.prId || '').replace(/^(TDS|PR)-/i, '').trim();
          return pId === cleanId;
        });

    if (!payment) return '';

    const pCode = payment.vendor_code || payment.vendor_id || payment.vendor_key || payment.vendorId;
    const pName = payment.vendor_name || payment.vendor;
    const normCode = pCode ? String(pCode).trim().toLowerCase() : '';
    const normName = pName ? String(pName).trim().toLowerCase() : '';

    const candidates = vendors.filter(v => {
      const vCode = String(v.code || v.vendorId || v.vendor_code || '').trim().toLowerCase();
      const vName = String(v.name || v.legalName || v.legal_name || '').trim().toLowerCase();
      const vTrade = String(v.tradeName || v.trade_name || '').trim().toLowerCase();

      if (normCode && vCode === normCode) return true;
      if (normName && (vName === normName || vTrade === normName || (vName && normName.includes(vName)) || (vName && vName.includes(normName)))) return true;
      return false;
    });

    if (candidates.length === 0) {
      return (payment.vendor_email || payment.email || '').trim();
    }

    const matched = candidates.find(v => (v.email || v.email_id || v.primary_contact_email || v.accounts_contact_email || v.contact_email || '').trim()) || candidates[0];

    return (
      matched?.email ||
      matched?.email_id ||
      matched?.primary_contact_email ||
      matched?.accounts_contact_email ||
      matched?.contact_email ||
      payment?.vendor_email ||
      payment?.email ||
      ''
    ).trim();
  };

  const handleSendPaymentAdvice = async (reqId, method) => {
    setAdviceTargetIds([reqId]);
    const vendorEmail = findVendorEmailForReqId(reqId);
    if (vendorEmail) {
      try {
        const res = await call('sendPaymentAdvice', reqId, vendorEmail);
        if (res && res.ok) {
          toast.success(res.message || `Payment advice email sent to ${vendorEmail}`);
        } else {
          toast.error(res?.error || 'Failed to send payment advice');
        }
      } catch (err) {
        toast.error('Failed to send payment advice: ' + (err.message || 'Unknown error'));
      }
      return;
    }

    setAdviceContact('');
    setAdviceContactSource('empty');
    setAdviceModalOpen(true);
  };

  const executeSendAdvice = async (method) => {
    if (!adviceContact) return toast('Please enter an email.');
    try {
      for (const targetId of adviceTargetIds) {
        await call('sendPaymentAdvice', targetId, adviceContact.trim());
      }
      toast.success(`Payment advice email sent to ${adviceContact.trim()}`);
      setAdviceModalOpen(false);
      if (adviceTargetIds.length > 1) {
        setSelectedPayments([]);
      }
    } catch (err) {
      toast.error('Failed to send payment advice: ' + (err.message || 'Unknown error'));
    }
  };

  const getWorkflowActionButton = (req) => {
    const stage = String(req.approval_stage || req.stage || '').toLowerCase();
    const status = String(req.status || '').toLowerCase();
    const isRemitStage = stage.includes('remit');
    const isPending = status === 'pending' || stage.includes('pending') || stage.includes('proc') || stage.includes('finance') || stage.includes('director') || isRemitStage;
    if (!isPending && !isRemitStage) return null;

    let showActions = false;
    let isRemit = isRemitStage;

    if (isSuperAdmin(user?.email)) {
      showActions = true;
    } else if (isRemitStage) {
      showActions = user?.permissions?.pts_payment_remit !== false && (hasUserPermission(user, 'pts_payment_remit') || isAdmin || isFinance);
    } else if (user?.permissions?.pts_payment_approve === false) {
      showActions = false;
    } else if (user?.permissions?.pts_payment_approve === true || isAdmin) {
      showActions = true;
    } else {
      if (isProcurement && (stage.includes('proc') || stage.includes('procurement'))) showActions = true;
      if (isFinance && stage.includes('finance')) showActions = true;
      if (isDirector && stage.includes('director')) showActions = true;
    }

    if (!showActions) return null;

    if (isRemit) {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="primary" size="sm" className="h-7 text-[11px] px-2.5 font-semibold gap-1 rounded-md shrink-0 shadow-2xs" onClick={() => handleOpenWorkflowModal(req, 'remit')}>
            <CheckSquare className="w-3.5 h-3.5" />
            Remit
          </Button>
          <Button variant="destructive" size="sm" className="h-7 text-[11px] px-2.5 font-semibold gap-1 rounded-md shrink-0 shadow-2xs" onClick={() => handleOpenWorkflowModal(req, 'reject')}>
            <Ban className="w-3.5 h-3.5" />
            Reject
          </Button>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5 shrink-0">
        <Button variant="primary" size="sm" className="h-7 text-[11px] px-2.5 font-semibold gap-1 rounded-md shrink-0 shadow-2xs" onClick={() => handleOpenWorkflowModal(req, 'approve')}>
          <ShieldCheck className="w-3.5 h-3.5" />
          Approve
        </Button>
        <Button variant="destructive" size="sm" className="h-7 text-[11px] px-2.5 font-semibold gap-1 rounded-md shrink-0 shadow-2xs" onClick={() => handleOpenWorkflowModal(req, 'reject')}>
          <Ban className="w-3.5 h-3.5" />
          Reject
        </Button>
      </div>
    );
  };

  const handleBulkApproveReview = () => {
    const data = selectedRequestsData.map(req => {
      const relatedPO = pos.find(p => p.po_no === req.po_no || p.po_no === req.poNo || p.po_no === req.po_number);
      const gross = Number(req.amount_requested || req.gross_amount || 0);
      const tdsSec = req.tds_section || relatedPO?.tds_section || '';
      const tdsAmt = Number(req.tds_amount || 0);
      return {
        id: req.id,
        vendor_name: req.vendor_name,
        po_no: req.po_no,
        project: req.project,
        grossAmount: gross,
        approvedAmount: Number(req.approved_amount ?? gross),
        tdsSec: tdsSec,
        tdsAmt: tdsAmt,
        netPayable: Math.max((Number(req.approved_amount ?? gross)) - tdsAmt, 0)
      };
    });
    setBulkApprovalData(data);
    setBulkApproveModalOpen(true);
  };

  const handleApprovalTdsSectionChange = (sectionCode) => {
    setApprovalTdsSec(sectionCode);
    if (!sectionCode) {
      setApprovalTdsAmt(0);
      return;
    }
    const matched = tdsSections?.find(s => s.section_code === sectionCode);
    const rate = Number(matched?.rate || 0);
    setApprovalTdsAmt(Math.round((Number(approvalApprovedAmount) || 0) * (rate / 100)));
  };

  const handleApprovalApprovedAmountChange = (val) => {
    const amt = Number(val) || 0;
    setApprovalApprovedAmount(amt);
    if (approvalTdsSec) {
      const matched = tdsSections?.find(s => s.section_code === approvalTdsSec);
      const rate = Number(matched?.rate || 0);
      setApprovalTdsAmt(Math.round(amt * (rate / 100)));
    }
  };

  const handleUpdateBulkApprovalData = (id, field, value) => {
    setBulkApprovalData(prev => prev.map(item => {
      if (item.id !== id) return item;
      const updated = { ...item, [field]: value };
      if (field === 'tdsSec') {
        if (!value) {
          updated.tdsAmt = 0;
          updated.tdsPct = 0;
        } else {
          const matched = tdsSections?.find(s => s.section_code === value);
          const rate = Number(matched?.rate || 0);
          updated.tdsPct = rate;
          updated.tdsAmt = Math.round(Number(updated.approvedAmount || 0) * (rate / 100));
        }
      } else if (field === 'approvedAmount' && updated.tdsSec) {
        const matched = tdsSections?.find(s => s.section_code === updated.tdsSec);
        const rate = Number(matched?.rate ?? updated.tdsPct ?? 0);
        updated.tdsAmt = Math.round(Number(updated.approvedAmount || 0) * (rate / 100));
      }
      updated.netPayable = Math.max(Number(updated.approvedAmount || 0) - Number(updated.tdsAmt || 0), 0);
      return updated;
    }));
  };

  const submitBulkApprove = async () => {
    setSubmitting(true);
    try {
      const tdsConfigs = {};
      bulkApprovalData.forEach(item => {
        const matched = tdsSections?.find(s => s.section_code === item.tdsSec);
        tdsConfigs[item.id] = {
          approved_amount: item.approvedAmount,
          amount: item.tdsAmt,
          section: item.tdsSec,
          percentage: item.tdsSec ? Number(matched?.rate ?? item.tdsPct ?? 0) : 0
        };
      });
      const result = await call('bulkApprovePayments', selectedPayments, { comments: 'Bulk Approved', tds_configs: tdsConfigs });
      if (result.failed && result.failed.length > 0) {
        toast.error(`Approved ${result.total_approved}. Failed ${result.total_failed}.`);
      } else {
        toast.success(`Successfully approved ${result.total_approved} payments!`);
        setSelectedPayments([]);
      }
      setBulkApproveModalOpen(false);
      refreshData().catch(err => console.error("Background refresh failed:", err));
    } catch (err) {
      toast.error(err.message || 'Bulk approve failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitBulkReject = async () => {
    setSubmitting(true);
    try {
      const result = await call('bulkRejectPayments', selectedPayments, { remarks: bulkRejectComment });
      if (result.failed && result.failed.length > 0) {
        toast.error(`Rejected ${result.total_rejected}. Failed ${result.total_failed}.`);
      } else {
        toast.success(`Successfully rejected ${result.total_rejected} payments.`);
        setSelectedPayments([]);
      }
      setBulkRejectModalOpen(false);
      setBulkRejectComment('');
      refreshData().catch(err => console.error("Background refresh failed:", err));
    } catch (err) {
      toast.error(err.message || 'Bulk reject failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in font-sans pb-32 relative">

      <PaymentFilters
        payments={payments}
        canOnboard={canOnboard} 
        handleOpenRequestModal={handleOpenRequestModal}
        activeTab={activeTab} setActiveTab={tab => { setActiveTab(tab); setAttentionFilter(null); setSelectedPayments([]); }}
        searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        onExportCSV={handleExportCSV}
        onGoToReports={() => setActiveView && setActiveView('reports')}
      />
      {controlPolicies.show_payment_attention && <PaymentAttentionPanel
        items={attentionItems} activeFilter={attentionFilter} policies={controlPolicies}
        loadingPolicies={loadingPolicies} policyError={policyError}
        onRetry={() => setPolicyRefresh(value => value + 1)}
        hasMore={hasMorePayments} onLoadMore={loadMorePayments}
        onFilter={queue => { setAttentionFilter(queue); setSearchQuery(''); setActiveTab('active'); setSelectedPayments([]); }}
      />}
      {attentionFilter && <p role="status" className="text-sm text-muted-foreground">{filteredRequests.length} matching requests · oldest first · use the existing row actions to continue.</p>}

      <MultiSelectActionBar
        selectedRequests={selectedRequestsData}
        overallSummary={overallSelectionSummary}
        activeProjectName={activeMultiSelectProject?.name}
        projectsList={projectsForSelection}
        activeProjectIndex={activeMultiSelectProjectIndex}
        setActiveProjectIndex={setActiveMultiSelectProjectIndex}
        projectSummary={projectSummary}
        progressWidths={progressWidths}
        getHealthTheme={getHealthTheme}
        multiSelectSummary={activeProjectMultiSelectSummary}
        loadingSummary={loadingSummary}
        allSelectedActionable={selectedRequestsData.length > 0 && selectedRequestsData.every(canActOnReq)}
        onApproveSelected={handleBulkApproveReview}
        onRejectSelected={() => setBulkRejectModalOpen(true)}
        onClearSelection={() => setSelectedPayments([])}
      />

      <PaymentListTable
        displayedRequests={filteredRequests} handleViewHistory={handleViewHistory}
        handleOpenWorkflowModal={handleOpenWorkflowModal} user={user}
        isAdmin={isAdmin} isFinance={isFinance} isDirector={isDirector}
        pos={pos} getWorkflowActionButton={getWorkflowActionButton} handleSendPaymentAdvice={handleSendPaymentAdvice}
        selectedPayments={selectedPayments}
        onSelectPayment={handleSelectPayment}
        onSelectAll={handleSelectAllPayments}
        canActOnReq={canActOnReq}
        onEditPayment={handleEditPayment}
        hasMorePayments={hasMorePayments}
        loadMorePayments={loadMorePayments}
      />

      <BulkApprovalReviewModal
        open={bulkApproveModalOpen}
        onClose={() => setBulkApproveModalOpen(false)}
        selectedRequestsDetails={bulkApprovalData}
        onUpdateApprovalData={handleUpdateBulkApprovalData}
        onConfirmApprove={submitBulkApprove}
        submitting={submitting}
        canEditApprovalTds={canEditApprovalTds}
        tdsSections={tdsSections}
      />

      <BulkRejectModal
        open={bulkRejectModalOpen}
        onClose={() => setBulkRejectModalOpen(false)}
        selectedCount={selectedPayments.length}
        rejectComment={bulkRejectComment}
        setRejectComment={setBulkRejectComment}
        onConfirmReject={submitBulkReject}
        submitting={submitting}
      />

      {requestModalOpen && (
        <PaymentFormModal
          requestModalOpen={requestModalOpen}
          setRequestModalOpen={setRequestModalOpen}
          vendorCode={vendorCode}
          setVendorCode={setVendorCode}
          vendors={allAvailableVendors}
          poNo={poNo}
          handlePOChange={handlePOChange}
          vendorPOs={vendorPOs}
          grossAmount={grossAmount}
          handleGrossAmountChange={handleGrossAmountChange}
          tdsSection={tdsSection}
          handleTdsSectionChange={handleTdsSectionChange}
          tdsPct={tdsPct}
          tdsSections={tdsSections}
          tdsAmount={tdsAmount}
          setTdsAmount={setTdsAmount}
          netAmount={netAmount}
          invoiceRef={invoiceRef}
          setInvoiceRef={setInvoiceRef}
          remarks={remarks}
          setRemarks={setRemarks}
          paymentMode={paymentMode}
          setPaymentMode={setPaymentMode}
          formError={formError}
          submitting={submitting}
          handleSubmitRequest={handleSubmitRequest}
          projectSummary={projectSummary}
          progressWidths={progressWidths}
          getHealthTheme={getHealthTheme}
          getVendorPOs={getVendorPOs}
          setPoNo={setPoNo}
          isEditMode={!!editingPrId}
          editingPrId={editingPrId}
        />
      )}

      <PaymentApprovalModal
        workflowModalOpen={workflowModalOpen} setWorkflowModalOpen={setWorkflowModalOpen}
        selectedRequest={selectedRequest} workflowAction={workflowAction}
        canEditApprovalTds={canEditApprovalTds} approvalTdsSec={approvalTdsSec} setApprovalTdsSec={handleApprovalTdsSectionChange}
        approvalTdsAmt={approvalTdsAmt} setApprovalTdsAmt={setApprovalTdsAmt}
        approvalApprovedAmount={approvalApprovedAmount} setApprovalApprovedAmount={handleApprovalApprovedAmountChange}
        displayedTdsHold={displayedTdsHold} displayedApprovedAmount={displayedApprovedAmount}
        displayedNetAfterTds={displayedNetAfterTds} utr={utr} setUtr={setUtr}
        comment={comment} setComment={setComment} submitting={submitting} handleWorkflowAction={handleWorkflowActionSubmit}
        loadingSummary={loadingSummary} projectSummary={projectSummary} getHealthTheme={getHealthTheme}
        selectedRequestGross={selectedRequestGross} progressWidths={progressWidths} formError={formError}
        tdsSections={tdsSections}
      />
      
      <PaymentHistoryModal
        historyModalOpen={historyModalOpen} setHistoryModalOpen={setHistoryModalOpen}
        selectedRequest={selectedRequest} loadingHistory={loadingHistory} historyTrail={historyTrail}
        onCommentAdded={handlePaymentCommentAdded}
      />

      {/* Payment Advice Modal — Bug 1: pre-filled from Vendor Master */}
      <Dialog open={adviceModalOpen} onClose={() => setAdviceModalOpen(false)} title="Send Payment Advice">
        <div className="space-y-4">
          <div className="text-sm text-slate-400">
            {adviceContactSource === 'vendor_master'
              ? 'Email pre-filled from Vendor Master. Confirm or update before sending.'
              : 'No email on file for this vendor. Enter an email address.'}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 font-light">
              Contact Detail
              {adviceContactSource === 'vendor_master' && (
                <span className="ml-2 text-emerald-400 text-[10px] font-medium">● From Vendor Master</span>
              )}
            </label>
            <Input
              type="text"
              placeholder="Email Address"
              value={adviceContact}
              onChange={e => setAdviceContact(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-900">
            <Button variant="ghost" onClick={() => setAdviceModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => executeSendAdvice('email')}>
              Send via Email
            </Button>
          </div>
        </div>
      </Dialog>

      <QueryClarificationModal
        open={queryModalOpen}
        onClose={() => setQueryModalOpen(false)}
        payment={queryModalPayment}
        mode={queryModalMode}
        onSubmitSuccess={() => {
          refreshData();
        }}
      />
    </div>
  );
}

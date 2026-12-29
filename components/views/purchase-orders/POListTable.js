import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardContent, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Button, Input } from '../../ui/core';
import { Search, ChevronDown, ChevronUp, Eye, Send, Edit2, Clock, CheckCircle, XCircle, Copy, Trash2, Wallet, History, MessageSquare, Download, Layers, Filter, Receipt } from 'lucide-react';
import { formatCurrency, formatDate } from '../../../app/lib/utils';
import SortableHeader from '../../ui/SortableHeader';
import { exportToCSV, sortData } from '../../../app/lib/exportUtils';
import PODetailsDrawer from './PODetailsDrawer';
import CopyButton from '../../ui/CopyButton';

export default function POListTable({
  filteredPOs,
  statusFilter: propStatusFilter,
  setStatusFilter: propSetStatusFilter,
  searchQuery, setSearchQuery,
  poDateSortDir, setPoDateSortDir,
  openActionMenuPoNo, setOpenActionMenuPoNo,
  canCreate, canApprove, canManualPay, isAdmin,
  handleOpenModal, handleSubmitForApproval, handleOpenApproval, handleDuplicatePO, handleDeletePO, handleShortClosePO,
  reloadPayments, setMpDate, setMpAmount, setMpMode, setMpUtr, setMpBank, setMpRef, setMpRemarks, setMpError, setManualPayModalOpen, setEditingPoNo,
  handleViewPOHistory,
  handleSendPOEmail,
  getStatusBadge, getPaymentStatusBadge,
  hasMorePOs, loadMorePOs,
  call
}) {
  const [loadingMore, setLoadingMore] = useState(false);
  const [exportingCSV, setExportingCSV] = useState(false);
  const [sortField, setSortField] = useState('po_date');
  const [sortDir, setSortDir] = useState('desc');
  const [internalStatusFilter, setInternalStatusFilter] = useState('all');
  const statusFilter = propStatusFilter !== undefined ? propStatusFilter : internalStatusFilter;
  const setStatusFilter = propSetStatusFilter || setInternalStatusFilter;
  const [selectedPOForDrawer, setSelectedPOForDrawer] = useState(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState('items');

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  // Status Filter Logic
  const displayPOs = useMemo(() => {
    let list = filteredPOs || [];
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

    const withDerived = list.map(po => {
      const s = String(po.status || '').toLowerCase();
      const as = String(po.approval_status || '').toLowerCase();
      const isShortClosed = s === 'short closed' || s === 'short_closed' || s === 'closed' || as === 'short closed' || as === 'short_closed' || as === 'closed';
      const bal = isShortClosed ? 0 : (Number(po.po_value || 0) - Number(po.paid || 0));
      return {
        ...po,
        balance: bal
      };
    });

    return sortData(withDerived, sortField, sortDir);
  }, [filteredPOs, statusFilter, sortField, sortDir]);

  const handleExportCSV = async () => {
    setExportingCSV(true);
    try {
      let fullList = [];
      if (typeof call === 'function') {
        const res = await call('getPOsOnly', { limit: 0, offset: 0 });
        if (res && Array.isArray(res.pos) && res.pos.length > 0) {
          fullList = res.pos;
        }
      }
      if (!fullList.length) {
        fullList = filteredPOs || [];
      }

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

      const withDerived = list.map(po => {
        const s = String(po.status || '').toLowerCase();
        const as = String(po.approval_status || '').toLowerCase();
        const isShortClosed = s === 'short closed' || s === 'short_closed' || s === 'closed' || as === 'short closed' || as === 'short_closed' || as === 'closed';
        return {
          ...po,
          total_invoiced: Number(po.total_invoiced || 0),
          invoice_count: Number(po.invoice_count || 0),
          balance: isShortClosed ? 0 : (Number(po.po_value || 0) - Number(po.paid || 0))
        };
      });

      const sortedList = sortData(withDerived, sortField, sortDir);

      const columns = [
        { label: 'PO Number', key: 'po_no' },
        { label: 'PO Date', key: 'po_date', formatter: (v) => formatDate(v) },
        { label: 'Vendor', key: 'vendor_name', formatter: (v, r) => r.vendor_name || r.vendor_key },
        { label: 'Project', key: 'project' },
        { label: 'Status', key: 'status', formatter: (v, r) => r.status || r.approval_status },
        { label: 'Payment Status', key: 'payment_status' },
        { label: 'PO Value', key: 'po_value', formatter: (v) => Number(v || 0) },
        { label: 'Invoice Received', key: 'total_invoiced', formatter: (v) => Number(v || 0) },
        { label: 'Invoice Count', key: 'invoice_count', formatter: (v) => Number(v || 0) },
        { label: 'Paid Amount', key: 'paid', formatter: (v) => Number(v || 0) },
        { label: 'Balance', key: 'balance', formatter: (v) => Number(v || 0) }
      ];
      exportToCSV('Purchase_Orders_Database.csv', columns, sortedList);
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setExportingCSV(false);
    }
  };

  const handleLoadMore = async () => {
    setLoadingMore(true);
    await loadMorePOs();
    setLoadingMore(false);
  };

  return (
    <Card className="rounded-lg border-border shadow-xs overflow-hidden">
      {/* ── Toolbar & Segmented Filters ── */}
      <div className="p-3 sm:p-4 border-b border-border bg-card flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4">
        
        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1 p-1 bg-muted/50 border border-border rounded-xl flex-shrink-0 overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: `All (${filteredPOs.length})` },
            { id: 'pending', label: 'Needs Approval' },
            { id: 'approved', label: 'Active Approved' },
            { id: 'paid', label: 'Fully Paid' },
            { id: 'closed', label: 'Short Closed' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search and Export Bar */}
        <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search PO, Vendor, Project..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9 text-xs py-1.5 h-8 bg-card rounded-lg border-border w-full"
            />
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            disabled={exportingCSV}
            className="h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-lg border-border shrink-0"
          >
            <Download className="w-3.5 h-3.5 mr-1 text-muted-foreground" />
            <span className="hidden sm:inline">{exportingCSV ? 'Exporting...' : 'Export'}</span>
          </Button>
        </div>

      </div>

      <CardContent className="p-0">
        {displayPOs.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground text-sm font-medium space-y-2">
            <Layers className="w-8 h-8 mx-auto text-muted-foreground/50" />
            <p>No purchase orders found matching this filter.</p>
          </div>
        ) : (
          <>
            {/* ── Mobile View: Cards Layout ── */}
            <div className="block md:hidden p-3 space-y-3">
              {displayPOs.map((po, idx) => {
                const approvalSt = String(po.approval_status || '').trim().toLowerCase();
                const statusSt   = String(po.status || '').trim().toLowerCase();
                const rawSt      = approvalSt || statusSt || 'draft';

                const isDraft    = rawSt === 'draft' || statusSt === 'draft' || approvalSt === 'draft';
                const isPending  = statusSt.includes('pending') || statusSt.includes('submitted') || statusSt === 'under approval' ||
                                   approvalSt.includes('pending') || approvalSt.includes('submitted') || approvalSt === 'under approval';
                const isRejected = statusSt === 'rejected' || approvalSt === 'rejected';
                const isCancelled = statusSt === 'cancelled' || approvalSt === 'cancelled';
                const isShortClosed = statusSt === 'short closed' || statusSt === 'short_closed' || statusSt === 'closed' ||
                                      approvalSt === 'short closed' || approvalSt === 'short_closed' || approvalSt === 'closed';
                const isApproved = approvalSt === 'approved' || statusSt === 'approved' || statusSt === 'open' || statusSt === 'active' || statusSt === 'partially billed' || statusSt === 'billed';
                const canShortClose = (isApproved || (!isDraft && !isPending && !isRejected && !isCancelled)) && !isShortClosed;

                const poValue = Number(po.po_value || 0);
                const paid = Number(po.paid || 0);
                const calcBalance = isShortClosed ? 0 : (poValue - paid);
                const paidPct = poValue > 0 ? Math.min(100, Math.round((paid / poValue) * 100)) : 0;

                return (
                  <div
                    key={idx}
                    onClick={() => setSelectedPOForDrawer(po)}
                    className="rounded-xl border border-border bg-card p-3.5 space-y-3 cursor-pointer hover:border-border-hover transition-all shadow-2xs"
                  >
                    {/* Header: PO Number, Date, Badges */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-foreground flex items-center gap-1.5 truncate">
                          {po.po_no}
                          <CopyButton text={po.po_no} label="PO Number" />
                        </span>
                        <span className="text-[11px] text-muted-foreground font-medium shrink-0">
                          {formatDate(po.po_date)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-foreground text-xs truncate" title={po.vendor_name || po.vendor_key}>
                            {po.vendor_name || po.vendor_key}
                          </h4>
                          <p className="text-[11px] text-muted-foreground truncate">{po.project || 'General'}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                          {getStatusBadge(po.status || po.approval_status)}
                          {getPaymentStatusBadge(po.payment_status)}
                        </div>
                      </div>
                    </div>

                    {/* Financial Summary — Balanced 2x2 Grid */}
                    <div className="bg-muted/40 p-2.5 rounded-xl border border-border/70 space-y-2">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">PO Value</span>
                          <span className="font-bold text-foreground font-mono tabular-nums text-xs block">{formatCurrency(poValue)}</span>
                        </div>
                        <div className="space-y-0.5 text-right">
                          <span className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400 tracking-wider block">Invoiced</span>
                          <span className={`font-mono font-bold text-xs block ${Number(po.total_invoiced || 0) > 0 ? "text-indigo-600 dark:text-indigo-400" : "text-muted-foreground font-normal"}`}>
                            {formatCurrency(Number(po.total_invoiced || 0))}
                            {Number(po.invoice_count || 0) > 0 && ` (${po.invoice_count}b)`}
                          </span>
                        </div>
                        <div className="pt-1.5 border-t border-border/50 space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 tracking-wider block">Paid ({paidPct}%)</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums text-xs block">{formatCurrency(paid)}</span>
                        </div>
                        <div className="pt-1.5 border-t border-border/50 space-y-0.5 text-right">
                          <span className={`text-[10px] uppercase font-bold tracking-wider block ${calcBalance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}`}>Balance</span>
                          <span className={`font-bold font-mono tabular-nums text-xs block ${calcBalance < 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-foreground'}`}>{formatCurrency(calcBalance)}</span>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${paidPct}%` }} />
                      </div>
                    </div>

                    {/* Actions Row */}
                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-border/60" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => { setDrawerInitialTab('items'); setSelectedPOForDrawer(po); }}
                          className="h-7 px-2.5 text-xs text-amber-600 dark:text-amber-400 font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" /> View
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => { setDrawerInitialTab('invoices'); setSelectedPOForDrawer(po); }}
                          className="h-7 px-2.5 text-xs text-indigo-600 dark:text-indigo-400 font-semibold flex items-center gap-1"
                        >
                          <Receipt className="w-3.5 h-3.5 mr-1" /> Book Inv
                        </Button>
                      </div>

                      <div className="flex items-center gap-1">
                        {canApprove && isPending && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleOpenApproval(po, 'approve')}
                            className="h-7 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                          >
                            <CheckCircle className="w-3 h-3 mr-1" /> Approve
                          </Button>
                        )}
                        {canShortClose && handleShortClosePO && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleShortClosePO(po.po_no)}
                            className="h-7 px-2 text-[11px] text-amber-700 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10 font-medium"
                            title="Short Close PO"
                          >
                            <XCircle className="w-3 h-3 mr-1" /> Close
                          </Button>
                        )}
                        {canCreate && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenModal(po.po_no)}
                            className="h-7 px-2 text-xs"
                            title="Edit PO"
                          >
                            <Edit2 className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ── Desktop View: Table ── */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border bg-muted/40 text-muted-foreground">
                    <SortableHeader field="po_no" label="PO Number" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="w-32 pl-5" />
                    <SortableHeader field="po_date" label="PO Date" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="w-28" />
                    <SortableHeader field="vendor_name" label="Vendor Partner" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="min-w-[190px]" />
                    <SortableHeader field="project" label="Project" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="min-w-[140px]" />
                    <SortableHeader field="status" label="Status" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="w-28" />
                    <SortableHeader field="payment_status" label="Payment" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} className="w-28" />
                    <SortableHeader field="po_value" label="PO Value" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} align="right" className="w-28" />
                    <SortableHeader field="total_invoiced" label="Invoice Received" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} align="right" className="w-32" />
                    <SortableHeader field="paid" label="Paid Amount" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} align="right" className="w-28" />
                    <SortableHeader field="balance" label="Balance" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} align="right" className="w-28" />
                    <TableHead className="text-center w-28 py-3 px-4 font-medium text-[11px] text-muted-foreground tracking-wide select-none">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {displayPOs.map((po, idx) => {
                    const approvalSt = String(po.approval_status || '').trim().toLowerCase();
                    const statusSt   = String(po.status || '').trim().toLowerCase();
                    const rawSt      = approvalSt || statusSt || 'draft';

                    const isDraft    = rawSt === 'draft' || statusSt === 'draft' || approvalSt === 'draft';
                    const isPending  = statusSt.includes('pending') || statusSt.includes('submitted') || statusSt === 'under approval' ||
                                       approvalSt.includes('pending') || approvalSt.includes('submitted') || approvalSt === 'under approval';
                    const isRejected = statusSt === 'rejected' || approvalSt === 'rejected';
                    const isCancelled = statusSt === 'cancelled' || approvalSt === 'cancelled';
                    const isShortClosed = statusSt === 'short closed' || statusSt === 'short_closed' || statusSt === 'closed' ||
                                          approvalSt === 'short closed' || approvalSt === 'short_closed' || approvalSt === 'closed';
                    const isApproved = approvalSt === 'approved' || statusSt === 'approved' || statusSt === 'open' || statusSt === 'active' || statusSt === 'partially billed' || statusSt === 'billed';
                    const canShortClose = (isApproved || (!isDraft && !isPending && !isRejected && !isCancelled)) && !isShortClosed;
                    const calcBalance  = isShortClosed ? 0 : (Number(po.po_value || 0) - Number(po.paid || 0));

                    return (
                      <TableRow
                        key={idx}
                        onClick={() => { setDrawerInitialTab('items'); setSelectedPOForDrawer(po); }}
                        className="border-b border-border/50 hover:bg-muted/30 transition-colors duration-150 cursor-pointer group"
                      >
                        <TableCell className="pl-5 py-3.5 font-mono text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                          <span className="flex items-center gap-1.5">
                            {po.po_no}
                            <CopyButton text={po.po_no} label="PO Number" />
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                          {formatDate(po.po_date)}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-xs font-medium text-foreground truncate max-w-[220px]" title={po.vendor_name || po.vendor_key}>
                          <span className="truncate block">{po.vendor_name || po.vendor_key}</span>
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-xs text-muted-foreground truncate max-w-[160px]" title={po.project || ''}>
                          {po.project || 'General'}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 whitespace-nowrap">
                          {getStatusBadge(po.status || po.approval_status)}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 whitespace-nowrap">
                          {getPaymentStatusBadge(po.payment_status)}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-right font-bold text-foreground font-mono tabular-nums text-xs">
                          {formatCurrency(Number(po.po_value || 0))}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-right font-mono tabular-nums text-xs">
                          <div className="flex flex-col items-end">
                            <span className={Number(po.total_invoiced || 0) > 0 ? "font-bold text-indigo-600 dark:text-indigo-400" : "text-muted-foreground font-normal"}>
                              {formatCurrency(Number(po.total_invoiced || 0))}
                            </span>
                            {Number(po.invoice_count || 0) > 0 && (
                              <span className="text-[10px] text-muted-foreground font-medium">
                                {po.invoice_count} {po.invoice_count === 1 ? 'bill' : 'bills'}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-right font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums text-xs">
                          {formatCurrency(Number(po.paid || 0))}
                        </TableCell>
                        <TableCell className={`px-3 py-3.5 text-right font-mono tabular-nums text-xs ${calcBalance < 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'font-medium text-foreground'}`}>
                          {formatCurrency(calcBalance)}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-center relative" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-center items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => { setDrawerInitialTab('items'); setSelectedPOForDrawer(po); }}
                              title="Quick Inspect PO"
                              className="h-7 w-7 text-muted-foreground hover:text-amber-500 hover:bg-muted"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>

                            <div className="relative inline-block text-left">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenActionMenuPoNo(openActionMenuPoNo === po.po_no ? null : po.po_no);
                                }}
                                className="flex items-center gap-1 h-7 text-xs px-2 bg-muted/50 hover:bg-muted border border-border rounded-lg font-medium text-foreground"
                              >
                                More <ChevronDown className="w-3 h-3 text-muted-foreground" />
                              </Button>

                              {openActionMenuPoNo === po.po_no && (
                                <>
                                  <div className="fixed inset-0 z-10" onClick={() => setOpenActionMenuPoNo(null)} />
                                  <div className="absolute right-0 mt-1 w-48 rounded-xl border border-border bg-card shadow-xl py-1 z-20 animate-fade-in flex flex-col text-foreground">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        setDrawerInitialTab('items');
                                        setSelectedPOForDrawer(po);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-muted transition-colors text-left font-medium"
                                    >
                                      <Eye className="w-3.5 h-3.5 text-amber-500" /> Side-Drawer View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        setDrawerInitialTab('invoices');
                                        setSelectedPOForDrawer(po);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-indigo-700 dark:text-indigo-300 hover:bg-muted transition-colors text-left font-medium"
                                    >
                                      <Receipt className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Book / View Invoices
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        window.open(`/po/${encodeURIComponent(po.po_no)}`, '_blank');
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-muted transition-colors text-left font-medium"
                                    >
                                      <Download className="w-3.5 h-3.5 text-muted-foreground" /> Open PDF Sheet
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        if (handleSendPOEmail) handleSendPOEmail(po.po_no);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-muted transition-colors text-left font-medium"
                                    >
                                      <Send className="w-3.5 h-3.5 text-muted-foreground" /> Email to Vendor
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        handleOpenModal(po.po_no);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-muted transition-colors text-left font-medium"
                                    >
                                      <Edit2 className="w-3.5 h-3.5 text-muted-foreground" /> Edit PO
                                    </button>
                                    {canCreate && (isDraft || isRejected) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenActionMenuPoNo(null);
                                          handleSubmitForApproval(po.po_no);
                                        }}
                                        className="flex items-center gap-2 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 hover:bg-muted transition-colors text-left font-medium"
                                      >
                                        <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Submit Approval
                                      </button>
                                    )}
                                    {canApprove && isPending && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenActionMenuPoNo(null);
                                            handleOpenApproval(po, 'approve');
                                          }}
                                          className="flex items-center gap-2 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 hover:bg-muted transition-colors text-left font-medium"
                                        >
                                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Approve PO
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenActionMenuPoNo(null);
                                            handleOpenApproval(po, 'reject');
                                          }}
                                          className="flex items-center gap-2 px-3 py-2 text-xs text-rose-700 dark:text-rose-400 hover:bg-muted transition-colors text-left font-medium"
                                        >
                                          <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" /> Reject PO
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        handleDuplicatePO(po);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-foreground hover:bg-muted transition-colors text-left border-t border-border font-medium"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-muted-foreground" /> Duplicate
                                    </button>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenActionMenuPoNo(null);
                                          handleDeletePO(po.po_no);
                                        }}
                                        className="flex items-center gap-2 px-3 py-2 text-xs text-rose-700 dark:text-rose-400 hover:bg-muted transition-colors text-left font-medium"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" /> Delete PO
                                      </button>
                                    )}
                                    {canManualPay && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenActionMenuPoNo(null);
                                          setEditingPoNo(po.po_no);
                                          reloadPayments(po.po_no);
                                          setMpDate(new Date().toISOString().substring(0, 10));
                                          setMpAmount(''); setMpMode('Bank Transfer');
                                          setMpUtr(''); setMpBank(''); setMpRef(''); setMpRemarks('');
                                          setMpError(null);
                                          setManualPayModalOpen(true);
                                        }}
                                        className="flex items-center gap-2 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 hover:bg-muted transition-colors text-left border-t border-border font-medium"
                                      >
                                        <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Add Manual Payment
                                      </button>
                                    )}
                                    {canShortClose && handleShortClosePO && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenActionMenuPoNo(null);
                                          handleShortClosePO(po.po_no);
                                        }}
                                        className="flex items-center gap-2 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 hover:bg-muted transition-colors text-left font-medium"
                                      >
                                        <XCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Short Close PO
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuPoNo(null);
                                        handleViewPOHistory(po);
                                      }}
                                      className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-left border-t border-border font-medium"
                                    >
                                      <History className="w-3.5 h-3.5 text-muted-foreground" /> View Audit Trail
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {hasMorePOs && (
              <div className="flex justify-center p-4 border-t border-border bg-muted/20">
                <Button variant="ghost" size="sm" onClick={handleLoadMore} disabled={loadingMore} className="text-muted-foreground hover:text-foreground font-medium">
                  {loadingMore ? 'Loading...' : 'Load More Purchase Orders'}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      {/* Slide-Over Inspection Drawer */}
      <PODetailsDrawer
        po={selectedPOForDrawer}
        isOpen={Boolean(selectedPOForDrawer)}
        onClose={() => setSelectedPOForDrawer(null)}
        initialTab={drawerInitialTab}
        call={call}
        canApprove={canApprove}
        canCreate={canCreate}
        isAdmin={isAdmin}
        handleOpenApproval={handleOpenApproval}
        handleSubmitForApproval={handleSubmitForApproval}
        handleOpenModal={handleOpenModal}
        handleViewPOHistory={handleViewPOHistory}
        handleSendPOEmail={handleSendPOEmail}
        handleShortClosePO={handleShortClosePO}
      />
    </Card>
  );
}

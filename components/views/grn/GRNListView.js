'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, Button, Input, Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, StatusPill } from '../../ui/core';
import { StatCard, EmptyState, TableSkeleton } from '../../ui/PagePrimitives';
import { Camera, Search, RefreshCw, Eye, Edit2, PackageCheck, FileText } from 'lucide-react';
import { toast } from '../../ui/Toast';
import { generateGrnPdf } from '../../../app/lib/grnPdfGenerator';
import { SiteGRNModal } from './SiteGRNModal';
import { GRNConvertDrawer } from './GRNConvertDrawer';

export function GRNListView({ pos = [], call, canConvert = false, companyDetails = {}, onConverted }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [editGrn, setEditGrn] = useState(null);
  const [reviewGrnId, setReviewGrnId] = useState(null);

  const loadGRNs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await call('listGRNs', {
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: search.trim() || undefined,
        limit: 150
      });
      setRows(Array.isArray(list) ? list : []);
    } catch (err) {
      toast.error(err?.message || 'Failed to load GRNs');
    } finally {
      setLoading(false);
    }
  }, [call, statusFilter, search]);

  useEffect(() => {
    loadGRNs();
  }, [loadGRNs]);

  const stats = useMemo(() => ({
    pending: rows.filter(r => r.status === 'pending').length,
    sentBack: rows.filter(r => r.status === 'sent_back').length,
    converted: rows.filter(r => r.status === 'converted').length,
    total: rows.length
  }), [rows]);

  const handleEditSentBack = async (grnId) => {
    try {
      const detail = await call('getGRNDetail', grnId);
      setEditGrn(detail);
      setCaptureOpen(true);
    } catch (err) {
      toast.error(err?.message || 'Failed to open GRN for editing');
    }
  };

  const handleDownloadPdf = async (grnId) => {
    try {
      const detail = await call('getGRNDetail', grnId);
      generateGrnPdf({ grn: detail?.grn, items: detail?.items || [], companyDetails });
    } catch (err) {
      toast.error(err?.message || 'Failed to generate GRN PDF slip');
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Pending Review" value={stats.pending} metaTone="warning" onClick={() => setStatusFilter('pending')} />
        <StatCard label="Sent Back" value={stats.sentBack} metaTone="danger" onClick={() => setStatusFilter('sent_back')} />
        <StatCard label="Converted to Invoice" value={stats.converted} metaTone="positive" onClick={() => setStatusFilter('converted')} />
        <StatCard label="Total GRNs" value={stats.total} onClick={() => setStatusFilter('all')} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search GRN #, PO #, vendor, challan #..."
              className="pl-8 h-8 text-xs"
            />
          </div>
          <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="h-8 text-xs w-40">
            <option value="all">All Status</option>
            <option value="pending">Pending Review</option>
            <option value="sent_back">Sent Back</option>
            <option value="converted">Converted</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={loadGRNs} disabled={loading} title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={() => { setEditGrn(null); setCaptureOpen(true); }}>
            <Camera className="w-3.5 h-3.5" /> Capture Site GRN
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <TableSkeleton rows={5} cols={6} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title="No site GRNs yet"
              description="Capture a vendor invoice or delivery challan photo from site against a PO to send it to Finance."
              action={
                <Button type="button" variant="primary" size="sm" onClick={() => { setEditGrn(null); setCaptureOpen(true); }}>
                  <Camera className="w-3.5 h-3.5" /> Capture Site GRN
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>GRN #</TableHead>
                  <TableHead>PO &amp; Project</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead>Received Date</TableHead>
                  <TableHead className="text-right">Items / Qty</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(g => (
                  <TableRow key={g.id} className="cursor-pointer" onClick={() => setReviewGrnId(g.id)}>
                    <TableCell className="font-mono font-semibold whitespace-nowrap">{g.grn_no}</TableCell>
                    <TableCell>
                      <div className="font-mono text-xs">{g.po_no}</div>
                      <div className="text-[11px] text-muted-foreground">{g.project || 'General'}</div>
                    </TableCell>
                    <TableCell className="font-medium">{g.vendor_name || '—'}</TableCell>
                    <TableCell className="font-mono text-xs whitespace-nowrap">{g.received_date}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                      {g.item_count || 0} item(s) · {Number(g.total_received_qty || 0)}
                    </TableCell>
                    <TableCell>
                      <StatusPill status={g.status === 'converted' ? 'completed' : g.status} />
                    </TableCell>
                    <TableCell className="text-right space-x-1 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      <Button type="button" variant="outline" size="sm" onClick={() => setReviewGrnId(g.id)} className="h-7 px-2 text-[11px]">
                        <Eye className="w-3 h-3" /> {canConvert && g.status === 'pending' ? 'Review / Convert' : 'View'}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => handleDownloadPdf(g.id)} className="h-7 px-2 text-[11px]" title="Download GRN PDF Slip">
                        <FileText className="w-3 h-3" /> PDF
                      </Button>
                      {g.status === 'sent_back' && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => handleEditSentBack(g.id)} className="h-7 px-2 text-[11px]">
                          <Edit2 className="w-3 h-3" /> Edit
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <SiteGRNModal
        open={captureOpen}
        onClose={() => { setCaptureOpen(false); setEditGrn(null); }}
        pos={pos}
        call={call}
        editGrn={editGrn}
        onSaved={loadGRNs}
      />

      <GRNConvertDrawer
        grnId={reviewGrnId}
        onClose={() => setReviewGrnId(null)}
        call={call}
        canConvert={canConvert}
        companyDetails={companyDetails}
        onUpdated={() => { loadGRNs(); onConverted?.(); }}
      />
    </div>
  );
}

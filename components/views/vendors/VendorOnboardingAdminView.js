'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Card, CardHeader, CardTitle, CardContent, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Button, Dialog, Input, Textarea } from '../../ui/core';
import { UserCheck, ShieldAlert, CheckCircle2, XCircle, Eye, Loader2, Download, AlertTriangle, Send, Mail, Copy, Check, FileText } from 'lucide-react';
import { toast } from '../../ui/Toast';

async function call(method, ...args) {
  const token = typeof window !== 'undefined' ? (localStorage.getItem('lx_auth_token') || '') : '';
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
    throw new Error(data.error || 'API call failed');
  }
  return data.result !== undefined ? data.result : data;
}

export default function VendorOnboardingAdminView({ onVendorApproved }) {
  const [loading, setLoading] = useState(true);
  const [pendingList, setPendingList] = useState([]);
  const [invitationsList, setInvitationsList] = useState([]);
  const [subTab, setSubTab] = useState('submissions'); // 'submissions' | 'invitations'
  const [copiedToken, setCopiedToken] = useState(null);
  const [resendingId, setResendingId] = useState(null);

  const [selectedSubmission, setSelectedSubmission] = useState(null);
  const [reviewDetails, setReviewDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  
  // Action state
  const [grantPortalAccess, setGrantPortalAccess] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [subs, invs] = await Promise.all([
        call('listPendingOnboardings'),
        call('listActiveInvitations').catch(() => [])
      ]);
      setPendingList(subs || []);
      setInvitationsList(invs || []);
    } catch (err) {
      console.error('Failed to fetch onboarding admin data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCopyLink = (token) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/vendor/onboarding/${token}`;
    navigator.clipboard.writeText(link);
    setCopiedToken(token);
    toast.success('Onboarding link copied to clipboard!');
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleResendInvite = async (invitationId) => {
    setResendingId(invitationId);
    try {
      await call('resendVendorInvitation', invitationId);
      toast.success('Onboarding invitation re-sent successfully!');
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to resend invitation');
    } finally {
      setResendingId(null);
    }
  };

  const reviewRequest = useRef(0);
  const reviewReady = !!selectedSubmission && !loadingDetails &&
    reviewDetails?.submission?.submission_id === selectedSubmission.submission_id;

  const handleOpenReview = async (sub) => {
    const request = ++reviewRequest.current;
    setReviewDetails(null);
    setSelectedSubmission(sub);
    setLoadingDetails(true);
    setActionError('');
    setShowRejectForm(false);
    setRejectionReason('');
    setGrantPortalAccess(false);

    try {
      const res = await call('getOnboardingDetails', sub.submission_id);
      if (request === reviewRequest.current) setReviewDetails(res);
    } catch (err) {
      if (request === reviewRequest.current) setActionError(err.message || 'Failed to load details');
    } finally {
      if (request === reviewRequest.current) setLoadingDetails(false);
    }
  };

  const handleApprove = async () => {
    if (!reviewReady) return;
    setSubmitting(true);
    setActionError('');
    try {
      const res = await call('approveVendorOnboarding', selectedSubmission.submission_id, grantPortalAccess);
      if (res.ok) {
        setSelectedSubmission(null);
        setReviewDetails(null);
        await loadData();
        if (onVendorApproved) onVendorApproved();
      }
    } catch (err) {
      setActionError(err.message || 'Failed to approve onboarding');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!reviewReady || !rejectionReason.trim()) {
      setActionError("Rejection reason is required");
      return;
    }
    setSubmitting(true);
    setActionError('');
    try {
      const res = await call('rejectVendorOnboarding', selectedSubmission.submission_id, rejectionReason.trim());
      if (res.ok) {
        setSelectedSubmission(null);
        setReviewDetails(null);
        await loadData();
      }
    } catch (err) {
      setActionError(err.message || 'Failed to reject onboarding');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* View Title & Action Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-2 border-b border-border/50">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2 tracking-tight">
            <UserCheck className="w-4 h-4 text-amber-500" /> Vendor Onboarding Management
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Review vendor self-registrations, sent email invitations, and portal access configuration.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-muted/60 border border-border rounded-lg">
            <button
              onClick={() => setSubTab('submissions')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                subTab === 'submissions' ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Pending Submissions ({pendingList.length})
            </button>
            <button
              onClick={() => setSubTab('invitations')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
                subTab === 'invitations' ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Mail className="w-3 h-3" /> Sent Invites ({invitationsList.length})
            </button>
          </div>

          <Button size="sm" variant="outline" onClick={loadData} className="text-xs font-semibold h-8 bg-card border-border hover:bg-muted text-foreground">
            <Loader2 className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin text-amber-500' : 'text-muted-foreground'}`} />
            Refresh
          </Button>
        </div>
      </div>

      <Card className="bg-card text-card-foreground border-border shadow-sm overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-3">
              <div className="p-3 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
              <span className="font-medium">Loading onboarding data...</span>
            </div>
          ) : subTab === 'invitations' ? (
            /* Sent Invitations View */
            invitationsList.length === 0 ? (
              <div className="py-16 px-6 text-center flex flex-col items-center justify-center max-w-md mx-auto">
                <div className="w-14 h-14 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mb-4 shadow-sm">
                  <Mail className="w-7 h-7" />
                </div>
                <h4 className="text-sm font-bold text-foreground tracking-tight">No Active Sent Invitations</h4>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  No pending onboarding links have been sent yet. Click "+ Invite Vendor" to dispatch a secure tokenized link to a supplier.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border bg-muted/40">
                    <TableHead className="text-xs font-bold text-muted-foreground">Recipient Email</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Token</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Status & Expiry</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Invited By</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitationsList.map(inv => {
                    const isExpired = inv.expires_at ? new Date(inv.expires_at) < new Date() : false;
                    return (
                      <TableRow key={inv.invitation_id} className="border-b border-border/50 hover:bg-muted/30 transition-colors">
                        <TableCell className="text-xs font-semibold text-foreground">
                          {inv.email}
                        </TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground">
                          {inv.token ? `${inv.token.slice(0, 16)}...` : '—'}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="flex items-center gap-1.5">
                            <Badge variant={isExpired ? 'inactive' : 'success'} className="text-[11px] font-bold">
                              {isExpired ? 'Expired' : inv.status || 'Active'}
                            </Badge>
                            {inv.expires_at && !isExpired && (
                              <span className="text-[11px] text-muted-foreground">
                                Expires {new Date(inv.expires_at).toLocaleDateString('en-IN')}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {inv.invited_by || 'Admin'}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap space-x-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopyLink(inv.token)}
                            className="text-xs border-border text-foreground hover:bg-muted font-medium h-7"
                            title="Copy onboarding link to clipboard"
                          >
                            {copiedToken === inv.token ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
                            {copiedToken === inv.token ? 'Copied!' : 'Copy Link'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleResendInvite(inv.invitation_id)}
                            disabled={resendingId === inv.invitation_id}
                            className="text-xs border-amber-500/30 text-amber-500 hover:bg-amber-500/10 font-semibold h-7"
                            title="Re-send onboarding invitation email"
                          >
                            {resendingId === inv.invitation_id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1 text-amber-500" />
                            ) : (
                              <Send className="w-3.5 h-3.5 mr-1" />
                            )}
                            {resendingId === inv.invitation_id ? 'Sending...' : 'Resend Email'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )
          ) : (
            /* Pending Submissions View */
            pendingList.length === 0 ? (
              <div className="py-16 px-6 text-center flex flex-col items-center justify-center max-w-md mx-auto">
                <div className="w-14 h-14 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mb-4 shadow-sm">
                  <UserCheck className="w-7 h-7" />
                </div>
                <h4 className="text-sm font-bold text-foreground tracking-tight">No Pending Vendor Onboardings</h4>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  All vendor self-registrations have been reviewed. Send a new onboarding invite link to suppliers to collect their GSTIN, banking, and tax documents directly.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-border bg-muted/40">
                    <TableHead className="text-xs font-bold text-muted-foreground">Company Name</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Email & Contact</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">GSTIN / PAN</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Docs</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground">Submitted</TableHead>
                    <TableHead className="text-xs font-bold text-muted-foreground text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                {pendingList.map(sub => (
                  <TableRow key={sub.submission_id} className="border-b border-border/50 hover:bg-muted/30 transition-colors">
                    <TableCell className="text-xs font-semibold text-foreground">
                      <div>{sub.legal_name}</div>
                      {sub.trade_name && <div className="text-[11px] text-muted-foreground font-normal">{sub.trade_name}</div>}
                    </TableCell>
                    <TableCell className="text-xs text-foreground">
                      <div>{sub.email}</div>
                      <div className="text-[11px] text-muted-foreground">{sub.primary_contact_name} ({sub.primary_contact_no})</div>
                    </TableCell>
                    <TableCell className="text-xs font-mono text-foreground">
                      <div>GST: {sub.gstin || '—'}</div>
                      <div className="text-[11px] text-muted-foreground">PAN: {sub.pan || '—'}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline" className="text-[11px] border-border text-muted-foreground font-semibold">
                        {sub.document_count || 0} File(s)
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {sub.submitted_at ? new Date(sub.submitted_at).toLocaleDateString('en-IN') : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => handleOpenReview(sub)} className="text-xs border-amber-500/30 text-amber-500 hover:bg-amber-500/10 font-semibold h-7">
                        <Eye className="w-3.5 h-3.5 mr-1" /> Review
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            )
          )}
        </CardContent>
      </Card>

      {/* Detail Review Modal */}
      {selectedSubmission && (
        <Dialog open={true} onClose={() => setSelectedSubmission(null)} title={`Review Onboarding — ${selectedSubmission.legal_name}`} maxWidth="max-w-3xl">
          <div className="space-y-6">

            {actionError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-xs text-rose-400 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            {loadingDetails ? (
              <div className="py-12 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" /> Fetching detailed submission data & attachment links...
              </div>
            ) : reviewReady && (
              <>
                {/* Duplicate Warning */}
                {reviewDetails.duplicateMatch && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-300 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400" /> Potential Duplicate Vendor Match Found
                    </div>
                    <p className="text-[11px] text-amber-200/80">{reviewDetails.duplicateMessage}</p>
                  </div>
                )}

                {/* Grid Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  {/* Company Details */}
                  <div className="p-3 bg-card border border-border rounded-lg space-y-2">
                    <h4 className="font-bold text-amber-400 border-b border-border pb-1">Company Details</h4>
                    <p><span className="text-muted-foreground">Legal Name:</span> <strong className="text-foreground">{reviewDetails.submission.legal_name}</strong></p>
                    <p><span className="text-muted-foreground">Trade Name:</span> <strong className="text-foreground">{reviewDetails.submission.trade_name || '—'}</strong></p>
                    <p><span className="text-muted-foreground">GSTIN:</span> <strong className="text-foreground font-mono">{reviewDetails.submission.gstin || '—'}</strong></p>
                    <p><span className="text-muted-foreground">PAN:</span> <strong className="text-foreground font-mono">{reviewDetails.submission.pan || '—'}</strong></p>
                    <p><span className="text-muted-foreground">Address:</span> <strong className="text-foreground">{[reviewDetails.submission.address, reviewDetails.submission.city, reviewDetails.submission.state, reviewDetails.submission.pincode].filter(Boolean).join(', ') || '—'}</strong></p>
                  </div>

                  {/* Contact & Banking */}
                  <div className="p-3 bg-card border border-border rounded-lg space-y-2">
                    <h4 className="font-bold text-amber-400 border-b border-border pb-1">Contact & Banking Info</h4>
                    <p><span className="text-muted-foreground">Primary Contact:</span> <strong className="text-foreground">{reviewDetails.submission.primary_contact_name} ({reviewDetails.submission.primary_contact_no})</strong></p>
                    <p><span className="text-muted-foreground">Accounts Contact:</span> <strong className="text-foreground">{reviewDetails.submission.accounts_contact_name || '—'}</strong></p>
                    <p><span className="text-muted-foreground">Bank Name:</span> <strong className="text-foreground">{reviewDetails.submission.bank_name || '—'}</strong></p>
                    <p><span className="text-muted-foreground">Account No:</span> <strong className="text-foreground font-mono">{reviewDetails.submission.bank_account || '—'}</strong></p>
                    <p><span className="text-muted-foreground">IFSC / Branch:</span> <strong className="text-foreground font-mono">{reviewDetails.submission.ifsc || '—'} ({reviewDetails.submission.branch || '—'})</strong></p>
                  </div>
                </div>

                {/* Submitted Documents */}
                <div className="p-3 bg-card border border-border rounded-lg space-y-2">
                  <h4 className="font-bold text-foreground border-b border-border pb-1 text-xs flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-amber-500" /> Submitted Documents
                  </h4>
                  {!reviewDetails.documents || reviewDetails.documents.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">No documents attached by vendor.</p>
                  ) : (
                    <div className="space-y-2">
                      {reviewDetails.documents.map((doc, idx) => {
                        const fileSizeKB = doc.file_size ? `${Math.ceil(doc.file_size / 1024)} KB` : null;
                        const fileUrl = doc.id && `/api/attachments/${encodeURIComponent(doc.id)}`;
                        return (
                          <div key={idx} className="flex items-center justify-between text-xs p-2.5 bg-muted/40 rounded-lg border border-border gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground truncate">{doc.file_name}</div>
                              <div className="text-[11px] text-muted-foreground mt-0.5">
                                {doc.file_type || 'File'}{fileSizeKB ? ` · ${fileSizeKB}` : ''}{doc.uploaded_by ? ` · by ${doc.uploaded_by}` : ''}
                              </div>
                            </div>
                            {fileUrl ? (
                              <a
                                href={fileUrl}
                                target="_blank"
                                rel="noreferrer"
                                download={doc.file_name || 'document'}
                                className="flex-shrink-0 text-amber-500 hover:text-amber-400 hover:underline text-[11px] font-bold flex items-center gap-1 border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 rounded-lg transition-colors"
                              >
                                <Download className="w-3 h-3" /> View / Download
                              </a>
                            ) : (
                              <span className="text-[11px] text-muted-foreground italic flex-shrink-0">No preview</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Portal Access Setting */}
                <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-foreground">
                    <input
                      type="checkbox"
                      checked={grantPortalAccess}
                      onChange={e => setGrantPortalAccess(e.target.checked)}
                      className="rounded border-border bg-background text-amber-500 focus:ring-amber-400"
                    />
                    <span>Grant B2B Vendor Portal Access upon Approval</span>
                  </label>
                  <p className="text-[11px] text-muted-foreground pl-6">
                    If checked, portal user credentials will be generated and a Portal Welcome Email containing access instructions will be sent to <strong className="text-foreground">{reviewDetails.submission.email}</strong>.
                    If unchecked, the vendor will be onboarded into the Vendor Master with Portal Access <strong className="text-amber-400">Disabled</strong>.
                  </p>
                </div>

                {/* Rejection Form Box */}
                {showRejectForm && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg space-y-2 text-xs">
                    <label className="font-semibold text-rose-300">Rejection Reason *</label>
                    <Textarea
                      value={rejectionReason}
                      onChange={e => setRejectionReason(e.target.value)}
                      placeholder="Specify required corrections or reason for rejection..."
                      rows={2}
                      className="bg-background border-border text-xs"
                    />
                  </div>
                )}
              </>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-border">
              <Button type="button" variant="ghost" onClick={() => setSelectedSubmission(null)} className="text-xs">
                Cancel
              </Button>

              <div className="flex gap-2">
                {!showRejectForm ? (
                  <>
                    <Button type="button" variant="outline" onClick={() => setShowRejectForm(true)} className="text-xs border-rose-500/30 text-rose-400 hover:bg-rose-500/10">
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                    </Button>
                    <Button type="button" onClick={handleApprove} disabled={!reviewReady || submitting} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4">
                      {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                      Approve Vendor
                    </Button>
                  </>
                ) : (
                  <Button type="button" onClick={handleReject} disabled={!reviewReady || submitting || !rejectionReason.trim()} className="text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold px-4">
                    {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                    Confirm Rejection
                  </Button>
                )}
              </div>
            </div>

          </div>
        </Dialog>
      )}
    </div>
  );
}

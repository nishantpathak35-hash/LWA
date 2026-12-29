import React, { useState } from 'react';
import { Card, CardContent, Button } from '../../../ui/core';
import { ArrowLeft, Edit2, Trash2, CheckCircle, XCircle, RefreshCw } from 'lucide-react';
import { useAppState } from '../../../StateProvider';
import { toast } from '../../../ui/Toast';

export default function DPRDetailView({ dpr, onNavigate, onEdit }) {
  const { user, call } = useAppState();
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(dpr);

  const userRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : []);
  const isApprover = user?.is_admin || userRoles.some(r => ['admin', 'director', 'approver', 'manager', 'finance'].includes(String(r).toLowerCase()));

  const handleUpdateStatus = async (status) => {
    if (!confirm(`Are you sure you want to change the status of this report to ${status}?`)) return;
    setLoading(true);
    try {
      await call('updateDPR', report.id, {
          approval_status: status,
          expected_updated_at: report.updated_at
      });
      const fresh = await call('getDPR', report.id);
      if (fresh) {
        setReport(fresh);
      }
      toast.success(`DPR status updated to ${status}`);
    } catch (err) {
      toast.error("Failed to update status: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Are you sure you want to DELETE this daily progress report? This cannot be undone.")) return;
    setLoading(true);
    try {
      await call('deleteDPR', { id: report.id });
      toast.success("DPR deleted successfully.");
      onNavigate('history');
    } catch (err) {
      toast.error("Failed to delete DPR: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const dprData = typeof report.data === 'string' ? JSON.parse(report.data) : (report.data || {});
  const floors = dprData.floors || [];
  const materials = dprData.materials || [];
  const issues = dprData.issues || [];
  const visitors = dprData.visitors || [];
  const photos = dprData.photos || [];

  return (
    <div className="space-y-6">
      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card/50 p-4 rounded-lg border border-border">
        <button onClick={() => onNavigate('history')} className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to History
        </button>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Button variant="outline" onClick={() => onEdit(report)}>
            <Edit2 className="w-4 h-4 mr-2" /> Edit DPR
          </Button>
          {isApprover && (
            <Button variant="outline" onClick={handleDelete} className="border-red-500/30 hover:bg-red-500/10 text-red-400">
              <Trash2 className="w-4 h-4 mr-2" /> Delete
            </Button>
          )}
        </div>
      </div>

      {/* Main Grid Info */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Floors Progression */}
          {floors.map((floor, fIdx) => (
            <Card key={fIdx} className="bg-card/40 border-border">
              <CardContent className="p-5 space-y-4">
                <h3 className="text-lg font-semibold text-primary border-b border-border pb-2">{floor.name || `Floor ${fIdx + 1}`}</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Manpower */}
                  <div>
                    <h4 className="text-sm font-semibold text-foreground/80 mb-2">Manpower</h4>
                    <div className="space-y-1 bg-background p-3 rounded border border-border">
                      {(floor.manpower || []).map((mp, mIdx) => (
                        <div key={mIdx} className="flex justify-between text-xs text-muted-foreground">
                          <span>{mp.team}</span>
                          <span className="font-semibold text-foreground">{mp.count}</span>
                        </div>
                      ))}
                      {(!floor.manpower || floor.manpower.length === 0) && <p className="text-xs text-muted-foreground">No manpower logged.</p>}
                    </div>
                  </div>

                  {/* Work Done */}
                  <div>
                    <h4 className="text-sm font-semibold text-foreground/80 mb-2">Work Done</h4>
                    <ul className="space-y-1.5 list-disc list-inside text-xs text-muted-foreground bg-background p-3 rounded border border-border">
                      {(floor.workDone || []).map((w, wIdx) => (
                        <li key={wIdx}>
                          {w.task} {w.progress ? <span className="text-primary font-medium ml-1">[{w.progress}%]</span> : ''}
                        </li>
                      ))}
                      {(!floor.workDone || floor.workDone.length === 0) && <p className="text-xs text-muted-foreground">No work done logged.</p>}
                    </ul>
                  </div>
                </div>

                {/* Tomorrow's Plan */}
                {floor.tomorrowPlan && floor.tomorrowPlan.length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold text-foreground/80 mb-2">Tomorrow's Plan</h4>
                    <ul className="space-y-1 list-disc list-inside text-xs text-muted-foreground bg-background p-3 rounded border border-border">
                      {floor.tomorrowPlan.map((p, pIdx) => (
                        <li key={pIdx}>{p.task}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}

          {/* Photos */}
          {photos.length > 0 && (
            <Card className="bg-card/40 border-border">
              <CardContent className="p-5">
                <h3 className="text-md font-semibold text-foreground mb-4">Site Photos</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {photos.map((ph, pIdx) => (
                    <div key={pIdx} className="bg-background p-2 rounded border border-border">
                      <img src={ph.url} alt={ph.caption || "Site Photo"} className="w-full h-48 object-cover rounded" />
                      {ph.caption && <p className="text-xs text-muted-foreground mt-2 text-center italic">"{ph.caption}"</p>}
                      {ph.floor && <p className="text-[11px] text-primary mt-1 text-center font-semibold uppercase">{ph.floor}</p>}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar Info & Workflow */}
        <div className="space-y-6">
          {/* Metadata details */}
          <Card className="bg-card/40 border-border">
            <CardContent className="p-4 space-y-4">
              <h3 className="text-md font-semibold text-foreground border-b border-border pb-2">Details</h3>
              
              <div className="space-y-3 text-sm">
                <div>
                  <span className="text-xs text-muted-foreground block">Project</span>
                  <span className="text-foreground font-medium">{report.project}</span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Site</span>
                  <span className="text-foreground">{report.site || 'N/A'}</span>
                </div>
                {dprData.seqId && (
                  <div>
                    <span className="text-xs text-muted-foreground block">DPR Serial ID</span>
                    <span className="text-foreground font-mono font-semibold">{dprData.seqId}</span>
                  </div>
                )}
                {report.client && (
                  <div>
                    <span className="text-xs text-muted-foreground block">Client</span>
                    <span className="text-foreground">{report.client}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-xs text-muted-foreground block">Weather</span>
                    <span className="text-foreground">{report.weather || 'Normal'}</span>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground block">Shift</span>
                    <span className="text-foreground">{report.shift || 'Day'}</span>
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground block">Status</span>
                  <span className={`px-2 py-0.5 rounded text-xs inline-block mt-1 font-semibold ${
                    report.status === 'Delayed' || report.status === 'Critical' ? 'bg-red-500/10 text-red-400' : 'bg-emerald-500/10 text-emerald-400'
                  }`}>
                    {report.status || 'Normal'}
                  </span>
                </div>
                {report.remarks && (
                  <div>
                    <span className="text-xs text-muted-foreground block">Remarks</span>
                    <span className="text-foreground/80 text-xs italic">"{report.remarks}"</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Materials, Issues, Visitors summary */}
          {(materials.length > 0 || issues.length > 0 || visitors.length > 0) && (
            <Card className="bg-card/40 border-border">
              <CardContent className="p-4 space-y-4">
                <h3 className="text-md font-semibold text-foreground border-b border-border pb-2">Logs Summary</h3>
                
                {materials.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted-foreground mb-1">Materials</h4>
                    <div className="space-y-1 text-xs">
                      {materials.map((m, idx) => (
                        <div key={idx} className="flex justify-between border-b border-border py-1 text-foreground/80">
                          <span>{m.item}</span>
                          <span>{m.quantity} {m.unit}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {issues.length > 0 && (
                  <div className="mt-3">
                    <h4 className="text-xs font-semibold text-muted-foreground mb-1">Issues</h4>
                    <ul className="list-disc list-inside space-y-1 text-xs text-red-400 bg-red-950/20 p-2 rounded border border-red-900/30">
                      {issues.map((i, idx) => (
                        <li key={idx}>{i.issue || i.description}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {visitors.length > 0 && (
                  <div className="mt-3">
                    <h4 className="text-xs font-semibold text-muted-foreground mb-1">Visitors</h4>
                    <div className="space-y-1 text-xs text-foreground/80">
                      {visitors.map((v, idx) => (
                        <div key={idx} className="bg-background p-1.5 rounded border border-border mt-1">
                          <span className="font-medium">{v.visitor}</span>
                          {v.purpose && <span className="text-muted-foreground block text-[11px]">Purpose: {v.purpose}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Workflow Status / Signatures */}
          <Card className="bg-card/40 border-border">
            <CardContent className="p-4 space-y-4">
              <h3 className="text-md font-semibold text-foreground border-b border-border pb-2">Approval Workflow</h3>
              
              <div className="space-y-2 text-xs text-muted-foreground">
                <div>
                  <span className="block text-muted-foreground">Prepared By</span>
                  <span className="text-foreground font-medium text-sm">{report.prepared_by || 'Unknown'}</span>
                </div>
                {report.checked_by && (
                  <div>
                    <span className="block text-muted-foreground">Checked By</span>
                    <span className="text-foreground font-medium">{report.checked_by}</span>
                  </div>
                )}
                {report.approved_by && (
                  <div>
                    <span className="block text-muted-foreground">Approved By</span>
                    <span className="text-emerald-400 font-medium">{report.approved_by}</span>
                  </div>
                )}
                <div>
                  <span className="block text-muted-foreground">Current Status</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] inline-block font-semibold mt-1 uppercase ${
                    report.approval_status === 'Approved' ? 'bg-emerald-500/10 text-emerald-400' :
                    report.approval_status === 'Rejected' ? 'bg-red-500/10 text-red-400' :
                    report.approval_status === 'Checked' ? 'bg-blue-500/10 text-blue-400' :
                    'bg-amber-500/10 text-amber-400'
                  }`}>
                    {report.approval_status || 'Draft'}
                  </span>
                </div>
              </div>

              {isApprover && report.approval_status !== 'Approved' && (
                <div className="flex flex-col gap-2 pt-2 border-t border-border">
                  <span className="text-xs text-muted-foreground font-semibold mb-1">Actions</span>
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => handleUpdateStatus('Approved')} disabled={loading} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-black text-xs font-semibold py-2">
                      <CheckCircle className="w-3.5 h-3.5 mr-1" /> Approve
                    </Button>
                    <Button variant="outline" onClick={() => handleUpdateStatus('Rejected')} disabled={loading} className="flex-1 border-red-500/30 text-red-400 text-xs font-semibold py-2">
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                    </Button>
                  </div>
                  <Button variant="outline" onClick={() => handleUpdateStatus('Draft')} disabled={loading} className="w-full text-xs font-semibold py-2">
                    <RefreshCw className="w-3.5 h-3.5 mr-1" /> Send Back to Draft
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

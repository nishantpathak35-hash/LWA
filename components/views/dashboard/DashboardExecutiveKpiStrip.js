'use client';

import React from 'react';
import { fmtLakhs, num } from './dashboard-utils';

export default function DashboardExecutiveKpiStrip({
  totPV,
  totInflow,
  totOut,
  totPendInflow,
  totBCS,
  totPO,
  totAGM,
  totPGM,
  totBal,
  projectsCount = 0
}) {
  const collectionPct = totPV > 0 ? Math.min(Math.round((totInflow / totPV) * 100), 100) : 0;
  const netBuffer = totInflow - totOut;
  const poCommitmentPct = totBCS > 0 ? Math.min(Math.round((totPO / totBCS) * 100), 100) : 0;

  return (
    <div className="space-y-3">
      {/* Primary metrics — calm studio-grade elevated planes */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className="bg-card border border-border rounded-lg p-4 col-span-2 lg:col-span-1 flex flex-col justify-between"
          style={{ boxShadow: 'var(--surface-shadow)' }}
        >
          <span className="text-xs font-medium text-muted-foreground">Total Contract Value</span>
          <div className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-foreground mt-2 tabular-nums">{fmtLakhs(totPV)}</div>
          <span className="text-[11px] text-muted-foreground mt-2 block">{projectsCount} active projects</span>
        </div>

        <div
          className="bg-card border border-border rounded-lg p-4 flex flex-col justify-between"
          style={{ boxShadow: 'var(--surface-shadow)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Inflow Realized</span>
            <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">{collectionPct}%</span>
          </div>
          <div className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-foreground mt-2 tabular-nums">{fmtLakhs(totInflow)}</div>
          <div className="mt-2.5 h-1 w-full rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${collectionPct}%` }} />
          </div>
        </div>

        <div
          className="bg-card border border-border rounded-lg p-4 flex flex-col justify-between"
          style={{ boxShadow: 'var(--surface-shadow)' }}
        >
          <span className="text-xs font-medium text-muted-foreground">Treasury Outflow</span>
          <div className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-foreground mt-2 tabular-nums">{fmtLakhs(totOut)}</div>
          <span className="text-[11px] text-muted-foreground mt-2 block tabular-nums">Pending inflow: {fmtLakhs(totPendInflow)}</span>
        </div>

        <div
          className="bg-card border border-border rounded-lg p-4 flex flex-col justify-between"
          style={{ boxShadow: 'var(--surface-shadow)' }}
        >
          <span className="text-xs font-medium text-muted-foreground">Net Cash Buffer</span>
          <div className={`text-[26px] leading-tight font-semibold tracking-[-0.025em] mt-2 tabular-nums ${netBuffer >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {netBuffer >= 0 ? `+${fmtLakhs(netBuffer)}` : fmtLakhs(netBuffer)}
          </div>
          <span className="text-[11px] text-muted-foreground mt-2 block">Inflow − Outflow</span>
        </div>
      </div>

      {/* Secondary metrics — quiet hairline rail */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 rounded-lg border border-border/80 bg-muted/30 text-xs">
        <div className="flex items-baseline gap-1.5">
          <span className="text-muted-foreground">BCS Budget</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtLakhs(totBCS)}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="text-muted-foreground">POs Issued</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtLakhs(totPO)}</span>
          <span className="text-muted-foreground text-[11px] tabular-nums">({poCommitmentPct}%)</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="text-muted-foreground">Planned GM</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtLakhs(totPGM)}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="text-muted-foreground">Actual GM</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtLakhs(totAGM)}</span>
        </div>
        <div className="flex items-baseline gap-1.5 ml-auto">
          <span className="text-muted-foreground">Balance</span>
          <span className="font-semibold text-foreground tabular-nums">{fmtLakhs(totBal)}</span>
        </div>
      </div>
    </div>
  );
}

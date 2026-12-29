'use client';

import React from 'react';
import { cn } from '../../app/lib/utils';

/**
 * Consistent screen header: concise title, optional 1-line subtitle, right-aligned actions.
 */
export function PageHeader({ title, description, actions, className }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border', className)}>
      <div className="space-y-0.5 min-w-0">
        <h1 className="text-base font-semibold tracking-tight text-foreground truncate">{title}</h1>
        {description && (
          <p className="text-xs text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

/**
 * Calm, architectural KPI tile — flat border, tabular numbers, no glows or clutter.
 */
export function StatCard({ label, value, meta, metaTone = 'muted', icon: Icon, className, onClick }) {
  const toneClass = {
    muted: 'text-muted-foreground',
    positive: 'text-emerald-600 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-red-600 dark:text-red-400',
    primary: 'text-primary'
  }[metaTone] || 'text-muted-foreground';

  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'text-left p-3.5 rounded-lg border border-border bg-card transition-colors duration-150',
        onClick && 'hover:border-primary/40 cursor-pointer',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground truncate">{label}</span>
        {Icon && <Icon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
      </div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="text-lg font-semibold tracking-tight text-foreground tabular-nums">{value}</span>
        {meta && <span className={cn('text-xs font-medium whitespace-nowrap', toneClass)}>{meta}</span>}
      </div>
    </Comp>
  );
}

/**
 * Clean filter bar container keeping all search/select controls vertically aligned.
 */
export function FilterBar({ children, className }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {children}
    </div>
  );
}

/**
 * Restraint-first empty state replacing plain "No data found." rows.
 */
export function EmptyState({ icon: Icon, title = 'No records yet', description, action, className }) {
  return (
    <div className={cn('py-10 px-4 text-center flex flex-col items-center justify-center gap-2', className)}>
      {Icon && (
        <div className="w-9 h-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center mb-0.5">
          <Icon className="w-4 h-4" />
        </div>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="text-xs text-muted-foreground max-w-sm">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * Subtle shimmer rows matching ERP table density.
 */
export function TableSkeleton({ rows = 5, cols = 6 }) {
  return (
    <div className="divide-y divide-border/60">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="flex items-center gap-4 px-4 py-3 animate-pulse">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div
              key={cIdx}
              className={cn(
                'h-3 rounded bg-muted',
                cIdx === 0 ? 'w-24' : cIdx === cols - 1 ? 'w-16 ml-auto' : 'flex-1 max-w-[160px]'
              )}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

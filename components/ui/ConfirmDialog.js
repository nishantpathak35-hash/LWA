'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import { Dialog, Button } from './core';
import { AlertTriangle } from 'lucide-react';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);

  const confirm = useCallback((options) => {
    const opts = typeof options === 'string' ? { message: options } : (options || {});
    return new Promise((resolve) => {
      setState({
        title: opts.title || 'Please confirm',
        message: opts.message || 'Are you sure you want to continue?',
        confirmLabel: opts.confirmLabel || 'Confirm',
        cancelLabel: opts.cancelLabel || 'Cancel',
        variant: opts.variant || 'default', // 'default' | 'destructive'
        resolve
      });
    });
  }, []);

  const closeWith = (value) => {
    if (state?.resolve) state.resolve(value);
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <Dialog
          open={Boolean(state)}
          onClose={() => closeWith(false)}
          title={state.title}
          maxWidth="max-w-sm"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              {state.variant === 'destructive' && (
                <div className="w-8 h-8 rounded-md bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
              )}
              <p className="text-sm text-foreground leading-relaxed">{state.message}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => closeWith(false)}>
                {state.cancelLabel}
              </Button>
              <Button
                type="button"
                variant={state.variant === 'destructive' ? 'destructive' : 'primary'}
                size="sm"
                onClick={() => closeWith(true)}
                autoFocus
              >
                {state.confirmLabel}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (ctx) return ctx;
  return async (options) => {
    if (typeof window === 'undefined') return false;
    const msg = typeof options === 'string' ? options : (options?.message || 'Are you sure?');
    return window.confirm(msg);
  };
}

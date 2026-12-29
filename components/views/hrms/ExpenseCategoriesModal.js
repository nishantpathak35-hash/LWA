'use client';

import React, { useState, useEffect } from 'react';
import { Dialog, Button, Input } from '../../ui/core';
import { Plus, Save } from 'lucide-react';

export function ExpenseCategoriesModal({ open, onClose, callRpc, showToast, onSaved }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingCode, setSavingCode] = useState('');
  const [newCat, setNewCat] = useState({ name: '', daily_limit: 0, monthly_limit: 0, receipt_required_above: 500, is_mileage: false, mileage_rate: 0, tally_ledger: '' });

  const load = async () => {
    setLoading(true);
    try {
      const list = await callRpc('listExpenseCategories', { include_inactive: true });
      setRows(Array.isArray(list) ? list : []);
    } catch (err) {
      showToast(err?.message || 'Failed to load categories', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  const handleSaveRow = async (cat) => {
    setSavingCode(cat.code || cat.name);
    try {
      await callRpc('saveExpenseCategory', cat);
      showToast(`Saved policy for "${cat.name}".`);
      await load();
      onSaved?.();
    } catch (err) {
      showToast(err?.message || 'Failed to save category', 'error');
    } finally {
      setSavingCode('');
    }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newCat.name.trim()) return;
    await handleSaveRow({ ...newCat, is_active: 1 });
    setNewCat({ name: '', daily_limit: 0, monthly_limit: 0, receipt_required_above: 500, is_mileage: false, mileage_rate: 0, tally_ledger: '' });
  };

  return (
    <Dialog open={open} onClose={onClose} title="Expense Categories & Policy Limits" maxWidth="max-w-4xl">
      <div className="space-y-4 text-xs">
        <p className="text-muted-foreground">
          Policy rules are <strong>flag-only</strong> — employees can still submit claims, and over-limit / missing-receipt claims are automatically flagged for approvers.
        </p>

        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="p-2 text-left">Category</th>
                <th className="p-2 text-right">Daily Limit (₹)</th>
                <th className="p-2 text-right">Monthly Limit (₹)</th>
                <th className="p-2 text-right">Receipt ≥ (₹)</th>
                <th className="p-2 text-right">Mileage ₹/KM</th>
                <th className="p-2 text-left">Tally Ledger</th>
                <th className="p-2 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr><td colSpan={7} className="p-4 text-center text-muted-foreground">Loading...</td></tr>
              ) : rows.map((r, i) => (
                <tr key={r.id || r.code}>
                  <td className="p-2 font-semibold">{r.name}</td>
                  <td className="p-2"><Input type="number" min="0" value={r.daily_limit} onChange={e => setRows(p => p.map((x, idx) => idx === i ? { ...x, daily_limit: Number(e.target.value) } : x))} className="h-7 w-24 text-right ml-auto" /></td>
                  <td className="p-2"><Input type="number" min="0" value={r.monthly_limit} onChange={e => setRows(p => p.map((x, idx) => idx === i ? { ...x, monthly_limit: Number(e.target.value) } : x))} className="h-7 w-24 text-right ml-auto" /></td>
                  <td className="p-2"><Input type="number" min="0" value={r.receipt_required_above} onChange={e => setRows(p => p.map((x, idx) => idx === i ? { ...x, receipt_required_above: Number(e.target.value) } : x))} className="h-7 w-24 text-right ml-auto" /></td>
                  <td className="p-2"><Input type="number" min="0" step="0.5" value={r.mileage_rate || 0} onChange={e => setRows(p => p.map((x, idx) => idx === i ? { ...x, mileage_rate: Number(e.target.value), is_mileage: Number(e.target.value) > 0 ? 1 : 0 } : x))} className="h-7 w-20 text-right ml-auto" /></td>
                  <td className="p-2"><Input value={r.tally_ledger || ''} onChange={e => setRows(p => p.map((x, idx) => idx === i ? { ...x, tally_ledger: e.target.value } : x))} className="h-7 w-40" /></td>
                  <td className="p-2 text-center">
                    <Button type="button" size="sm" variant="outline" disabled={savingCode === (r.code || r.name)} onClick={() => handleSaveRow(r)} className="h-7 px-2 gap-1">
                      <Save className="w-3 h-3" /> Save
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAdd} className="p-3 rounded-xl border border-dashed border-border bg-muted/20 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
          <div className="sm:col-span-2"><label className="font-medium">New Category Name</label><Input value={newCat.name} onChange={e => setNewCat(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Client Gifts" className="mt-1 h-8" /></div>
          <div><label className="font-medium">Daily ₹</label><Input type="number" min="0" value={newCat.daily_limit} onChange={e => setNewCat(p => ({ ...p, daily_limit: Number(e.target.value) }))} className="mt-1 h-8" /></div>
          <div><label className="font-medium">Receipt ≥ ₹</label><Input type="number" min="0" value={newCat.receipt_required_above} onChange={e => setNewCat(p => ({ ...p, receipt_required_above: Number(e.target.value) }))} className="mt-1 h-8" /></div>
          <div><label className="font-medium">Tally Ledger</label><Input value={newCat.tally_ledger} onChange={e => setNewCat(p => ({ ...p, tally_ledger: e.target.value }))} placeholder="Optional" className="mt-1 h-8" /></div>
          <Button type="submit" size="sm" className="h-8 gap-1"><Plus className="w-3.5 h-3.5" /> Add</Button>
        </form>
      </div>
    </Dialog>
  );
}

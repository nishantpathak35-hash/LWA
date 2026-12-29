import { describe, it, expect, beforeEach, vi } from 'vitest';
import { queryGet, queryAll, queryRun } from '../../app/lib/db.js';
import { submitGRN, getPOItemsForGRN, listPOOptionsForGRN, reviewGRN, convertGRNToInvoice } from '../../app/lib/api/grn.js';
import { isGrnOnlyUser } from '../../app/lib/permissions.js';
import { uploadAttachment } from '../../app/lib/api/attachments.js';
import { PORepository } from '../../src/modules/purchase-orders/repositories/PORepository.ts';
import { InvoiceRepository } from '../../src/modules/invoices/repositories/InvoiceRepository.ts';

vi.mock('../../app/lib/api/attachments.js', () => ({
  uploadAttachment: vi.fn(async () => ({ ok: true, url: '/api/attachments/77' }))
}));

vi.mock('../../app/lib/api/notifications.js', () => ({
  createNotifications: vi.fn(async () => ({ ok: true }))
}));

vi.mock('../../app/lib/api/core.js', () => ({
  logAudit: vi.fn(async () => {})
}));

const siteSession = { email: 'site@luxeworxatelier.com', name: 'Site Eng', roles: ['site'] };
const finSession = { email: 'fin@luxeworxatelier.com', name: 'Finance', roles: ['finance'] };

describe('Site GRN -> Finance Invoice Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(queryRun).mockResolvedValue({ lastInsertRowid: 11, rowsAffected: 1 } as any);
    vi.mocked(queryAll).mockResolvedValue([]);
    vi.spyOn(PORepository, 'findById').mockResolvedValue({
      po_no: 'PO-2026-001',
      project: 'Villa A',
      vendor_code: 'V-01',
      vendor_name: 'ABC Marble',
      approval_status: 'Approved',
      status: 'Approved'
    } as any);
    vi.spyOn(PORepository, 'findItemsByPoNo').mockResolvedValue([
      { id: 1, description: 'Italian Marble', unit: 'SqFt', qty: 100, rate: 500, tax_pct: 18 }
    ] as any);
  });

  it('requires at least one PO line item with received_qty > 0 when PO has items', async () => {
    await expect(submitGRN({
      po_no: 'PO-2026-001',
      invoicePhotoName: 'bill.jpg',
      invoicePhotoData: 'data:image/jpeg;base64,AAAA',
      items: []
    }, siteSession)).rejects.toThrow(/at least one PO line item/i);
  });

  it('supports multiple partial GRNs and computes remaining_qty correctly', async () => {
    vi.mocked(queryAll).mockResolvedValue([
      { po_item_id: 1, desc_key: 'italian marble', total_received: 40 }
    ] as any);
    const res = await getPOItemsForGRN('PO-2026-001', siteSession);
    expect(res.items[0].ordered_qty).toBe(100);
    expect(res.items[0].already_received_qty).toBe(40);
    expect(res.items[0].remaining_qty).toBe(60);
  });

  it('allows site user to submit GRN with photo and line items', async () => {
    const res = await submitGRN({
      po_no: 'PO-2026-001',
      received_date: '2026-12-29',
      challan_no: 'DC-99',
      invoicePhotoName: 'bill.jpg',
      invoicePhotoType: 'image/jpeg',
      invoicePhotoData: 'data:image/jpeg;base64,AAAA',
      items: [{ po_item_id: 1, description: 'Italian Marble', unit: 'SqFt', ordered_qty: 100, received_qty: 40, condition: 'good' }]
    }, siteSession);

    expect(res.ok).toBe(true);
    expect(res.grn_no).toMatch(/^GRN-/);
    expect(uploadAttachment).toHaveBeenCalledTimes(1);
  });

  it('blocks non-finance users from converting or reviewing GRNs', async () => {
    await expect(convertGRNToInvoice(11, { invoiceNumber: 'INV-1', invoiceTotal: 1000 }, siteSession))
      .rejects.toThrow(/AUTH:/i);
    await expect(reviewGRN(11, 'reject', 'bad photo', siteSession))
      .rejects.toThrow(/AUTH:/i);
  });

  it('converts pending GRN to a Submitted invoice and reuses existing Cloudinary photo', async () => {
    const createSpy = vi.spyOn(InvoiceRepository, 'create').mockResolvedValue(undefined);
    vi.spyOn(InvoiceRepository, 'checkDuplicateInvoice').mockResolvedValue(null);
    vi.mocked(queryGet).mockImplementation(async (sql: string) => {
      if (sql.includes('FROM goods_receipts WHERE id = ?')) {
        return {
          id: 11,
          grn_no: 'GRN-2026-ABCD',
          po_no: 'PO-2026-001',
          project: 'Villa A',
          vendor_code: 'V-01',
          vendor_name: 'ABC Marble',
          received_date: '2026-12-29',
          challan_no: 'DC-99',
          invoice_photo_url: '/api/attachments/77',
          status: 'pending',
          submitted_by: 'site@luxeworxatelier.com'
        };
      }
      if (sql.includes('FROM attachments WHERE id = ?')) {
        return { file_name: 'bill.jpg', file_type: 'image/jpeg', file_size: 1234, file_data: 'https://res.cloudinary.com/demo/bill.jpg' };
      }
      return null;
    });

    const res = await convertGRNToInvoice(11, {
      invoiceNumber: 'INV-2026-88',
      invoiceDate: '2026-12-29',
      subtotal: 20000,
      cgstAmount: 1800,
      sgstAmount: 1800,
      invoiceTotal: 23600
    }, finSession);

    expect(res.ok).toBe(true);
    expect(res.status).toBe('Submitted');
    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
      invoice_number: 'INV-2026-88',
      status: 'Submitted',
      source: 'grn_conversion'
    }));
    // Reused attachment via SQL copy, zero second Cloudinary upload
    expect(uploadAttachment).not.toHaveBeenCalled();
  });

  it('returns zero financial fields from listPOOptionsForGRN and strips rates for site users', async () => {
    vi.mocked(queryAll).mockResolvedValue([
      { po_no: 'PO-2026-001', vendor_name: 'ABC Marble', project: 'Villa A', status: 'Approved', po_value: 500000, paid: 100000 }
    ] as any);
    const options = await listPOOptionsForGRN(siteSession);
    expect(options[0]).toEqual({
      po_no: 'PO-2026-001',
      vendor_name: 'ABC Marble',
      project: 'Villa A',
      status: 'Approved'
    });
    expect(options[0]).not.toHaveProperty('po_value');
    expect(options[0]).not.toHaveProperty('paid');

    vi.mocked(queryAll).mockResolvedValue([]);
    const poData = await getPOItemsForGRN('PO-2026-001', siteSession);
    expect(poData.items[0]).not.toHaveProperty('rate');
    expect(poData.items[0]).not.toHaveProperty('tax_pct');
  });

  it('detects GRN-only users accurately via role or pts_tabs', () => {
    expect(isGrnOnlyUser({ email: 's@lwa.in', roles: ['site_grn'] })).toBe(true);
    expect(isGrnOnlyUser({
      email: 's2@lwa.in',
      roles: ['site'],
      permissions: {
        pts_tabs: { dashboard: false, projects: false, vendors: false, purchase_orders: false, grn: true, payments: false, reports: false, settings: false }
      }
    })).toBe(true);
    expect(isGrnOnlyUser({ email: 'fin@lwa.in', roles: ['finance'] })).toBe(false);
    expect(isGrnOnlyUser({ email: 'adm@lwa.in', roles: ['admin'] })).toBe(false);
  });
});

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Generates a clean printable A4 GRN (Goods Receipt Note) PDF slip client-side.
 */
export function generateGrnPdf({ grn, items = [], companyDetails = {} }) {
  if (!grn) throw new Error('GRN details are required to generate PDF.');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const companyName = companyDetails?.name || 'LUXEWORX ATELIER INTERIOR PRIVATE LIMITED';
  const companyAddress = companyDetails?.address || '8th Floor, Magnum Towers-1\nGolf Course Ext Rd\nGurugram, Haryana 122001';
  const companyGstin = companyDetails?.gstin || '';

  // Header
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 24, 39);
  doc.text(companyName, 14, 16);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  let y = 21;
  String(companyAddress).split('\n').forEach(line => {
    doc.text(line.trim(), 14, y);
    y += 3.8;
  });
  if (companyGstin) {
    doc.text(`GSTIN: ${companyGstin}`, 14, y);
    y += 4;
  }

  // Right title block
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(145, 112, 48);
  doc.text('GOODS RECEIPT NOTE', 196, 16, { align: 'right' });

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(55, 65, 81);
  doc.text(`GRN No: ${grn.grn_no || '—'}`, 196, 22, { align: 'right' });
  doc.text(`Received Date: ${grn.received_date || '—'}`, 196, 26.5, { align: 'right' });
  doc.text(`Status: ${String(grn.status || 'pending').replace(/_/g, ' ').toUpperCase()}`, 196, 31, { align: 'right' });

  // Divider
  const divY = Math.max(y + 3, 36);
  doc.setDrawColor(226, 232, 240);
  doc.line(14, divY, 196, divY);

  // Meta grid
  const metaY = divY + 6;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, metaY, 182, 24, 2, 2, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, metaY, 182, 24, 2, 2, 'S');

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('PURCHASE ORDER', 18, metaY + 6);
  doc.text('VENDOR / SUPPLIER', 78, metaY + 6);
  doc.text('PROJECT / SITE', 140, metaY + 6);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 24, 39);
  doc.text(String(grn.po_no || '—'), 18, metaY + 11.5);
  doc.text(String(grn.vendor_name || '—').slice(0, 30), 78, metaY + 11.5);
  doc.text(String(grn.project || 'General').slice(0, 28), 140, metaY + 11.5);

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Challan #: ${grn.challan_no || '—'}`, 18, metaY + 18);
  doc.text(`Invoice #: ${grn.invoice_number || '—'}`, 78, metaY + 18);
  doc.text(`Submitted By: ${grn.submitted_by || '—'}`, 140, metaY + 18);

  // Line-item table
  const tableRows = (items || []).map((it, idx) => [
    String(idx + 1),
    String(it.description || ''),
    String(it.unit || 'Nos'),
    String(it.ordered_qty ?? 0),
    String(it.received_qty ?? 0),
    String(it.condition || 'good').toUpperCase()
  ]);

  autoTable(doc, {
    startY: metaY + 30,
    head: [['#', 'Item Description', 'Unit', 'Ordered Qty', 'Received Qty', 'Condition']],
    body: tableRows.length > 0 ? tableRows : [['—', 'No line items recorded', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: [24, 24, 27], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 3, textColor: [30, 41, 59] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center', cellWidth: 18 },
      3: { halign: 'right', cellWidth: 24 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'center', cellWidth: 22 }
    }
  });

  let afterY = (doc.lastAutoTable?.finalY || metaY + 50) + 8;

  if (grn.remarks) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('Site Remarks:', 14, afterY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 24, 39);
    const wrapped = doc.splitTextToSize(String(grn.remarks), 182);
    doc.text(wrapped, 14, afterY + 4.5);
    afterY += 6 + wrapped.length * 3.8;
  }

  if (grn.review_remarks) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('Finance Review Remarks:', 14, afterY + 2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 24, 39);
    const wrapped = doc.splitTextToSize(String(grn.review_remarks), 182);
    doc.text(wrapped, 14, afterY + 6.5);
    afterY += 8 + wrapped.length * 3.8;
  }

  // Signature block
  const sigY = Math.max(afterY + 22, 245);
  doc.setDrawColor(148, 163, 184);
  doc.line(14, sigY, 78, sigY);
  doc.line(132, sigY, 196, sigY);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 24, 39);
  doc.text('Received & Verified By (Site)', 14, sigY + 4.5);
  doc.text('Reviewed By (Finance)', 132, sigY + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(String(grn.submitted_by || ''), 14, sigY + 8.5);
  doc.text(String(grn.reviewed_by || ''), 132, sigY + 8.5);

  doc.setFontSize(7);
  doc.text('System-generated Goods Receipt Note · Luxeworx Atelier PTS', 105, 287, { align: 'center' });

  doc.save(`${String(grn.grn_no || 'GRN').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

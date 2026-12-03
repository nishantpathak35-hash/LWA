import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

function amountToWords(num) {
  const n = Math.round(Number(num) || 0);
  if (n === 0) return 'Zero Rupees Only';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
                'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoD = (x) => x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
  const threeD = (x) => {
    const h = Math.floor(x / 100);
    const r = x % 100;
    return (h ? ones[h] + ' Hundred' + (r ? ' ' : '') : '') + (r ? twoD(r) : '');
  };

  let out = '';
  let rem = n;
  const crore = Math.floor(rem / 10000000); rem %= 10000000;
  const lakh = Math.floor(rem / 100000); rem %= 100000;
  const thou = Math.floor(rem / 1000); rem %= 1000;
  const hund = rem;

  if (crore) out += threeD(crore) + ' Crore ';
  if (lakh) out += twoD(lakh) + ' Lakh ';
  if (thou) out += threeD(thou) + ' Thousand ';
  if (hund) out += threeD(hund);
  return out.trim() + ' Rupees Only';
}

function formatINR(val) {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function generatePayslipPdf(payslip, companyDetails = {}) {
  if (!payslip) return;
  const companyName = companyDetails.name || 'LUXEWORX ATELIER INTERIOR PRIVATE LIMITED';
  const companyAddress = companyDetails.address || '8th Floor, Magnum Towers-1, Golf Course Ext Rd, Gurugram, Haryana 122001';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const monthName = new Date(payslip.year, (payslip.month || 1) - 1, 1).toLocaleString('en-US', { month: 'long' });
  const dark = [17, 24, 39];
  const muted = [100, 116, 139];
  const accent = [180, 83, 9];

  // Header
  doc.setFillColor(248, 250, 252);
  doc.rect(14, 12, 182, 26, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, 12, 182, 26, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...dark);
  doc.text(companyName, 18, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  const splitAddr = doc.splitTextToSize(companyAddress.replace(/\n/g, ', '), 120);
  doc.text(splitAddr, 18, 25);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...accent);
  doc.text('PAYSLIP', 192, 20, { align: 'right' });
  doc.setFontSize(9);
  doc.setTextColor(...dark);
  doc.text(`${monthName} ${payslip.year}`, 192, 26, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text(`Status: ${String(payslip.status || 'draft').toUpperCase()}`, 192, 32, { align: 'right' });

  // Employee & Attendance Info Table
  const maskedAcct = payslip.bank_account_no
    ? `XXXX${String(payslip.bank_account_no).slice(-4)}`
    : '—';

  autoTable(doc, {
    startY: 43,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.5, textColor: dark, lineColor: [226, 232, 240] },
    headStyles: { fillColor: [241, 245, 249], textColor: dark, fontStyle: 'bold' },
    body: [
      ['Employee Name', payslip.employee_name || '—', 'Employee ID', payslip.employee_id || '—'],
      ['Designation', payslip.designation || '—', 'Department', payslip.department || '—'],
      ['Joining Date', payslip.joining_date || '—', 'Pay Period', `${payslip.pay_period_start || ''} to ${payslip.pay_period_end || ''}`],
      ['Bank Name / Acct', `${payslip.bank_name || '—'} (${maskedAcct})`, 'PAN / UAN', `${payslip.pan_no || '—'} / ${payslip.uan_no || '—'}`],
      ['Payable Days', `${payslip.payable_days || 0} / ${payslip.calendar_days || 30} days`, 'LOP / Holidays', `${payslip.lop_days || 0} LOP · ${payslip.paid_holiday_days || 0} Holidays`]
    ],
    columnStyles: {
      0: { fontStyle: 'bold', textColor: muted, cellWidth: 34 },
      1: { cellWidth: 57 },
      2: { fontStyle: 'bold', textColor: muted, cellWidth: 34 },
      3: { cellWidth: 57 }
    }
  });

  // Earnings & Deductions Side-by-Side
  const earnings = [
    ['Basic Salary', formatINR(payslip.basic_earned)],
    ['House Rent Allowance (HRA)', formatINR(payslip.hra_earned)],
    ['Conveyance Allowance', formatINR(payslip.conveyance_earned)],
    ['Special Allowance', formatINR(payslip.special_allowance_earned)],
    ['Medical Allowance', formatINR(payslip.medical_earned)],
    ['Other Allowances', formatINR(payslip.other_allowances_earned)],
    ['Bonus / Overtime', formatINR(payslip.bonus_or_overtime)],
    ['Expense Reimbursements', formatINR(payslip.reimbursements)]
  ];

  const deductions = [
    ['Provident Fund (PF)', formatINR(payslip.pf_deduction)],
    ['ESIC', formatINR(payslip.esic_deduction)],
    ['Professional Tax (PT)', formatINR(payslip.pt_deduction)],
    ['TDS / Income Tax', formatINR(payslip.tds_deduction)],
    ['Loan / Advance EMI', formatINR(payslip.loan_emi_deduction)],
    ['Other Deductions', formatINR(payslip.other_deductions)],
    ['', ''],
    ['', '']
  ];

  const combinedRows = earnings.map((e, i) => [e[0], e[1], deductions[i][0], deductions[i][1]]);
  combinedRows.push([
    { content: 'Gross Earnings', styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } },
    { content: formatINR(payslip.gross_earnings), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 253, 244] } },
    { content: 'Total Deductions', styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
    { content: formatINR(payslip.total_deductions), styles: { fontStyle: 'bold', halign: 'right', fillColor: [254, 242, 242] } }
  ]);

  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 6,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.8, textColor: dark, lineColor: [203, 213, 225] },
    head: [['EARNINGS', 'AMOUNT', 'DEDUCTIONS', 'AMOUNT']],
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    body: combinedRows,
    columnStyles: {
      0: { cellWidth: 56 },
      1: { halign: 'right', cellWidth: 35 },
      2: { cellWidth: 56 },
      3: { halign: 'right', cellWidth: 35 }
    }
  });

  // Net Salary Box
  const netY = doc.lastAutoTable.finalY + 8;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(217, 119, 6);
  doc.roundedRect(14, netY, 182, 22, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...accent);
  doc.text('NET PAYABLE SALARY', 18, netY + 8);
  doc.setFontSize(14);
  doc.setTextColor(...dark);
  doc.text(formatINR(payslip.net_salary), 192, netY + 9, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text(`In Words: ${amountToWords(payslip.net_salary)}`, 18, netY + 16);

  if (payslip.remarks) {
    doc.setFontSize(8);
    doc.text(`Remarks: ${payslip.remarks}`, 14, netY + 30);
  }

  // Footer Disclaimer
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text('This is a system-generated payslip from Luxeworx Atelier PTS HRMS and does not require a physical signature.', 105, 282, { align: 'center' });

  const safeEmp = String(payslip.employee_id || 'EMP').replace(/[^A-Za-z0-9_-]/g, '_');
  doc.save(`Payslip_${safeEmp}_${monthName}_${payslip.year}.pdf`);
}

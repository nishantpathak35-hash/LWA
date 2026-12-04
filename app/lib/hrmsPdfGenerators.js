import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

function formatINR(num) {
  const n = Math.round(Number(num || 0) * 100) / 100;
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function drawCompanyHeader(doc, companyDetails, rightTitle, rightSub) {
  const companyName = companyDetails?.companyName || 'LUXEWORX ATELIER INTERIORS PVT. LTD.';
  const companyAddress = companyDetails?.companyAddress || 'Corporate Office & Site Operations';
  doc.setDrawColor(184, 135, 63);
  doc.setLineWidth(0.5);
  doc.line(14, 34, 196, 34);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(companyName, 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(doc.splitTextToSize(companyAddress.replace(/\n/g, ', '), 120), 14, 24);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(184, 135, 63);
  doc.text(rightTitle, 196, 18, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  if (rightSub) doc.text(rightSub, 196, 25, { align: 'right' });
}

export function generateHrLetterPdf({ letterType, referenceNo, effectiveDate, employee, salaryStructure, companyDetails }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const titles = {
    appointment: 'LETTER OF APPOINTMENT',
    confirmation: 'PROBATION CONFIRMATION LETTER',
    increment: 'COMPENSATION REVISION LETTER',
    relieving: 'EXPERIENCE & RELIEVING LETTER'
  };
  const headerTitle = titles[letterType] || 'OFFICIAL HR LETTER';
  drawCompanyHeader(doc, companyDetails, headerTitle, `Ref: ${referenceNo || 'LWA/HR'}`);

  const todayStr = effectiveDate || new Date().toISOString().split('T')[0];
  let y = 44;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Date: ${todayStr}`, 14, y);
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.text(`To, ${employee?.name || 'Team Member'}`, 14, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.text(`Employee ID: ${employee?.employee_id || '—'}  |  ${employee?.designation || 'Staff'} (${employee?.department || 'Operations'})`, 14, y);
  y += 10;

  let bodyParagraphs = [];
  if (letterType === 'appointment') {
    bodyParagraphs = [
      `Dear ${employee?.name || 'Employee'},`,
      `We are pleased to appoint you to the position of ${employee?.designation || 'Staff'} in the ${employee?.department || 'Operations'} department with effect from ${employee?.joining_date || todayStr}.`,
      `Your initial probation period shall be ${employee?.probation_months || 3} months from the date of joining, subject to standard company policies, code of conduct, and project deployment requirements.`,
      `Your monthly compensation structure is detailed below:`
    ];
  } else if (letterType === 'confirmation') {
    bodyParagraphs = [
      `Dear ${employee?.name || 'Employee'},`,
      `Pursuant to the successful completion of your probation review, management is pleased to confirm your employment as a regular full-time employee in the role of ${employee?.designation || 'Staff'} (${employee?.department || 'Operations'}) effective ${employee?.confirmation_date || todayStr}.`,
      `All other terms, notice period (${employee?.notice_period_days || 30} days), and company HR policies remain unchanged. We appreciate your dedication and wish you continued growth with us.`
    ];
  } else if (letterType === 'increment') {
    bodyParagraphs = [
      `Dear ${employee?.name || 'Employee'},`,
      `In recognition of your performance and valuable contribution to ${companyDetails?.companyName || 'our organization'}, management is pleased to revise your compensation effective ${todayStr}.`,
      `Your updated monthly salary breakup is summarized below (strictly confidential):`
    ];
  } else {
    bodyParagraphs = [
      `To Whomsoever It May Concern,`,
      `This is to certify that ${employee?.name || 'Employee'} (Employee ID: ${employee?.employee_id || '—'}) was employed with ${companyDetails?.companyName || 'Luxeworx Atelier Interiors Pvt. Ltd.'} from ${employee?.joining_date || '—'} to ${employee?.exit_date || todayStr}.`,
      `At the time of relieving, they held the designation of ${employee?.designation || 'Staff'} in the ${employee?.department || 'Operations'} department.`,
      `They have been formally relieved of all duties and handed over assigned company assets/responsibilities. We wish them success in all future endeavours.`
    ];
  }

  for (const para of bodyParagraphs) {
    const lines = doc.splitTextToSize(para, 180);
    doc.text(lines, 14, y);
    y += lines.length * 5 + 4;
  }

  if ((letterType === 'appointment' || letterType === 'increment') && salaryStructure) {
    autoTable(doc, {
      startY: y + 2,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
      head: [['Salary Component', 'Monthly Amount', 'Annualized']],
      body: [
        ['Basic Salary', formatINR(salaryStructure.basic_salary), formatINR(Number(salaryStructure.basic_salary || 0) * 12)],
        ['House Rent Allowance (HRA)', formatINR(salaryStructure.hra), formatINR(Number(salaryStructure.hra || 0) * 12)],
        ['Conveyance & Special Allowance', formatINR(Number(salaryStructure.conveyance || 0) + Number(salaryStructure.special_allowance || 0)), formatINR((Number(salaryStructure.conveyance || 0) + Number(salaryStructure.special_allowance || 0)) * 12)],
        ['Medical & Other Allowances', formatINR(Number(salaryStructure.medical_allowance || 0) + Number(salaryStructure.other_allowances || 0)), formatINR((Number(salaryStructure.medical_allowance || 0) + Number(salaryStructure.other_allowances || 0)) * 12)],
        [{ content: 'Total Gross Salary', styles: { fontStyle: 'bold' } }, { content: formatINR(salaryStructure.gross_salary), styles: { fontStyle: 'bold' } }, { content: formatINR(Number(salaryStructure.gross_salary || 0) * 12), styles: { fontStyle: 'bold' } }],
        ['Statutory & Tax Deductions (PF/ESIC/PT/TDS)', formatINR(salaryStructure.total_deductions), formatINR(Number(salaryStructure.total_deductions || 0) * 12)],
        [{ content: 'Net Monthly Take-Home', styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } }, { content: formatINR(salaryStructure.net_salary), styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } }, { content: formatINR(Number(salaryStructure.net_salary || 0) * 12), styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } }]
      ]
    });
    y = (doc.lastAutoTable?.finalY || y) + 12;
  } else {
    y += 12;
  }

  doc.setFont('helvetica', 'bold');
  doc.text('For Human Resources & Management', 14, Math.min(265, y + 10));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Authorized Signatory · Computer-verified HRMS Record', 14, Math.min(272, y + 16));

  doc.save(`${letterType}_${employee?.employee_id || 'EMP'}_${todayStr}.pdf`);
}

export function generateForm16SummaryPdf({ employee, fiscalYear, declaration, projection, payslips = [], companyDetails }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawCompanyHeader(doc, companyDetails, 'FORM 16 / TAX COMPUTATION', `FY ${fiscalYear}`);

  autoTable(doc, {
    startY: 40,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: [
      ['Employee Name', employee?.name || '—', 'Employee ID', employee?.employee_id || '—'],
      ['PAN Number', employee?.pan_no || '—', 'Tax Regime', String(declaration?.regime || 'new').toUpperCase()],
      ['Department', employee?.department || '—', 'Declaration Status', String(declaration?.status || 'draft').toUpperCase()]
    ]
  });

  const startY = (doc.lastAutoTable?.finalY || 70) + 6;
  const actualGross = payslips.reduce((s, p) => s + Number(p.gross_earnings || 0), 0);
  const actualTds = payslips.reduce((s, p) => s + Number(p.tds_deduction || 0), 0);

  autoTable(doc, {
    startY,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    head: [['Income Tax Computation Particulars', 'Amount (INR)']],
    body: [
      ['Projected Annual Gross Income', formatINR(projection?.totalIncome || 0)],
      ['YTD Actual Gross Earned (Published Payslips)', formatINR(actualGross)],
      ['Less: Standard Deduction', formatINR(projection?.standardDeduction || 0)],
      ['Less: HRA Exemption (Old Regime)', formatINR(projection?.hraExempt || 0)],
      ['Less: Chapter VI-A Deductions (80C / 80D / NPS / Home Loan)', formatINR(Math.max(0, (projection?.chapter6aDeductions || 0) - (projection?.hraExempt || 0)))],
      [{ content: 'Net Taxable Income', styles: { fontStyle: 'bold' } }, { content: formatINR(projection?.taxableIncome || 0), styles: { fontStyle: 'bold' } }],
      ['Income Tax on Slabs (after Sec 87A Rebate)', formatINR(projection?.slabTax || 0)],
      ['Health & Education Cess (4%)', formatINR(projection?.cess || 0)],
      [{ content: 'Total Annual Tax Liability', styles: { fontStyle: 'bold', fillColor: [254, 243, 199] } }, { content: formatINR(projection?.annualTax || 0), styles: { fontStyle: 'bold', fillColor: [254, 243, 199] } }],
      ['Less: TDS Deducted YTD in Payslips', formatINR(actualTds)],
      ['Monthly Estimated TDS Deduction', formatINR(projection?.monthlyTds || 0)]
    ]
  });

  doc.save(`Form16_Tax_Summary_${employee?.employee_id || 'EMP'}_FY${fiscalYear}.pdf`);
}

export function generateFnfPdf({ settlement, employee, companyDetails }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawCompanyHeader(doc, companyDetails, 'FULL & FINAL SETTLEMENT', `Status: ${String(settlement?.status || 'draft').toUpperCase()}`);

  autoTable(doc, {
    startY: 40,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    body: [
      ['Employee Name', employee?.name || settlement?.employee_name || '—', 'Employee ID', settlement?.employee_id || '—'],
      ['Department / Role', `${employee?.department || '—'} · ${employee?.designation || '—'}`, 'Joining Date', employee?.joining_date || '—'],
      ['Resignation Date', settlement?.resignation_date || '—', 'Last Working Date', settlement?.last_working_date || '—'],
      ['Bank Account', `${employee?.bank_name || settlement?.bank_name || '—'} (${employee?.bank_account_no || settlement?.bank_account_no || '—'})`, 'IFSC', employee?.bank_ifsc || settlement?.bank_ifsc || '—']
    ]
  });

  autoTable(doc, {
    startY: (doc.lastAutoTable?.finalY || 75) + 6,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255] },
    head: [['Payables / Earnings', 'Amount', 'Recoveries / Deductions', 'Amount']],
    body: [
      [`Unpaid Salary (${settlement?.unpaid_days || 0} days)`, formatINR(settlement?.unpaid_salary_amount), `Notice Recovery (${settlement?.notice_shortfall_days || 0} days)`, formatINR(settlement?.notice_recovery_amount)],
      [`EL Encashment (${settlement?.leave_encashment_days || 0} days)`, formatINR(settlement?.leave_encashment_amount), 'Loan / Advance Recovery', formatINR(settlement?.loan_recovery_amount)],
      [`Gratuity (${settlement?.gratuity_years || 0} yrs)`, formatINR(settlement?.gratuity_amount), 'TDS on Settlement', formatINR(settlement?.tds_on_fnf)],
      ['Expense Reimbursements', formatINR(settlement?.approved_expense_reimbursement), 'Other Deductions', formatINR(settlement?.other_deductions)],
      ['Bonus / Other Payable', formatINR(settlement?.bonus_or_other_earnings), '', ''],
      [
        { content: 'Gross Payable', styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } },
        { content: formatINR(settlement?.gross_payable), styles: { fontStyle: 'bold', fillColor: [240, 253, 244] } },
        { content: 'Total Recoveries', styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
        { content: formatINR(settlement?.total_recoveries), styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } }
      ]
    ]
  });

  const netY = (doc.lastAutoTable?.finalY || 140) + 8;
  doc.setFillColor(236, 253, 245);
  doc.rect(14, netY, 182, 14, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(6, 95, 70);
  doc.text(`NET SETTLEMENT PAYABLE: ${formatINR(settlement?.net_settlement_amount)}`, 20, netY + 9);

  const filename = `FnF_Settlement_${settlement?.employee_id || 'EMP'}.pdf`;
  if (typeof window !== 'undefined') {
    const blobUrl = doc.output('bloburl');
    const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if (!win) {
      doc.save(filename);
    } else {
      doc.save(filename);
    }
  } else {
    doc.save(filename);
  }
}

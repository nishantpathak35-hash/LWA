import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as db from '../../app/lib/db.js';
import * as emailMod from '../../app/lib/email.js';
import * as notifMod from '../../app/lib/api/notifications.js';
import * as attachMod from '../../app/lib/api/attachments.js';
import {
  initHrmsTables,
  getHrmsDashboardKPIs,
  saveHrmsEmployee,
  deleteHrmsEmployee,
  getHrmsHolidays,
  saveLeaveType,
  applyLeave,
  reviewLeaveRequest,
  cancelLeaveRequest,
  getPendingApprovalsSummary,
  uploadEmployeeDocument,
  getOnboardingChecklist,
  updateOnboardingTask,
  applyCompOffCredit,
  reviewCompOffRequest,
  executeHrmsReminders,
  saveSalaryStructure,
  savePayrollAdjustment,
  saveHrmsDepartment,
  listHrmsDepartments,
  generateMonthlyPayslips,
  listPayslips,
  updatePayslip,
  getEmployeeSelfDashboard
} from '../../app/lib/api/hrms.js';
import { reviewAttendanceRegularisation } from '../../app/lib/api/attendance.js';

vi.mock('../../app/lib/email.js', async () => {
  const actual = await vi.importActual('../../app/lib/email.js');
  return {
    ...actual,
    sendPunchReminderEmail: vi.fn(async () => ({ success: true })),
    sendBirthdayReminderEmail: vi.fn(async () => ({ success: true })),
    sendInviteEmail: vi.fn(async () => ({ success: true }))
  };
});

vi.mock('../../app/lib/api/notifications.js', () => ({
  createNotification: vi.fn(async () => ({ success: true }))
}));

vi.mock('../../app/lib/api/attachments.js', async () => {
  const actual = await vi.importActual('../../app/lib/api/attachments.js');
  return {
    ...actual,
    uploadAttachment: vi.fn(async () => ({ id: 99, url: '/api/attachments/99' }))
  };
});

describe('HRMS Audit Fixes & Feature Enhancements Unit Tests', () => {
  const adminSession = { user: { name: 'HR Admin', email: 'hr@luxeworx.com', roles: ['hr_admin'] } };
  const managerSession = { user: { name: 'Project Manager', email: 'manager@luxeworx.com', roles: ['proc'] } };
  const staffSession = { user: { name: 'Ravi Kumar', email: 'ravi@luxeworx.com', roles: ['employee'] } };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.queryGet).mockReset();
    vi.mocked(db.queryAll).mockReset();
    vi.mocked(db.queryRun).mockReset();
    vi.mocked(db.queryRun).mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  describe('1. Dashboard KPIs & Workforce Classification', () => {
    it('dynamically calculates workforce counts, leaveStats, birthdays, and avoids SQL errors', async () => {
      // Trigger first initHrmsTables() cleanly
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ count: 1 }) // shiftCount
        .mockResolvedValueOnce({ count: 1 }) // leaveTypesCount
        .mockResolvedValueOnce({ count: 1 }); // holidaysCount

      const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];

      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([
          { employee_id: 'E1', name: 'Active Eng', department: 'Site Ops', designation: 'Engineer', status: 'active', exit_status: 'active', confirmation_date: '2025-01-01', date_of_birth: `1995-${todayIst.slice(5, 10)}`, onboarding_status: 'completed' },
          { employee_id: 'E2', name: 'Probation Eng', department: 'Site Ops', designation: 'Trainee', status: 'active', exit_status: 'active', confirmation_date: null, date_of_birth: null, onboarding_status: 'in_progress' },
          { employee_id: 'E3', name: 'Notice Staff', department: 'Procurement', designation: 'Buyer', status: 'on_notice', exit_status: 'on_notice', confirmation_date: '2024-01-01', date_of_birth: null, onboarding_status: 'completed' },
          { employee_id: 'E4', name: 'Exited Staff', department: 'Finance', designation: 'Accountant', status: 'inactive', exit_status: 'relieved', confirmation_date: '2023-01-01', date_of_birth: null, onboarding_status: 'completed' },
          { employee_id: 'E5', name: 'Terminated Staff', department: 'Site Ops', designation: 'Foreman', status: 'terminated', exit_status: 'terminated', confirmation_date: null, date_of_birth: null, onboarding_status: 'pending' }
        ]) // allEmployees
        .mockResolvedValueOnce([
          { employee_id: 'E1', status: 'present', punch_in_time: `${todayIst}T09:30:00Z`, punch_out_time: `${todayIst}T18:30:00Z`, is_flagged: 0 },
          { employee_id: 'E2', status: 'half_day', punch_in_time: `${todayIst}T09:30:00Z`, punch_out_time: null, is_flagged: 1 }
        ]) // todayAtt
        .mockResolvedValueOnce([
          { status: 'pending', count: 2, total_days: 3 },
          { status: 'approved', count: 4, total_days: 7 },
          { status: 'rejected', count: 1, total_days: 1 }
        ]) // leaveSummaryRows
        .mockResolvedValueOnce([
          { project: 'VMAN Unit 206', allocated_count: 3 }
        ]) // siteAllocation
        .mockResolvedValueOnce([
          { project: 'VMAN Unit 206', present_count: 2 }
        ]) // siteAttendance
        .mockResolvedValueOnce([
          { department: 'Site Ops', total_count: 2 },
          { department: 'Procurement', total_count: 1 }
        ]) // deptBreakdown
        .mockResolvedValueOnce([
          { id: 1, title: 'Foundation Day', date: todayIst }
        ]) // upcomingHolidays
        .mockResolvedValueOnce([]); // recentAnnouncements

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ count: 0 }) // onLeaveRow
        .mockResolvedValueOnce(null) // holidayToday
        .mockResolvedValueOnce({ count: 2 }) // pendingLeaves
        .mockResolvedValueOnce({ count: 1 }) // pendingRegs
        .mockResolvedValueOnce({ count: 0 }) // pendingShifts
        .mockResolvedValueOnce({ count: 1 }); // pendingCompOffs

      const res = await getHrmsDashboardKPIs({}, adminSession);

      expect(res.workforce.total).toBe(5);
      expect(res.workforce.active).toBe(3); // E1, E2, E3
      expect(res.workforce.strictlyActive).toBe(2); // E1, E2
      expect(res.workforce.onNotice).toBe(1); // E3
      expect(res.workforce.inactive).toBe(1); // E4
      expect(res.workforce.terminated).toBe(1); // E5
      expect(res.workforce.probation).toBe(1); // E2 only among active
      expect(res.workforce.onboardingPending).toBe(1); // E2
      expect(res.workforce.presentToday).toBe(1);
      expect(res.workforce.halfDayToday).toBe(1);
      expect(res.leaveStats.pending).toBe(2);
      expect(res.leaveStats.approvedDays).toBe(7);
      expect(res.upcomingBirthdays).toHaveLength(1);
      expect(res.upcomingBirthdays[0].is_today).toBe(true);
      expect(res.siteBreakdown).toEqual([{ project: 'VMAN Unit 206', allocated: 3, present: 2 }]);
      expect(res.pendingApprovals.total).toBe(4);
    });
  });

  describe('2. Employee Duplicate Email Prevention', () => {
    it('prevents creating duplicate employee record sharing another employee email', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({
        id: 10,
        employee_id: 'EMP-E4AA22',
        email: 'ritesh@luxeworx.com'
      });

      await expect(
        saveHrmsEmployee({
          employee_id: 'EMP-9999',
          name: 'Ritesh Duplicate',
          email: 'Ritesh@luxeworx.com'
        }, adminSession)
      ).rejects.toThrow(/Duplicate employee prevented/);
    });
  });

  describe('3. Holiday Calendar & Leave Workflow Fixes', () => {
    it('fetches holidays cleanly without ReferenceError', async () => {
      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { id: 1, title: 'Diwali', date: '2026-11-08', year: 2026, type: 'gazetted' }
      ]);
      const rows = await getHrmsHolidays({ year: 2026, category: 'gazetted' }, staffSession);
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe('Diwali');
    });

    it('excludes company holidays and weekly offs from leave day calculation', async () => {
      // 2026-12-24 (Thu) to 2026-12-27 (Sun): Dec 25 is Christmas (holiday), Dec 27 is Sunday (weekly off) => 2 working days (Dec 24 & Dec 26)
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }) // requireOwnLeaveRecord
        .mockResolvedValueOnce(null) // overlap check
        .mockResolvedValueOnce({ weekly_off: 'Sunday', name: 'Ravi Kumar', reporting_manager: 'manager@luxeworx.com', primary_project: 'VMAN Unit 206' }) // empMeta
        .mockResolvedValueOnce({ is_paid: 1 }) // leave type
        .mockResolvedValueOnce({ default_quota_annual: 12 }) // ltInfo
        .mockResolvedValueOnce({ balance: 10 }); // available bal

      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { date: '2026-12-25', location: 'All' }
      ]); // holidays in range

      const res = await applyLeave({
        employee_id: 'EMP-001',
        leave_type_code: 'CL',
        start_date: '2026-12-24',
        end_date: '2026-12-27',
        reason: 'Year end break'
      }, staffSession);

      expect(res.success).toBe(true);
      expect(res.total_days).toBe(2);
      expect(res.excludedDaysCount).toBe(2);
      expect(notifMod.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({ recipientEmail: 'manager@luxeworx.com' })
      );
    });

    it('rejects leave application if all selected days fall on holidays or weekly offs', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }) // requireOwnLeaveRecord
        .mockResolvedValueOnce(null) // overlap check
        .mockResolvedValueOnce({ weekly_off: 'Sunday', name: 'Ravi', reporting_manager: null, primary_project: 'All' }); // empMeta
      vi.mocked(db.queryAll).mockResolvedValueOnce([{ date: '2026-12-25', location: 'All' }]);

      await expect(
        applyLeave({
          employee_id: 'EMP-001',
          leave_type_code: 'CL',
          start_date: '2026-12-25',
          end_date: '2026-12-25',
          reason: 'Holiday'
        }, staffSession)
      ).rejects.toThrow(/company holidays or weekly offs/);
    });

    it('allows reporting manager (non-HR) to view team pending approvals and approve leave', async () => {
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ id: 7, employee_id: 'EMP-001', employee_name: 'Ravi Kumar', status: 'pending' }]) // leaves
        .mockResolvedValueOnce([]) // regularisations
        .mockResolvedValueOnce([]); // compOffs

      const pending = await getPendingApprovalsSummary({}, managerSession);
      expect(pending.totalPending).toBe(1);
      expect(pending.leaves[0].id).toBe(7);

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          id: 7,
          employee_id: 'EMP-001',
          leave_type_code: 'CL',
          start_date: '2026-12-10',
          end_date: '2026-12-10',
          total_days: 1,
          status: 'pending',
          is_half_day: 0
        }) // leave req
        .mockResolvedValueOnce({ reporting_manager: 'Manager@luxeworx.com' }) // requireApproverAccess emp check (case-insensitive)
        .mockResolvedValueOnce(null) // no locked period
        .mockResolvedValueOnce(null) // no deficit
        .mockResolvedValueOnce({ name: 'Ravi Kumar', weekly_off: 'Sunday', email: 'ravi@luxeworx.com' }) // emp
        .mockResolvedValueOnce({ project: 'Tower A' }) // primaryProj
        .mockResolvedValueOnce(null); // existing attendance row
      vi.mocked(db.queryAll).mockResolvedValueOnce([]); // holidays

      const reviewRes = await reviewLeaveRequest({
        request_id: 7,
        action: 'approve',
        remarks: 'Approved by Reporting Manager'
      }, managerSession);

      expect(reviewRes.success).toBe(true);
      expect(reviewRes.status).toBe('approved');
    });
  });

  describe('4. Employee Documents & Onboarding Checklist', () => {
    it('rejects unsupported file formats and accepts PDF/PNG/JPG uploads', async () => {
      await expect(
        uploadEmployeeDocument({
          employee_id: 'EMP-001',
          doc_type: 'aadhaar',
          title: 'Bad File',
          fileName: 'payload.exe',
          fileType: 'application/x-msdownload',
          fileData: 'data:application/octet-stream;base64,AAAA'
        }, adminSession)
      ).rejects.toThrow(/Only PDF, JPG, JPEG and PNG/);

      vi.mocked(db.queryAll).mockResolvedValueOnce([{ status: 'completed' }, { status: 'in_review' }]); // syncEmployeeOnboardingStatus tasks
      const ok = await uploadEmployeeDocument({
        employee_id: 'EMP-001',
        doc_type: 'aadhaar',
        title: 'Aadhaar Card',
        fileName: 'aadhaar.pdf',
        fileType: 'application/pdf',
        fileData: 'data:application/pdf;base64,JVBERi0='
      }, adminSession);

      expect(ok.success).toBe(true);
      expect(ok.file_url).toBe('/api/attachments/99');
      expect(attachMod.uploadAttachment).toHaveBeenCalled();
    });

    it('tracks onboarding checklist completion and syncs employee onboarding status', async () => {
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([
          { id: 1, task_key: 'aadhaar_upload', status: 'completed', is_mandatory: 1 },
          { id: 2, task_key: 'pan_upload', status: 'pending', is_mandatory: 1 }
        ]) // tasks
        .mockResolvedValueOnce([]); // documents

      const cl = await getOnboardingChecklist({ employee_id: 'EMP-001' }, adminSession);
      expect(cl.summary.total).toBe(2);
      expect(cl.summary.completed).toBe(1);
      expect(cl.summary.percent).toBe(50);

      vi.mocked(db.queryGet).mockResolvedValueOnce({ id: 2, employee_id: 'EMP-001', task_key: 'pan_upload' });
      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { is_mandatory: 1, status: 'completed' },
        { is_mandatory: 1, status: 'completed' }
      ]); // syncEmployeeOnboardingStatus now 100%

      const upd = await updateOnboardingTask({ task_id: 2, status: 'completed', remarks: 'Verified' }, adminSession);
      expect(upd.success).toBe(true);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining(`UPDATE site_employees SET onboarding_status = ?`),
        ['completed', 'EMP-001']
      );
    });
  });

  describe('5. Compensatory Off (Comp-Off) & Expiry Workflow', () => {
    it('prevents duplicate Comp-Off claims and updates COMP_OFF balance only after approval', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ employee_id: 'EMP-001' }) // requireOwnLeaveRecord
        .mockResolvedValueOnce({ id: 3 }); // duplicate worked_date found
      await expect(
        applyCompOffCredit({
          employee_id: 'EMP-001',
          worked_date: '2026-11-08',
          work_type: 'holiday',
          reason: 'Holiday site handover'
        }, staffSession)
      ).rejects.toThrow(/already exists/);

      // Rejecting should NOT credit balance
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ id: 12, employee_id: 'EMP-001', worked_date: '2026-11-08', credit_days: 1, status: 'pending' })
        .mockResolvedValueOnce({ value: '90' }) // validity_days
        .mockResolvedValueOnce({ email: 'ravi@luxeworx.com' });

      const rej = await reviewCompOffRequest({ request_id: 12, action: 'reject', remarks: 'Not approved' }, adminSession);
      expect(rej.status).toBe('rejected');
      expect(db.queryRun).not.toHaveBeenCalledWith(
        expect.stringContaining('UPDATE hrms_leave_balances'),
        expect.anything()
      );

      // Approving credits COMP_OFF balance and sets expires_at
      vi.clearAllMocks();
      vi.mocked(db.queryRun).mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({ id: 13, employee_id: 'EMP-001', worked_date: '2026-11-08', credit_days: 1, status: 'pending' })
        .mockResolvedValueOnce({ value: '60' })
        .mockResolvedValueOnce({ email: 'ravi@luxeworx.com' });

      const app = await reviewCompOffRequest({ request_id: 13, action: 'approve', remarks: 'Good work' }, adminSession);
      expect(app.status).toBe('approved');
      expect(app.expires_at).toBe('2027-01-07');
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE hrms_leave_balances'),
        [1, 1, 'EMP-001', 2026]
      );
    });
  });

  describe('6. Automated Punch & Birthday Email Reminders', () => {
    it('sends missed punch-in & birthday reminders without duplicating already-sent notifications', async () => {
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([
          { key: 'enable_punch_reminders', value: '1' },
          { key: 'enable_birthday_reminders', value: '1' },
          { key: 'birthday_notify_hr', value: '1' }
        ]) // settings
        .mockResolvedValueOnce([
          { employee_id: 'EMP-001', name: 'Ravi', email: 'ravi@luxeworx.com', shift_start: '09:30', shift_end: '18:30', weekly_off: 'Sunday', primary_project: 'Site A', date_of_birth: '1994-12-03' },
          { employee_id: 'EMP-002', name: 'Already Notified', email: 'dup@luxeworx.com', shift_start: '09:30', shift_end: '18:30', weekly_off: 'Sunday', primary_project: 'Site A', date_of_birth: null }
        ]) // active employees
        .mockResolvedValueOnce([]) // holidays on 2026-12-03 (Thursday)
        .mockResolvedValueOnce([]) // attendance records on 2026-12-03
        .mockResolvedValueOnce([]) // approved full leaves on 2026-12-03
        .mockResolvedValueOnce([{ email: 'hr@luxeworx.com', roles: '["hr_admin"]' }]); // HR users for birthday digest

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce(null) // EMP-001 missed_punch_in -> not sent
        .mockResolvedValueOnce(null) // EMP-001 yesterday missed_punch_out -> none
        .mockResolvedValueOnce({ id: 55 }) // EMP-002 missed_punch_in -> ALREADY sent (deduped)
        .mockResolvedValueOnce(null) // EMP-002 yesterday missed_punch_out -> none
        .mockResolvedValueOnce(null) // EMP-001 birthday_greeting -> not sent
        .mockResolvedValueOnce(null); // HR_DIGEST -> not sent

      const res = await executeHrmsReminders({ targetDate: '2026-12-03', triggerSource: 'test' });

      expect(res.sent.some(s => s.employee_id === 'EMP-001' && s.type === 'missed_punch_in')).toBe(true);
      expect(res.sent.some(s => s.employee_id === 'EMP-002')).toBe(false); // deduplicated!
      expect(res.sent.some(s => s.employee_id === 'EMP-001' && s.type === 'birthday_greeting')).toBe(true);
      expect(emailMod.sendPunchReminderEmail).toHaveBeenCalledTimes(1);
      expect(emailMod.sendBirthdayReminderEmail).toHaveBeenCalledTimes(2); // employee + HR digest
    });
  });

  describe('7. Salary Management & Payslip Engine', () => {
    it('saves salary structure with computed totals and generates prorated draft payslips', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({ employee_id: 'EMP-001', name: 'Ravi' });
      const salRes = await saveSalaryStructure({
        employee_id: 'EMP-001',
        effective_from: '2026-11-01',
        basic_salary: 30000,
        hra: 12000,
        conveyance: 3000,
        special_allowance: 5000,
        pf_employee: 1800,
        professional_tax: 200
      }, adminSession);

      expect(salRes.gross_salary).toBe(50000);
      expect(salRes.total_deductions).toBe(2000);
      expect(salRes.net_salary).toBe(48000);

      // Generate payslip for Nov 2026 (30 cal days) with 15 payable days (50% proration)
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ key: 'standard_hours_per_day', value: '8.5' }]) // payroll settings
        .mockResolvedValueOnce([]) // holidays
        .mockResolvedValueOnce([{ employee_id: 'EMP-001', name: 'Ravi', department: 'Ops', designation: 'Eng', joining_date: '2026-01-01', exit_date: null, weekly_off: 'Sunday' }]) // emps
        .mockResolvedValueOnce([
          // 10 present days + 5 Sundays in Nov 2026 = 15 payable days
          { employee_id: 'EMP-001', date: '2026-11-02', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-03', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-04', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-05', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-06', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-07', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-09', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-10', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-11', status: 'present', total_hours: 9 },
          { employee_id: 'EMP-001', date: '2026-11-12', status: 'present', total_hours: 9 }
        ]) // attendance
        .mockResolvedValueOnce([]) // approved leaves
        .mockResolvedValueOnce([{
          id: 5,
          employee_id: 'EMP-001',
          basic_salary: 30000,
          hra: 12000,
          conveyance: 3000,
          special_allowance: 5000,
          medical_allowance: 0,
          other_allowances: 0,
          pf_employee: 1800,
          esic_employee: 0,
          professional_tax: 200,
          tds_deduction: 0,
          other_deductions: 0
        }]); // current salary structures

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce(null) // payroll lock
        .mockResolvedValueOnce(null); // existing payslip

      const genRes = await generateMonthlyPayslips({ month: 11, year: 2026, allow_unlocked: true }, adminSession);
      expect(genRes.success).toBe(true);
      expect(genRes.generated).toHaveLength(1);
      // 10 present + 5 Sundays in Nov 2026 = 15 / 30 = 0.5 => Gross 25000, Ded = 900 + 200 = 1100 => Net 23900
      expect(genRes.generated[0].net_salary).toBe(23900);

      // Without allow_unlocked and with unlocked payroll, generateMonthlyPayslips must reject
      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([]) // settings
        .mockResolvedValueOnce([]) // holidays
        .mockResolvedValueOnce([]) // employees
        .mockResolvedValueOnce([]) // attendance
        .mockResolvedValueOnce([]); // approved leaves
      vi.mocked(db.queryGet).mockResolvedValueOnce(null); // unlocked payroll
      await expect(generateMonthlyPayslips({ month: 11, year: 2026 }, adminSession)).rejects.toThrow(/not locked yet/i);
    });

    it('restricts employee payslip visibility strictly to own published payslips and publishes batch', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({ employee_id: 'EMP-001' });
      vi.mocked(db.queryAll).mockResolvedValueOnce([{ id: 1, employee_id: 'EMP-001', status: 'published', net_salary: 23900 }]);

      const own = await listPayslips({}, staffSession);
      expect(own).toHaveLength(1);
      expect(db.queryAll).toHaveBeenCalledWith(
        expect.stringContaining(`p.employee_id = ? AND p.status = 'published'`),
        ['EMP-001']
      );

      vi.mocked(db.queryGet).mockResolvedValueOnce({ month: 11, year: 2026, net_salary: 23900, email: 'ravi@luxeworx.com' });
      const pub = await updatePayslip({ payslip_ids: [1], action: 'publish_all' }, adminSession);
      expect(pub.success).toBe(true);
      expect(pub.published).toBe(1);
    });
  });

  describe('8. Employee Self-Service Personal Dashboard', () => {
    it('loads personal attendance stats, holidays, birthdays, onboarding %, latest payslip, and comp-off balance', async () => {
      const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];

      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          employee_id: 'EMP-001',
          name: 'Ravi Kumar',
          department: 'Site Ops',
          designation: 'Site Engineer',
          shift_name: 'Morning Shift',
          shift_start: '09:00',
          shift_end: '18:00',
          onboarding_status: 'in_progress'
        }) // emp
        .mockResolvedValueOnce({ id: 7, month: 11, year: 2026, net_salary: 28500, status: 'published' }) // latestPayslip
        .mockResolvedValueOnce({ available: 1.5 }); // compOff available

      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ id: 1, title: 'Republic Day', date: '2027-01-26', type: 'national' }]) // upcomingHolidays
        .mockResolvedValueOnce([{ employee_id: 'EMP-009', name: 'Priya', department: 'Design', designation: 'Architect', date_of_birth: `1996-${todayIst.slice(5, 10)}` }]) // bdaySource
        .mockResolvedValueOnce([
          { date: todayIst, status: 'present', total_hours: 8.5, punch_in_time: `${todayIst}T09:00:00Z` },
          { date: '2026-12-01', status: 'half_day', total_hours: 4.5, punch_in_time: '2026-12-01T09:00:00Z' }
        ]) // monthAtt
        .mockResolvedValueOnce([
          { is_mandatory: 1, status: 'completed' },
          { is_mandatory: 1, status: 'pending' }
        ]) // obTasks
        .mockResolvedValueOnce([
          { leave_type_code: 'CL', leave_type_name: 'Casual Leave', balance: 8, total_allocated: 12 }
        ]) // leaveBalances
        .mockResolvedValueOnce([]); // expireCompOffCreditsForEmployee expiredRows

      const dash = await getEmployeeSelfDashboard({}, staffSession);
      expect(dash.employee.employee_id).toBe('EMP-001');
      expect(dash.monthStats.presentDays).toBe(1);
      expect(dash.monthStats.halfDays).toBe(1);
      expect(dash.monthStats.totalHours).toBe(13);
      expect(dash.upcomingBirthdays).toHaveLength(1);
      expect(dash.upcomingBirthdays[0].is_today).toBe(true);
      expect(dash.onboarding.percent).toBe(50);
      expect(dash.latestPayslip.net_salary).toBe(28500);
      expect(dash.compOffAvailable).toBe(1.5);
    });
  });

  describe('8. Atomic Leave & Regularisation Concurrency / Role Fixes', () => {
    it('prevents double-review race condition when atomic UPDATE updates 0 rows', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          id: 99,
          employee_id: 'EMP-001',
          leave_type_code: 'CL',
          start_date: '2026-12-15',
          end_date: '2026-12-15',
          total_days: 1,
          status: 'pending'
        }) // leave req read before race commits
        .mockResolvedValueOnce(null) // no locked payroll period
        .mockResolvedValueOnce(null); // balance check ok
      vi.mocked(db.queryRun).mockResolvedValueOnce({ changes: 0, rowsAffected: 0 }); // concurrent winner already updated status

      await expect(
        reviewLeaveRequest({ request_id: 99, action: 'approve', remarks: 'Double click' }, adminSession)
      ).rejects.toThrow(/already been reviewed/);
      expect(db.queryRun).toHaveBeenCalledTimes(1);
    });

    it('uses UTC year when cancelling leave and guards status atomically', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          id: 101,
          employee_id: 'EMP-001',
          leave_type_code: 'CL',
          start_date: '2027-01-01',
          end_date: '2027-01-01',
          total_days: 1,
          status: 'pending'
        })
        .mockResolvedValueOnce({ employee_id: 'EMP-001' });

      const cancelRes = await cancelLeaveRequest({ request_id: 101 }, staffSession);
      expect(cancelRes.success).toBe(true);
      expect(db.queryRun).toHaveBeenLastCalledWith(
        expect.stringContaining('UPDATE hrms_leave_balances'),
        [1, 'EMP-001', 'CL', 2027]
      );
    });

    it('allows HR Admin role to approve attendance regularisation requests', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          id: 55,
          employee_id: 'EMP-001',
          project: 'Tower A',
          date: '2026-12-02',
          proposed_punch_in: '2026-12-02T09:00:00+05:30',
          proposed_punch_out: '2026-12-02T18:00:00+05:30',
          status: 'pending'
        }) // regularisation row
        .mockResolvedValueOnce(null) // existing attendance record
        .mockResolvedValueOnce({ name: 'Ravi Kumar' }); // employee name
      vi.mocked(db.queryRun).mockResolvedValueOnce({ changes: 1, rowsAffected: 1 });

      const res = await reviewAttendanceRegularisation(
        { id: 55, decision: 'approved', review_notes: 'Verified by HR' },
        { user: { name: 'HR', email: 'hr@luxeworx.com', roles: ['hr_admin'] }, email: 'hr@luxeworx.com', roles: ['hr_admin'] }
      );
      expect(res.success).toBe(true);
    });

    it('settles active loan EMI balance on payslip publish when LibSQL returns rowsAffected without changes', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce({
          id: 88,
          employee_id: 'EMP-001',
          month: 12,
          year: 2026,
          reimbursements: 0,
          loan_emi_deduction: 3000,
          status: 'draft'
        }) // existing payslip
        .mockResolvedValueOnce({ email: 'ravi@luxeworx.com' }); // emp notify
      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { id: 7, emi_amount: 3000, remaining_amount: 9000, start_month: 11, start_year: 2026 }
      ]);
      vi.mocked(db.queryRun)
        .mockResolvedValueOnce({ rowsAffected: 1 }) // publish payslip
        .mockResolvedValueOnce({ rowsAffected: 1 }) // insert repayment ledger (changes undefined as in LibSQL)
        .mockResolvedValueOnce({ rowsAffected: 1 }); // update hrms_loans_advances

      const res = await updatePayslip({ payslip_id: 88, action: 'publish' }, adminSession);
      expect(res.status).toBe('published');
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE hrms_loans_advances SET'),
        [3000, 6000, 6000, 7]
      );
    });

    it('sends invitation email when creating new HRMS employee with portal login', async () => {
      vi.mocked(db.queryGet)
        .mockResolvedValueOnce(null) // no existing employee
        .mockResolvedValueOnce(null); // no existing user
      vi.mocked(db.queryAll).mockResolvedValueOnce([{ code: 'CL', default_quota_annual: 12 }]);

      const res = await saveHrmsEmployee({
        employee_id: 'EMP-9001',
        name: 'Asha Verma',
        email: 'asha@luxeworx.com',
        create_login: true,
        send_invite: true
      }, adminSession);

      expect(res.success).toBe(true);
      expect(res.inviteEmailSent).toBe(true);
      expect(emailMod.sendInviteEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          toEmail: 'asha@luxeworx.com',
          toName: 'Asha Verma',
          roles: ['employee']
        })
      );
    });

    it('deletes HRMS employee and cleans up related records', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({
        employee_id: 'EMP-9001',
        name: 'Asha Verma',
        email: 'asha@luxeworx.com'
      });

      const res = await deleteHrmsEmployee({ employee_id: 'EMP-9001' }, adminSession);
      expect(res.success).toBe(true);
      expect(db.queryRun).toHaveBeenCalledWith(
        `DELETE FROM site_employees WHERE employee_id = ?`,
        ['EMP-9001']
      );
    });

    it('saves leave type configuration and applies quota across active employees', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce(null);
      vi.mocked(db.queryAll).mockResolvedValueOnce([
        { employee_id: 'EMP-001' },
        { employee_id: 'EMP-002' }
      ]);

      const res = await saveLeaveType({
        code: 'ML',
        name: 'Maternity Leave',
        default_quota_annual: 180,
        is_paid: true,
        apply_to_employees: true
      }, adminSession);

      expect(res.success).toBe(true);
      expect(res.appliedCount).toBe(2);
    });

    it('saves salary structure with CTC, employer PF, gratuity, and custom deduction label', async () => {
      vi.mocked(db.queryGet).mockResolvedValueOnce({ employee_id: 'EMP-001', name: 'Ravi' });

      const res = await saveSalaryStructure({
        employee_id: 'EMP-001',
        basic_salary: 20000,
        hra: 10000,
        conveyance: 1600,
        medical_allowance: 1250,
        special_allowance: 13188,
        pf_employee: 3000,
        pf_employer: 3000,
        gratuity_monthly: 962,
        other_deductions: 500,
        custom_deduction_label: 'Canteen & Welfare'
      }, adminSession);

      expect(res.success).toBe(true);
      expect(res.gross_salary).toBe(46038);
      expect(res.total_deductions).toBe(3500);
      expect(res.net_salary).toBe(42538);
      expect(res.ctc_monthly).toBe(50000);
      expect(res.ctc_annual).toBe(600000);
    });

    it('records monthly payroll additions & recoveries and applies them to payslips', async () => {
      const addRes = await savePayrollAdjustment({
        employee_id: 'EMP-001',
        month: 11,
        year: 2026,
        adjustment_type: 'addition',
        category: 'Site Allowance',
        amount: 2500,
        remarks: 'Remote site allowance'
      }, adminSession);
      expect(addRes.success).toBe(true);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO hrms_payroll_adjustments'),
        ['EMP-001', 11, 2026, 'addition', 'Site Allowance', 2500, 'Remote site allowance', 'hr@luxeworx.com']
      );

      await expect(savePayrollAdjustment({
        employee_id: 'EMP-001',
        month: 11,
        year: 2026,
        adjustment_type: 'recovery',
        category: 'Damage Recovery',
        amount: 0
      }, adminSession)).rejects.toThrow(/greater than 0/i);
    });

    it('persists custom departments in shared DB and merges them with defaults', async () => {
      const saveRes = await saveHrmsDepartment({ name: 'Interior Fit-Out' }, adminSession);
      expect(saveRes.success).toBe(true);
      expect(db.queryRun).toHaveBeenCalledWith(
        expect.stringContaining('INSERT OR IGNORE INTO hrms_departments'),
        ['Interior Fit-Out', 'hr@luxeworx.com']
      );

      vi.mocked(db.queryAll)
        .mockResolvedValueOnce([{ name: 'Interior Fit-Out' }])
        .mockResolvedValueOnce([{ name: 'Luxury Joinery' }]);
      const depts = await listHrmsDepartments({}, adminSession);
      expect(depts).toContain('Interior Fit-Out');
      expect(depts).toContain('Luxury Joinery');
      expect(depts).toContain('Operations');
    });
  });
});

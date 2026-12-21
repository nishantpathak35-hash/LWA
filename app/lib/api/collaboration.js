import { ApprovalWorkflowService } from '../../../src/modules/core/services/ApprovalWorkflowService';
import { queryAll, queryGet, queryRun } from '../db.js';
import { createNotification } from './notifications.js';
import { DEFAULT_CONTROL_POLICIES, normalizeControlPolicies } from '../paymentStatus.js';
import { isSuperAdmin } from '../config.js';
import { AuthService } from '../../../src/modules/core/services/AuthService.ts';
import { hasUserPermission } from '../permissions.js';

let _collaborationTablePromise = null;

export async function ensureCollaborationTables() {
  if (_collaborationTablePromise) return _collaborationTablePromise;
  _collaborationTablePromise = _runCollaborationMigrations();
  return _collaborationTablePromise;
}

async function _runCollaborationMigrations() {
  await Promise.allSettled([
    // Comments & Discussions
    queryRun(`
      CREATE TABLE IF NOT EXISTS record_comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        author_email TEXT NOT NULL,
        author_name TEXT NOT NULL,
        content TEXT NOT NULL,
        mentions TEXT DEFAULT '[]',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),
    // Live Activity Logs
    queryRun(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_email TEXT NOT NULL,
        user_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),
    // User Tasks & Action Assignments
    queryRun(`
      CREATE TABLE IF NOT EXISTS user_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        assigned_to TEXT NOT NULL,
        assigned_by TEXT NOT NULL,
        title TEXT NOT NULL,
        record_type TEXT DEFAULT '',
        record_id TEXT DEFAULT '',
        due_date TEXT DEFAULT '',
        priority TEXT DEFAULT 'normal',
        description TEXT DEFAULT '',
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),
  ]);

  // Idempotent column additions for payment_requests query hold flow
  const prQueryColumns = ['query_status', 'query_text', 'query_asked_by', 'query_asked_at', 'query_response', 'query_answered_at'];
  await Promise.allSettled(
    prQueryColumns.map(col => queryRun(`ALTER TABLE payment_requests ADD COLUMN ${col} TEXT`))
  );

  // Idempotent column additions for user_tasks
  const taskColumns = ['priority TEXT DEFAULT \'normal\'', 'description TEXT DEFAULT \'\''];
  await Promise.allSettled(
    taskColumns.map(col => queryRun(`ALTER TABLE user_tasks ADD COLUMN ${col}`))
  );
}

// Log live activity
export async function logActivity(user, action, targetType, targetId, details = '') {
  try {
    await ensureCollaborationTables();
    const uEmail = user?.email || 'system@luxeworx.com';
    const uName = user?.name || user?.email?.split('@')[0] || 'Team Member';
    await queryRun(
      `INSERT INTO activity_logs (user_email, user_name, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)`,
      [uEmail, uName, action, targetType, String(targetId), details]
    );
  } catch (err) {
    console.error('Failed to log activity:', err.message);
  }
}

// Comments API
export async function addComment(user, recordType, recordId, content, mentions = []) {
  await ensureCollaborationTables();
  const uEmail = user?.email || 'user@luxeworx.com';
  const uName = user?.name || user?.email?.split('@')[0] || 'Team Member';
  
  const res = await queryRun(
    `INSERT INTO record_comments (record_type, record_id, author_email, author_name, content, mentions) VALUES (?, ?, ?, ?, ?, ?)`,
    [recordType, String(recordId), uEmail, uName, content, JSON.stringify(mentions)]
  );

  await logActivity(user, 'commented on', recordType, recordId, content.substring(0, 80));
  
  // If mentions exist, auto-create task alerts + notifications
  if (Array.isArray(mentions) && mentions.length > 0) {
    for (const mention of mentions) {
      await createTask(user, mention, `Mentioned you in ${recordType} #${recordId}: "${content.substring(0, 50)}..."`, recordType, recordId);
      await createNotification({
        recipientRole: mention,
        type: 'mentioned',
        title: `${uName} mentioned @${mention}`,
        body: `In ${recordType} #${recordId}: "${content.substring(0, 80)}"`,
        recordType,
        recordId: String(recordId),
        actorName: uName,
        actorEmail: uEmail
      });
    }
  }

  return { ok: true, id: Number(res.lastInsertRowid) };
}

export async function getComments(recordType, recordId) {
  await ensureCollaborationTables();
  const rows = await queryAll(
    `SELECT * FROM record_comments WHERE record_type = ? AND record_id = ? ORDER BY id ASC`,
    [recordType, String(recordId)]
  );
  return rows.map(r => ({
    ...r,
    mentions: r.mentions ? JSON.parse(r.mentions) : []
  }));
}

// Query Hold API
export async function requestPaymentClarification(user, paymentId, queryText) {
  await ensureCollaborationTables();
  const uEmail = user?.email;
  const roles = user?.roles || [];
  const payment = await queryGet('SELECT stage FROM payment_requests WHERE pr_id = ?', [paymentId]);
  if (!uEmail || !payment?.stage) throw new Error('AUTH: Current payment approver required');
  const { newStage } = await ApprovalWorkflowService.getNextStage('payment_request', payment.stage, roles, true);
  if (newStage === payment.stage) throw new Error('AUTH: Current payment approver required');
  if (!queryText?.trim()) throw new Error('Clarification text required');
  const policyRow = await queryGet('SELECT value FROM app_settings WHERE key = ?', ['erp_control_policies']);
  const policies = policyRow?.value ? normalizeControlPolicies(JSON.parse(policyRow.value)) : DEFAULT_CONTROL_POLICIES;
  if (!policies.allow_payment_holds) throw new Error('Payment holds are disabled in ERP control policies');
  const uName = user?.name || user?.email?.split('@')[0] || 'Approver';
  const now = new Date().toISOString();

  const changed = await queryRun(
    `UPDATE payment_requests SET query_status = 'hold', query_text = ?, query_asked_by = ?, query_asked_at = ?, query_response = NULL, query_answered_at = NULL WHERE pr_id = ? AND stage = ? AND COALESCE(query_status, '') <> 'hold'`,
    [queryText, `${uName} (${uEmail})`, now, paymentId, payment.stage]
  );
  if (!changed.rowsAffected) throw new Error("Payment stage or hold has changed");

  await logActivity(user, 'requested clarification for', 'Payment Request', paymentId, queryText);
  await addComment(user, 'Payment Request', paymentId, `❓ Query Hold Requested: "${queryText}"`);

  // Notify procurement / creator that a query hold was placed
  await createNotification({
    recipientRole: 'procurement',
    type: 'query_hold',
    title: `Query Hold on PR #${paymentId}`,
    body: `${uName} requested clarification: "${queryText.substring(0, 80)}"`,
    recordType: 'Payment Request',
    recordId: String(paymentId),
    actorName: uName,
    actorEmail: uEmail
  });

  return { ok: true, message: 'Clarification requested and payment placed on hold.' };
}

export async function answerPaymentClarification(user, paymentId, responseText) {
  await ensureCollaborationTables();
  const uEmail = user?.email;
  if (!uEmail || !responseText?.trim()) throw new Error('Signed-in responder and response text required');
  const canAnswer = user.roles?.some(role => ['admin', 'proc', 'procurement'].includes(role));
  const uName = user?.name || user?.email?.split('@')[0] || 'Requester';
  const now = new Date().toISOString();

  const changed = await queryRun(
    `UPDATE payment_requests SET query_status = 'answered', query_response = ?, query_answered_at = ? WHERE pr_id = ? AND query_status = 'hold' AND (? = 1 OR LOWER(created_by) = LOWER(?))`,
    [responseText, now, paymentId, canAnswer ? 1 : 0, uEmail]
  );
  if (!changed.rowsAffected) throw new Error("AUTH: An open hold and an authorised responder are required");

  await logActivity(user, 'answered clarification for', 'Payment Request', paymentId, responseText);
  await addComment(user, 'Payment Request', paymentId, `✅ Clarification Answered: "${responseText}"`);

  // Notify finance/director that clarification was answered
  await createNotification({
    recipientRole: 'finance',
    type: 'query_answered',
    title: `Clarification Answered for PR #${paymentId}`,
    body: `${uName} responded: "${responseText.substring(0, 80)}"`,
    recordType: 'Payment Request',
    recordId: String(paymentId),
    actorName: uName,
    actorEmail: uEmail
  });

  return { ok: true, message: 'Clarification response submitted.' };
}

// Activity Stream API
export async function getActivityStream(limit = 30, session = null) {
  AuthService.requireAuth(session);
  const user = session?.user || session;
  const roles = (user.roles || []).map(r => String(r).toLowerCase().trim());
  const allowed = isSuperAdmin(user.email)
    || hasUserPermission(user, 'hrms')
    || roles.some(r => r !== 'employee' && ['admin', 'director', 'finance', 'accountant', 'proc', 'procurement', 'maker', 'operations', 'hr', 'hr_admin', 'pm', 'manager', 'site_supervisor'].includes(r));
  if (!allowed) {
    throw new Error('AUTH: Activity stream access restricted');
  }
  await ensureCollaborationTables();
  return queryAll(
    `SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?`,
    [limit]
  );
}

// User Tasks & Action Allocation API
export async function allocateTask(user, taskData) {
  await ensureCollaborationTables();
  if (!taskData || typeof taskData !== 'object') {
    throw new Error('Task details are required');
  }
  const title = (taskData.title || '').trim();
  const assignedTo = (taskData.assignedTo || taskData.assigned_to || '').trim().toLowerCase();
  if (!title) throw new Error('Task title is required');
  if (!assignedTo) throw new Error('Please select who to allocate this task to');

  const uEmail = user?.email || 'system@luxeworx.com';
  const uName = user?.name || user?.email?.split('@')[0] || 'Team Member';
  const recordType = (taskData.recordType || taskData.record_type || '').trim();
  const recordId = String(taskData.recordId || taskData.record_id || '').trim();
  const dueDate = (taskData.dueDate || taskData.due_date || '').trim();
  const priority = (taskData.priority || 'normal').toLowerCase().trim();
  const description = (taskData.description || '').trim();

  const res = await queryRun(
    `INSERT INTO user_tasks (assigned_to, assigned_by, title, record_type, record_id, due_date, priority, description, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [assignedTo, uEmail, title, recordType, recordId, dueDate, priority, description]
  );

  const taskId = Number(res.lastInsertRowid);

  // Notify assignee via in-app notifications
  try {
    await createNotification({
      recipientRole: assignedTo,
      type: 'task_assigned',
      title: `Task Allocated: ${title.substring(0, 50)}`,
      body: `${uName} allocated a task: "${title.substring(0, 70)}"${dueDate ? ` (Due: ${dueDate})` : ''}`,
      recordType: recordType || 'Task',
      recordId: recordId || String(taskId),
      actorName: uName,
      actorEmail: uEmail
    });
  } catch (notifErr) {
    console.error("Failed to create task notification:", notifErr);
  }

  await logActivity(user, 'allocated task to', assignedTo, title);

  return { ok: true, id: taskId, message: 'Task allocated successfully' };
}

export async function createTask(user, assignedTo, title, recordType = '', recordId = '', dueDate = '', priority = 'normal', description = '') {
  if (assignedTo && typeof assignedTo === 'object') {
    return allocateTask(user, assignedTo);
  }
  return allocateTask(user, {
    assignedTo,
    title,
    recordType,
    recordId,
    dueDate,
    priority,
    description
  });
}

export async function getUserTasks(user) {
  await ensureCollaborationTables();
  const uEmail = (user?.email || '').toLowerCase().trim();
  const roles = (user?.roles || []).map(r => String(r).toLowerCase().trim());
  const isSuper = isSuperAdmin(uEmail);
  const isDirector = isSuper || roles.includes('director') || roles.includes('admin');
  const isFinance = isSuper || roles.includes('finance') || roles.includes('accountant') || roles.includes('admin') || roles.includes('director');
  const isProcurement = isSuper || roles.some(r => ['proc', 'procurement', 'maker', 'admin', 'director'].includes(r));
  const isAdmin = isSuper || roles.includes('admin');
  const canApprovePR = isSuper || (user?.permissions?.pts_payment_approve !== false && (user?.permissions?.pts_payment_approve === true || isProcurement || isFinance || isDirector || isAdmin));
  const canRemitPR = isSuper || (user?.permissions?.pts_payment_remit !== false && (user?.permissions?.pts_payment_remit === true || isFinance || isDirector || isAdmin));
  const canApprovePO = isSuper || (user?.permissions?.pts_po_approve !== false && (user?.permissions?.pts_po_approve === true || isDirector || isAdmin));

  // 1. Fetch Explicit Tasks assigned to this user from user_tasks
  const rolePlaceholders = roles.map(() => '?').join(', ');
  let taskQuery = `SELECT * FROM user_tasks WHERE (LOWER(assigned_to) = ? OR LOWER(assigned_to) = 'all'`;
  const taskParams = [uEmail];
  if (roles.length > 0) {
    taskQuery += ` OR LOWER(assigned_to) IN (${rolePlaceholders})`;
    taskParams.push(...roles);
  }
  taskQuery += `) AND COALESCE(LOWER(status), 'pending') != 'completed' ORDER BY id DESC LIMIT 50`;

  let assignedTasks = [];
  try {
    assignedTasks = await queryAll(taskQuery, taskParams);
  } catch (err) {
    console.error("Error loading user_tasks:", err);
  }

  // 2. Fetch Tasks allocated by this user to others
  let allocatedByMe = [];
  try {
    allocatedByMe = await queryAll(
      `SELECT * FROM user_tasks WHERE LOWER(assigned_by) = ? ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 50`,
      [uEmail]
    );
  } catch (err) {
    console.error("Error loading allocatedByMe:", err);
  }

  // 3. Fetch Live Workflow Pending Actions (Approvals, Query Holds, Remittances, POs)
  const workflowActions = [];

  // A. Payment Requests workflow actions
  try {
    const pendingPRs = await queryAll(`
      SELECT pr_id, po_no, vendor_name, project, amount_requested, approved_amount, stage, remittance,
             proc_approval, finance_approval, director_approval, query_status, query_text,
             query_asked_by, query_asked_at, created_by, created_at, 0 AS is_overbudget_approval
      FROM payment_requests
      WHERE LOWER(COALESCE(stage, '')) NOT LIKE '%reject%'
        AND LOWER(COALESCE(stage, '')) NOT LIKE '%cancel%'
        AND LOWER(COALESCE(stage, '')) NOT IN ('remitted', 'paid', 'settled')
        AND LOWER(COALESCE(remittance, '')) NOT IN ('remitted', 'paid', 'settled')
      ORDER BY pr_id DESC LIMIT 100
    `);

    for (const pr of pendingPRs) {
      const stage = String(pr.stage || '').trim().toLowerCase();
      const remittance = String(pr.remittance || '').trim().toLowerCase();
      if (
        ['remitted', 'paid', 'settled', 'rejected', 'cancelled', 'canceled'].includes(stage) ||
        ['remitted', 'paid', 'settled', 'rejected', 'cancelled', 'canceled'].includes(remittance)
      ) {
        continue;
      }
      const isHold = String(pr.query_status || '').toLowerCase() === 'hold';
      const isCreator = uEmail && String(pr.created_by || '').toLowerCase().trim() === uEmail;
      const grossAmt = Number(pr.amount_requested || pr.approved_amount || 0);

      // Query Hold action: Needs creator response
      if (isHold) {
        if (isCreator || isProcurement || isAdmin) {
          workflowActions.push({
            id: `query-pr-${pr.pr_id}`,
            task_type: 'query_hold',
            title: `Query Hold on PR #${pr.pr_id}: "${pr.query_text ? pr.query_text.substring(0, 60) : 'Clarification needed'}"`,
            record_type: 'Payment Request',
            record_id: String(pr.pr_id),
            assigned_by: pr.query_asked_by || 'Approver',
            assigned_to: uEmail,
            priority: 'urgent',
            status: 'pending',
            due_date: '',
            is_workflow: true,
            created_at: pr.query_asked_at || pr.created_at,
            details: `Vendor: ${pr.vendor_name || 'N/A'} • Amount: ₹${grossAmt.toLocaleString('en-IN')}`,
            action_url: `/payments?id=${pr.pr_id}&action=query`
          });
        }
        continue;
      }

      // Procurement approval (Level 1)
      if (stage.includes('proc') || stage === 'pending' || String(pr.proc_approval || '').toLowerCase() === 'pending') {
        if (canApprovePR && (isProcurement || isAdmin || isDirector || user?.permissions?.pts_payment_approve === true)) {
          workflowActions.push({
            id: `approval-proc-pr-${pr.pr_id}`,
            task_type: 'payment_approval',
            title: `Procurement Approval: PR #${pr.pr_id} (${pr.vendor_name || 'Vendor'})`,
            record_type: 'Payment Request',
            record_id: String(pr.pr_id),
            assigned_by: pr.created_by || 'Maker',
            assigned_to: 'procurement',
            priority: 'high',
            status: 'pending',
            due_date: '',
            is_workflow: true,
            created_at: pr.created_at,
            details: `Project: ${pr.project || 'General'} • Amount: ₹${grossAmt.toLocaleString('en-IN')}`,
            action_url: `/payments?id=${pr.pr_id}&action=approve`
          });
        }
      }
      // Finance approval (Level 2)
      else if (stage.includes('finance') || String(pr.finance_approval || '').toLowerCase() === 'pending') {
        if (canApprovePR && (isFinance || isAdmin || isDirector || user?.permissions?.pts_payment_approve === true)) {
          workflowActions.push({
            id: `approval-fin-pr-${pr.pr_id}`,
            task_type: 'payment_approval',
            title: `Finance Approval: PR #${pr.pr_id} (${pr.vendor_name || 'Vendor'})`,
            record_type: 'Payment Request',
            record_id: String(pr.pr_id),
            assigned_by: 'Procurement',
            assigned_to: 'finance',
            priority: 'high',
            status: 'pending',
            due_date: '',
            is_workflow: true,
            created_at: pr.created_at,
            details: `Project: ${pr.project || 'General'} • Amount: ₹${grossAmt.toLocaleString('en-IN')}`,
            action_url: `/payments?id=${pr.pr_id}&action=approve`
          });
        }
      }
      // Director approval (Level 3 or Overbudget)
      else if (stage.includes('director') || String(pr.director_approval || '').toLowerCase() === 'pending' || pr.is_overbudget_approval) {
        if (canApprovePR && (isDirector || isAdmin || user?.permissions?.pts_payment_approve === true)) {
          workflowActions.push({
            id: `approval-dir-pr-${pr.pr_id}`,
            task_type: 'payment_approval',
            title: `Director Approval: PR #${pr.pr_id} (${pr.vendor_name || 'Vendor'})${pr.is_overbudget_approval ? ' [OVERBUDGET]' : ''}`,
            record_type: 'Payment Request',
            record_id: String(pr.pr_id),
            assigned_by: 'Finance',
            assigned_to: 'director',
            priority: 'urgent',
            status: 'pending',
            due_date: '',
            is_workflow: true,
            created_at: pr.created_at,
            details: `Project: ${pr.project || 'General'} • Amount: ₹${grossAmt.toLocaleString('en-IN')}`,
            action_url: `/payments?id=${pr.pr_id}&action=approve`
          });
        }
      }
      // Remittance Disbursal (only Ready to Remit / Approved, never already Remitted)
      else if (stage === 'ready to remit' || stage === 'ready_to_remit' || stage === 'approved') {
        if (canRemitPR && (isFinance || isAdmin || isDirector || user?.permissions?.pts_payment_remit === true)) {
          workflowActions.push({
            id: `remit-pr-${pr.pr_id}`,
            task_type: 'payment_remittance',
            title: `Ready to Remit: PR #${pr.pr_id} (${pr.vendor_name || 'Vendor'})`,
            record_type: 'Payment Request',
            record_id: String(pr.pr_id),
            assigned_by: 'Director',
            assigned_to: 'finance',
            priority: 'normal',
            status: 'pending',
            due_date: '',
            is_workflow: true,
            created_at: pr.created_at,
            details: `Net Payable: ₹${grossAmt.toLocaleString('en-IN')} • Project: ${pr.project || 'General'}`,
            action_url: `/reports?id=${pr.pr_id}&action=remit`
          });
        }
      }
    }
  } catch (err) {
    console.error("Error loading payment workflow tasks:", err);
  }

  // B. Purchase Orders Pending Approval (For Director & Admin)
  if (canApprovePO && (isDirector || isAdmin || user?.permissions?.pts_po_approve === true)) {
    try {
      const pendingPOs = await queryAll(`
        SELECT po_no, vendor_name, project, po_value, status, approval_status, created_at
        FROM purchase_orders
        WHERE LOWER(approval_status) LIKE '%pending%' OR (LOWER(status) = 'pending' AND LOWER(approval_status) != 'approved')
        ORDER BY created_at DESC LIMIT 25
      `);

      for (const po of pendingPOs) {
        workflowActions.push({
          id: `approval-po-${po.po_no}`,
          task_type: 'po_approval',
          title: `Approve Purchase Order: ${po.po_no} (${po.vendor_name || 'Vendor'})`,
          record_type: 'Purchase Order',
          record_id: String(po.po_no),
          assigned_by: 'Procurement',
          assigned_to: 'director',
          priority: 'high',
          status: 'pending',
          due_date: '',
          is_workflow: true,
          created_at: po.created_at,
          details: `PO Value: ₹${Number(po.po_value || 0).toLocaleString('en-IN')} • Project: ${po.project || 'General'}`,
          action_url: `/pos?po=${po.po_no}`
        });
      }
    } catch (err) {
      console.error("Error loading PO approval tasks:", err);
    }
  }

  const normalizedAssigned = assignedTasks.map(t => ({
    ...t,
    task_type: t.record_type ? 'allocated_task' : 'general_task',
    is_workflow: false
  }));

  const combined = [...normalizedAssigned, ...workflowActions];
  combined.allocatedByMe = allocatedByMe;
  combined.workflowCount = workflowActions.length;
  combined.taskCount = normalizedAssigned.length;

  // Custom toJSON so that when serialized over JSON RPC, allocatedByMe is preserved for the frontend
  combined.toJSON = function () {
    return {
      tasks: [...this],
      allocatedByMe: this.allocatedByMe || [],
      workflowCount: this.workflowCount || 0,
      taskCount: this.taskCount || 0
    };
  };

  return combined;
}

export async function updateTaskStatus(taskId, status, session) {
  await ensureCollaborationTables();
  if (!session?.email) throw new Error('AUTH:Not signed in.');
  if (typeof taskId === 'number' || /^\d+$/.test(String(taskId))) {
    const email = String(session.email).trim().toLowerCase();
    const roles = (session.roles || []).map(r => String(r).toLowerCase().trim());
    const isPriv = roles.includes('admin') || roles.includes('director');
    if (isPriv) {
      await queryRun(`UPDATE user_tasks SET status = ? WHERE id = ?`, [status, Number(taskId)]);
    } else {
      await queryRun(
        `UPDATE user_tasks SET status = ? WHERE id = ? AND (LOWER(COALESCE(assigned_to, '')) = ? OR LOWER(COALESCE(assigned_by, '')) = ?)`,
        [status, Number(taskId), email, email]
      );
    }
    return { ok: true };
  }
  return { ok: true, is_workflow: true };
}

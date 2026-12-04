// Domain: auth
// Auto-extracted from api.js
import { queryAll, queryGet, queryRun } from '../db.js';
import { sendInviteEmail, sendPaymentAdviceEmail, sendPOEmail } from '../email.js';
import { getPOPaymentIneligibilityReason, isPOEligibleForPayment } from '../poEligibility.js';
import { calculateProjectOutflowSnapshots, calculateProjectPaymentSummaryForRequest } from '../paymentCalculations.js';
import { VendorService } from '../../../src/modules/vendors/services/VendorService';
import { POService } from '../../../src/modules/purchase-orders/services/POService';
import { PaymentService } from '../../../src/modules/payments/services/PaymentService';
import { PaymentRepository } from '../../../src/modules/payments/repositories/PaymentRepository';
import { AuthService } from '../../../src/modules/core/services/AuthService';
import { SettingsService } from '../../../src/modules/core/services/SettingsService';
import { AuditService } from '../../../src/modules/core/services/AuditService';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { requireAdminConsole, normalizeRoleName, getSetting, setSetting, logAudit } from './core.js';
import { isSuperAdmin, SUPER_ADMIN_EMAIL } from '../config.js';
import { parseUserPermissions } from '../permissions.js';
import { encryptToken, decryptToken } from './token.js';

function invalidateProjectCache(project) {
  return project;
}

const settingsCache = new Map();

// Promise singleton: all concurrent callers await the same migration run.
// A boolean flag is not concurrent-safe — two simultaneous requests would both
// run the expensive v3 backfill before either sets the flag to true.
let _settingsTablePromise = null;

// P3-4: encryptToken/decryptToken now imported from ./token.js

function requireAuth(session) {
  AuthService.requireAuth(session);
}

// P0-3: Brute-force protection — per-email attempt tracking with exponential backoff
const _loginAttempts = new Map();
const MAX_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function checkBruteForce(email) {
  const record = _loginAttempts.get(email);
  if (!record) return;
  const elapsed = Date.now() - record.lastAttempt;
  if (elapsed > LOCKOUT_WINDOW_MS) {
    _loginAttempts.delete(email);
    return;
  }
  if (record.count >= MAX_ATTEMPTS) {
    const waitSec = Math.min(60 * 15, Math.pow(2, record.count - MAX_ATTEMPTS) * 30);
    const remaining = Math.ceil((waitSec * 1000 - elapsed) / 1000);
    if (remaining > 0) {
      throw new Error(`Too many failed login attempts. Please try again in ${remaining} seconds.`);
    }
  }
}

function recordFailedAttempt(email) {
  const record = _loginAttempts.get(email) || { count: 0, lastAttempt: 0 };
  record.count += 1;
  record.lastAttempt = Date.now();
  _loginAttempts.set(email, record);
}

function clearFailedAttempts(email) {
  _loginAttempts.delete(email);
}

export async function loginUser(email, password, meta = {}) {
  if (!email || !password) {
    throw new Error('Email and password are required');
  }
  const normEmail = String(email).trim().toLowerCase();

  // P0-3: Check brute-force lockout before any DB work
  checkBruteForce(normEmail);

  const user = await queryGet(`SELECT * FROM users WHERE LOWER(email) = ?`, [normEmail]);
  if (!user) {
    recordFailedAttempt(normEmail);
    throw new Error('Invalid credentials');
  }
  if (!user.active) {
    throw new Error('Account is inactive');
  }

  // P0-1: Never auto-provision a password on login.
  // If password_hash is null, the account hasn't been activated.
  if (!user.password_hash) {
    if (user.invite_token) {
      throw new Error('Please accept the invitation email to set your password before logging in');
    }
    throw new Error('Account not activated. Please contact your administrator to receive an invite or password reset.');
  }

  const storedHash = user.password_hash;
  if (!storedHash.startsWith('$2a$') && !storedHash.startsWith('$2b$')) {
    throw new Error('Your account requires a password reset to upgrade security. Please click Forgot Password or contact an admin.');
  }
  const isValid = bcrypt.compareSync(password, storedHash);

  if (!isValid) {
    recordFailedAttempt(normEmail);
    throw new Error('Invalid credentials');
  }

  // P0-3: Clear failed attempts on successful login
  clearFailedAttempts(normEmail);

  // Clear invite token upon successful login if still present
  if (user.invite_token) {
    await queryRun(`UPDATE users SET invite_token = NULL WHERE LOWER(email) = ?`, [normEmail]);
  }

  // Update last login timestamp and meta
  // P2-6: ALTER TABLE statements removed — handled by ensureSettingsTable() migrations
  const loginTimestamp = new Date().toISOString();
  await queryRun(
    `UPDATE users SET last_login = ?, last_login_ip = ?, last_login_device = ? WHERE LOWER(email) = ?`,
    [loginTimestamp, meta.ip || null, meta.ua || null, normEmail]
  );

  // Log audit entry for login
  await logAudit(user.email, 'Login', `User logged in`, 'Auth');

  const tokenPayload = {
    email: user.email,
    credentialVersion: crypto.createHash('sha256').update(String(user.password_hash || '')).digest('hex'),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000 // 7 days
  };
  const token = encryptToken(tokenPayload);

  return { token };
}

const sessionCache = new Map();
const revokedTokens = new Set();
let _revokedTokensTablePromise = null;

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

async function ensureRevokedTokensTable() {
  if (_revokedTokensTablePromise) return _revokedTokensTablePromise;
  _revokedTokensTablePromise = queryRun(`
    CREATE TABLE IF NOT EXISTS revoked_auth_tokens (
      token_hash TEXT PRIMARY KEY,
      user_email TEXT,
      expires_at INTEGER,
      revoked_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `).catch(error => {
    _revokedTokensTablePromise = null;
    throw error;
  });
  return _revokedTokensTablePromise;
}

export async function isTokenRevoked(token) {
  if (revokedTokens.has(token)) return true;
  const tokenHash = hashToken(token);
  try {
    await ensureRevokedTokensTable();
    const row = await queryGet(`SELECT token_hash FROM revoked_auth_tokens WHERE token_hash = ? LIMIT 1`, [tokenHash]);
    if (row) {
      revokedTokens.add(token);
      return true;
    }
  } catch (error) {
    throw new Error('AUTH:Unable to verify session revocation', { cause: error });
  }
  return false;
}

export async function getMySession(token) {
  if (!token) throw new Error('AUTH:No token provided');
  if (await isTokenRevoked(token)) throw new Error('AUTH:Token revoked');

  try {
    const payload = decryptToken(token);
    if (!payload || payload.user_type === 'vendor') {
      throw new Error('AUTH:Invalid internal token');
    }
    if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= Date.now()) {
      throw new Error('AUTH:Token expired');
    }

    const user = await queryGet(`SELECT * FROM users WHERE email = ?`, [payload.email]);
    if (!user) {
      throw new Error('AUTH:User not found');
    }
    if (!user.active) {
      throw new Error('AUTH:User inactive');
    }
    const credentialVersion = crypto.createHash('sha256').update(String(user.password_hash || '')).digest('hex');
    if (payload.credentialVersion && payload.credentialVersion !== credentialVersion) throw new Error('AUTH:Credentials changed');

    const rawRoles = JSON.parse(user.roles || '[]');
    const superAdmin = isSuperAdmin(user.email);
    const roles = superAdmin ? Array.from(new Set([...rawRoles, 'admin', 'director', 'finance', 'procurement', 'proc', 'accountant', 'maker'])) : rawRoles;

    const session = {
      email: user.email,
      name: user.name || user.email,
      roles: roles,
      permissions: parseUserPermissions(user.permissions),
      active: true
    };

    sessionCache.set(token, { session, timestamp: Date.now() });

    // Clean up cache to prevent memory leaks
    if (sessionCache.size > 1000) {
      const now = Date.now();
      for (const [k, v] of sessionCache.entries()) {
        if (now - v.timestamp > 10000) {
          sessionCache.delete(k);
        }
      }
    }

    return session;
  } catch (e) {
    console.error('getMySession validation failed:', e);
    throw new Error('AUTH:Invalid or expired token');
  }
}

export async function inviteUserAdmin(payload, session) {
  requireAdminConsole(session);

  // P0-4: Cryptographically secure invite token
  const token = crypto.randomBytes(32).toString('hex');
  const normEmail = String(payload.email).trim().toLowerCase();
  const hash = payload.password ? bcrypt.hashSync(payload.password, bcrypt.genSaltSync(12)) : null;

  try { await queryRun(`ALTER TABLE users ADD COLUMN department TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN employee_id TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN mobile_number TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN designation TEXT`); } catch (e) { }

  // Check if user already exists
  const existing = await queryGet(`SELECT email FROM users WHERE LOWER(email) = ?`, [normEmail]);
  if (existing) {
    // Update roles, reset token, and update password if re-invited
    if (hash) {
      await queryRun(
        `UPDATE users SET name = ?, roles = ?, invite_token = ?, password_hash = ?, department = ?, designation = ?, employee_id = ?, mobile_number = ? WHERE LOWER(email) = ?`,
        [payload.name || '', JSON.stringify(payload.roles || []), token, hash, payload.department || null, payload.designation || null, payload.employeeId || null, payload.mobileNumber || null, normEmail]
      );
    } else {
      await queryRun(
        `UPDATE users SET name = ?, roles = ?, invite_token = ?, department = ?, designation = ?, employee_id = ?, mobile_number = ? WHERE LOWER(email) = ?`,
        [payload.name || '', JSON.stringify(payload.roles || []), token, payload.department || null, payload.designation || null, payload.employeeId || null, payload.mobileNumber || null, normEmail]
      );
    }
  } else {
    await queryRun(
      `INSERT INTO users (email, name, roles, invite_token, password_hash, active, department, designation, employee_id, mobile_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [normEmail, payload.name || '', JSON.stringify(payload.roles || []), token, hash, true, payload.department || null, payload.designation || null, payload.employeeId || null, payload.mobileNumber || null]
    );
  }

  // Synchronize employee record into site_employees master without creating duplicates
  try {
    const empName = (payload.name || '').trim() || normEmail.split('@')[0];
    const empDept = payload.department || 'Site Operations';
    const empDesig = payload.designation || (payload.roles && payload.roles.length ? payload.roles[0] : 'Site Engineer');
    const empPhone = payload.mobileNumber || '';
    const nowIso = new Date().toISOString();

    const existingEmp = await queryGet(
      `SELECT id, employee_id FROM site_employees WHERE LOWER(user_email) = ? OR LOWER(email) = ? OR (? <> '' AND employee_id = ?) LIMIT 1`,
      [normEmail, normEmail, payload.employeeId || '', payload.employeeId || '']
    );

    const empId = String(payload.employeeId || existingEmp?.employee_id || `EMP-${Date.now().toString().slice(-6)}`).trim();

    if (existingEmp) {
      // Check employee_id conflict with a different row before changing
      const idConflict = empId !== existingEmp.employee_id
        ? await queryGet(`SELECT id FROM site_employees WHERE employee_id = ? AND id <> ?`, [empId, existingEmp.id])
        : null;
      const finalEmpId = idConflict ? existingEmp.employee_id : empId;

      await queryRun(
        `UPDATE site_employees
         SET employee_id = ?, user_email = ?, name = ?, designation = ?, department = ?, phone = ?, email = ?, status = 'active', updated_at = ?
         WHERE id = ?`,
        [finalEmpId, normEmail, empName, empDesig, empDept, empPhone, normEmail, nowIso, existingEmp.id]
      );
      await queryRun(`UPDATE users SET employee_id = ? WHERE LOWER(email) = ?`, [finalEmpId, normEmail]);
    } else {
      await queryRun(
        `INSERT INTO site_employees (employee_id, user_email, name, designation, department, phone, email, status, joining_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        [empId, normEmail, empName, empDesig, empDept, empPhone, normEmail, nowIso.split('T')[0], nowIso, nowIso]
      );
      await queryRun(`UPDATE users SET employee_id = ? WHERE LOWER(email) = ?`, [empId, normEmail]);

      // Seed current year leave balances if leave types table is present
      try {
        const currentYear = new Date().getFullYear();
        const leaveTypes = await queryAll(`SELECT code, default_quota_annual FROM hrms_leave_types WHERE is_active = 1`);
        for (const lt of leaveTypes) {
          await queryRun(
            `INSERT OR IGNORE INTO hrms_leave_balances (employee_id, leave_type_code, year, total_allocated, balance) VALUES (?, ?, ?, ?, ?)`,
            [empId, lt.code, currentYear, lt.default_quota_annual, lt.default_quota_annual]
          );
        }
      } catch (e) {}
    }

    const syncedEmpId = existingEmp?.employee_id && empId !== existingEmp.employee_id
      ? (await queryGet(`SELECT employee_id FROM site_employees WHERE id = ?`, [existingEmp.id]))?.employee_id || empId
      : empId;

    // If primary project specified, allocate employee to that project
    if (payload.primaryProject) {
      await queryRun(
        `UPDATE site_project_allocations SET is_primary = 0 WHERE employee_id = ? AND status = 'active'`,
        [syncedEmpId]
      );
      const existingAlloc = await queryGet(
        `SELECT id FROM site_project_allocations WHERE employee_id = ? AND project = ?`,
        [syncedEmpId, payload.primaryProject]
      );
      if (existingAlloc) {
        await queryRun(
          `UPDATE site_project_allocations SET is_primary = 1, status = 'active', updated_at = ? WHERE id = ?`,
          [nowIso, existingAlloc.id]
        );
      } else {
        await queryRun(
          `INSERT INTO site_project_allocations (employee_id, project, role_at_site, is_primary, status, start_date, allocated_by, created_at, updated_at)
           VALUES (?, ?, ?, 1, 'active', ?, ?, ?, ?)`,
          [syncedEmpId, payload.primaryProject, empDesig, nowIso.split('T')[0], session?.email || 'admin', nowIso, nowIso]
        );
      }
    }
  } catch (syncErr) {
    console.warn('Sync to site_employees warning:', syncErr.message);
  }

  const inviteUrl = `https://lwa-iota.vercel.app/?invite=${token}`;

  let emailSent = false;
  try {
    await sendInviteEmail({
      toEmail: normEmail,
      toName: payload.name || normEmail,
      inviteUrl,
      roles: payload.roles || []
    });
    emailSent = true;
  } catch (emailErr) {
    console.error('Invite email failed:', emailErr.message);
  }

  return { ok: true, inviteUrl, emailSent };
}

export async function sendInvite(payload, session) {
  requireAuth(session);
  return inviteUserAdmin(payload, session);
}

export async function listUsersAdmin(session) {
  requireAdminConsole(session);
  // Ensure columns exist (safe, idempotent)
  try { await queryRun(`ALTER TABLE users ADD COLUMN last_login TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN last_login_ip TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN last_login_device TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN department TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN designation TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN employee_id TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN mobile_number TEXT`); } catch (e) { }
  try { await queryRun(`ALTER TABLE users ADD COLUMN permissions TEXT`); } catch (e) { }

  const users = await queryAll(`
    SELECT u.email, u.name, u.roles, u.permissions, u.active, u.invite_token, u.password_hash, 
           u.last_login, u.last_login_ip, u.last_login_device, u.mobile_number, 
           u.department, u.designation, u.employee_id,
           a.project AS primary_project
    FROM users u
    LEFT JOIN site_project_allocations a ON (a.employee_id = u.employee_id AND a.is_primary = 1 AND a.status = 'active')
  `);
  return users.map(u => ({
    email: u.email,
    name: u.name,
    roles: JSON.parse(u.roles || '[]'),
    permissions: parseUserPermissions(u.permissions),
    active: u.active === 1 || u.active === true,
    hasPassword: u.password_hash ? true : false,
    hasToken: !!u.invite_token,
    lastLogin: u.last_login || null,
    lastLoginIp: u.last_login_ip || null,
    lastLoginDevice: u.last_login_device || null,
    mobile_number: u.mobile_number || null,
    department: u.department || null,
    designation: u.designation || null,
    employee_id: u.employee_id || null,
    primary_project: u.primary_project || null
  }));
}

export async function listActiveUsers(session) {
  requireAuth(session);
  const users = await queryAll(`SELECT email, name, department, mobile_number, roles FROM users WHERE active = 1`);
  return users.map(u => ({
    email: u.email,
    name: u.name,
    department: u.department || null,
    mobile_number: u.mobile_number || null,
    roles: (() => { try { return JSON.parse(u.roles || '[]'); } catch { return []; } })(),
    active: true
  }));
}

export async function deleteUserAdmin(email, session) {
  requireAdminConsole(session);
  const normEmail = String(email).trim().toLowerCase();
  await queryRun(`DELETE FROM users WHERE LOWER(email) = ?`, [normEmail]);
  try {
    await queryRun(`UPDATE site_employees SET status = 'inactive' WHERE LOWER(user_email) = ? OR LOWER(email) = ?`, [normEmail, normEmail]);
  } catch (e) { }
  return { ok: true };
}

export async function setUserActiveAdmin(email, active, session) {
  requireAdminConsole(session);
  const normEmail = String(email).trim().toLowerCase();
  await queryRun(`UPDATE users SET active = ? WHERE LOWER(email) = ?`, [active ? 1 : 0, normEmail]);
  try {
    await queryRun(
      `UPDATE site_employees SET status = ? WHERE LOWER(user_email) = ? OR LOWER(email) = ?`,
      [active ? 'active' : 'inactive', normEmail, normEmail]
    );
  } catch (e) { }
  await logAudit(session.email, active ? 'User Activated' : 'User Deactivated', normEmail, 'Settings');
  return { ok: true };
}

export async function setUserRolesAdmin(email, roles, session) {
  requireAdminConsole(session);
  const cleanRoles = Array.from(new Set((roles || []).map(normalizeRoleName).filter(Boolean)));
  await queryRun(`UPDATE users SET roles = ? WHERE LOWER(email) = ?`, [JSON.stringify(cleanRoles), String(email).trim().toLowerCase()]);
  await logAudit(session.email, 'User Roles Updated', `${email}: ${cleanRoles.join(', ')}`, 'Settings');
  return { ok: true, roles: cleanRoles };
}

export async function setUserPermissionsAdmin(email, permissions, session) {
  requireAdminConsole(session);
  const normEmail = String(email || '').trim().toLowerCase();
  if (!normEmail) throw new Error('Valid email is required');
  try { await queryRun(`ALTER TABLE users ADD COLUMN permissions TEXT`); } catch (e) { }
  const cleanPerms = parseUserPermissions(permissions);
  await queryRun(`UPDATE users SET permissions = ? WHERE LOWER(email) = ?`, [JSON.stringify(cleanPerms), normEmail]);
  for (const [tok, entry] of sessionCache.entries()) {
    if (String(entry?.session?.email || '').trim().toLowerCase() === normEmail) {
      sessionCache.delete(tok);
    }
  }
  await logAudit(session.email, 'User Permissions Updated', normEmail, 'Settings');
  return { ok: true, permissions: cleanPerms };
}

export async function resetUserPasswordAdmin(email, password, session) {
  requireAdminConsole(session);
  if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters');
  const hash = bcrypt.hashSync(password, bcrypt.genSaltSync(12));
  await queryRun(
    `UPDATE users SET password_hash = ?, invite_token = NULL WHERE LOWER(email) = ?`,
    [hash, String(email).trim().toLowerCase()]
  );
  await logAudit(session.email, 'User Password Reset', String(email), 'Settings');
  return { ok: true };
}

export async function addCustomRole(roleName, session) {
  requireAdminConsole(session);
  const role = normalizeRoleName(roleName);
  if (!role) throw new Error('Role name is required');
  const existing = JSON.parse(await getSetting('custom_roles', '[]') || '[]');
  const roles = Array.from(new Set([...existing, role]));
  await setSetting('custom_roles', JSON.stringify(roles));
  await logAudit(session.email, 'Custom Role Added', role, 'Settings');
  return { ok: true, role, roles };
}

export async function logoutUser(token, session) {
  if (token) {
    sessionCache.delete(token);
    if (revokedTokens.size > 5000) revokedTokens.delete(revokedTokens.values().next().value);
    try {
      const payload = decryptToken(token);
      await ensureRevokedTokensTable();
      await queryRun(
        `INSERT OR REPLACE INTO revoked_auth_tokens (token_hash, user_email, expires_at, revoked_at) VALUES (?, ?, ?, ?)`,
        [hashToken(token), payload?.email || session?.email || null, Number(payload?.exp) || null, new Date().toISOString()]
      );
      if (payload?.exp) {
        await queryRun(`DELETE FROM revoked_auth_tokens WHERE expires_at IS NOT NULL AND expires_at <= ?`, [Date.now()]);
      }
      revokedTokens.add(token);
    } catch (error) {
      throw new Error('Unable to complete logout', { cause: error });
    }
  }
  if (session?.email) {
    await logAudit(session.email, 'Logout', 'User logged out', 'Auth');
  }
  return { ok: true };
}

export async function acceptInvite(token, password) {
  if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters');
  const user = await queryGet(`SELECT * FROM users WHERE invite_token = ?`, [token]);
  if (!user) throw new Error("Invalid or expired invite token");

  const hash = bcrypt.hashSync(password, bcrypt.genSaltSync(12));
  await queryRun(
    `UPDATE users SET password_hash = ?, invite_token = NULL WHERE email = ?`,
    [hash, user.email]
  );

  return { ok: true, email: user.email };
}

// --- EMAIL ACTIONS ---
export async function updateUserDetailsAdmin(email, details, session) {
  requireAdminConsole(session);
  const { name, mobileNumber, department, designation, employeeId, primaryProject } = details || {};
  const normEmail = String(email).trim().toLowerCase();

  // ensure columns exist
  try { await queryRun(`ALTER TABLE users ADD COLUMN department TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN employee_id TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN mobile_number TEXT`); } catch (e) { /* already exists */ }
  try { await queryRun(`ALTER TABLE users ADD COLUMN designation TEXT`); } catch (e) { /* already exists */ }

  await queryRun(
    'UPDATE users SET name = COALESCE(?, name), mobile_number = ?, department = ?, designation = ?, employee_id = ? WHERE LOWER(email) = ?',
    [
      name !== undefined && name !== null && String(name).trim() ? String(name).trim() : null,
      mobileNumber || null,
      department || null,
      designation || null,
      employeeId || null,
      normEmail
    ]
  );

  // Synchronize updates with site_employees
  try {
    const nowIso = new Date().toISOString();
    const existingEmp = await queryGet(
      `SELECT id, employee_id FROM site_employees WHERE LOWER(user_email) = ? OR LOWER(email) = ? OR employee_id = ?`,
      [normEmail, normEmail, employeeId || '']
    );

    if (existingEmp) {
      await queryRun(
        `UPDATE site_employees
         SET name = COALESCE(?, name),
             department = COALESCE(?, department),
             designation = COALESCE(?, designation),
             phone = COALESCE(?, phone),
             employee_id = COALESCE(?, employee_id),
             updated_at = ?
         WHERE id = ?`,
        [name || null, department || null, designation || null, mobileNumber || null, employeeId || null, nowIso, existingEmp.id]
      );
      if (primaryProject) {
        const empId = employeeId || existingEmp.employee_id;
        await queryRun(
          `UPDATE site_project_allocations SET is_primary = 0 WHERE employee_id = ? AND status = 'active'`,
          [empId]
        );
        await queryRun(
          `INSERT INTO site_project_allocations (employee_id, project, role_at_site, is_primary, status, start_date, allocated_by, created_at, updated_at)
           VALUES (?, ?, ?, 1, 'active', ?, ?, ?, ?)`,
          [empId, primaryProject, designation || 'Staff', nowIso.split('T')[0], session?.email || 'admin', nowIso, nowIso]
        );
      }
    } else {
      const empId = employeeId || `EMP-${Date.now().toString().slice(-4)}`;
      await queryRun(
        `INSERT INTO site_employees (employee_id, user_email, name, designation, department, phone, email, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [empId, normEmail, name || normEmail.split('@')[0], designation || 'Staff', department || 'Operations', mobileNumber || '', normEmail, nowIso, nowIso]
      );
      if (primaryProject) {
        await queryRun(
          `INSERT INTO site_project_allocations (employee_id, project, role_at_site, is_primary, status, start_date, allocated_by, created_at, updated_at)
           VALUES (?, ?, ?, 1, 'active', ?, ?, ?, ?)`,
          [empId, primaryProject, designation || 'Staff', nowIso.split('T')[0], session?.email || 'admin', nowIso, nowIso]
        );
      }
    }
  } catch (syncErr) {
    console.warn('Sync site_employees update warning:', syncErr.message);
  }

  await logAudit(session.email, 'User Details Updated', email, 'Settings');
  return { ok: true };
}

export async function listLegacyHashUsers(session) {
  requireAdminConsole(session);
  return AuthService.getLegacyPasswordHashUsers();
}

export async function forcePasswordResetLegacy(targetEmail, session) {
  requireAdminConsole(session);
  const result = await AuthService.forcePasswordResetForLegacyUsers(targetEmail);
  await logAudit(session.email, 'Force Legacy Password Reset', targetEmail || 'All Legacy Users', 'Settings');
  return result;
}

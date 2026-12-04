import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardContent, Badge, Button, Input, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../ui/core';
import { Download, Plus, Loader2, Key, UserCheck, UserMinus, Shield, Search, Ban, Trash2 } from 'lucide-react';
import { cn } from '../../../app/lib/utils';
import SortableHeader from '../../ui/SortableHeader';
import { sortData } from '../../../app/lib/exportUtils';

export default function SettingsUsersTab({
  usersSearch, setUsersSearch,
  handleExportUsers,
  setTargetEmail, setNewUserName, setNewUserPassword, setNewUserRoles,
  newEmployeeId, setNewEmployeeId, newDepartment, setNewDepartment, newDesignation, setNewDesignation, newMobileNumber, setNewMobileNumber, newPrimaryProject, setNewPrimaryProject,
  editEmployeeId, setEditEmployeeId, editDepartment, setEditDepartment, editDesignation, setEditDesignation, editMobileNumber, setEditMobileNumber, editPrimaryProject, setEditPrimaryProject,
  projectList,
  editUserName, setEditUserName,
  setInviteResult, setInviteModalOpen,
  loading, filteredUsers,
  setEditAccessRoles, setEditUserPermissions, setEditModalTab, setAccessModalOpen,
  setResetPasswordVal, setResetPwdModalOpen,
  handleToggleUserActive, handleDeleteUser,
  newRoleName, setNewRoleName, handleAddCustomRole
}) {
  const [sortField, setSortField] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [selectedDept, setSelectedDept] = useState('');

  const departmentsList = useMemo(() => {
    const set = new Set([
      'Operations',
      'Site Operations',
      'Project Management',
      'Procurement',
      'Finance & Accounts',
      'Architecture & Design',
      'Quality & Safety',
      'MEP Engineering',
      'Billing & Estimation',
      'Human Resources & Admin'
    ]);
    if (Array.isArray(filteredUsers)) {
      filteredUsers.forEach(u => {
        if (u.department) set.add(u.department);
      });
    }
    return Array.from(set).sort();
  }, [filteredUsers]);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const processedUsers = useMemo(() => {
    let list = filteredUsers || [];
    if (selectedDept) {
      list = list.filter(u => String(u.department || '').toLowerCase() === selectedDept.toLowerCase());
    }
    return sortData(list, sortField, sortDir);
  }, [filteredUsers, selectedDept, sortField, sortDir]);

  const getRoleBadge = (role) => {
    const r = String(role).toLowerCase();
    let variantClass = "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
    if (r === 'director') variantClass = "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40";
    else if (r === 'admin') variantClass = "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40";
    else if (r === 'finance') variantClass = "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40";
    else if (r === 'procurement' || r === 'proc') variantClass = "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40";
    else if (r === 'accountant') variantClass = "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/40";
    else if (r === 'operations') variantClass = "bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40";

    return (
      <span key={role} className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border capitalize ${variantClass}`}>
        {role}
      </span>
    );
  };

  const getInitials = (name, email) => {
    if (name && name.trim()) {
      const parts = name.trim().split(' ');
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return parts[0].slice(0, 2).toUpperCase();
    }
    if (email) return email.slice(0, 2).toUpperCase();
    return 'U';
  };

  return (
    <div className="space-y-6">
      <Card className="bg-card border-border shadow-xs rounded-xl">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 border-b border-border bg-muted/20">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 max-w-xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search users by name, email, employee ID..."
                value={usersSearch}
                onChange={e => setUsersSearch(e.target.value)}
                className="pl-9 bg-background text-foreground border-input text-xs"
              />
            </div>
            <select
              value={selectedDept}
              onChange={e => setSelectedDept(e.target.value)}
              className="text-xs p-2 rounded-xl bg-background border border-input text-foreground font-medium shrink-0 cursor-pointer"
            >
              <option value="">All Departments</option>
              {departmentsList.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={handleExportUsers} className="text-xs text-foreground hover:bg-muted">
              <Download className="w-3.5 h-3.5" /> Export CSV
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setTargetEmail('');
                setNewUserName('');
                setNewUserPassword('ChangeMe123!');
                setNewEmployeeId('');
                setNewDepartment('Operations');
                if (setNewDesignation) setNewDesignation('');
                setNewMobileNumber('');
                if (setNewPrimaryProject) setNewPrimaryProject('');
                setNewUserRoles({ proc: false, finance: false, operations: true, accountant: false, director: false });
                setInviteResult(null);
                setInviteModalOpen(true);
              }}
              className="text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Invite User
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center items-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-amber-600 dark:text-primary" />
            </div>
          ) : (
            <Table id="tblUsers">
              <TableHeader>
                <TableRow className="border-b border-border bg-muted/40 hover:bg-transparent">
                  <SortableHeader field="name" label="User Details" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} />
                  <TableHead className="text-slate-700 dark:text-slate-300 text-[10px] font-bold uppercase">Access Roles</TableHead>
                  <SortableHeader field="active" label="Status" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} />
                  <SortableHeader field="lastLogin" label="Last Active" currentSortField={sortField} currentSortDir={sortDir} onSort={handleSort} />
                  <TableHead className="text-slate-700 dark:text-slate-300 text-[10px] font-bold uppercase text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {processedUsers.length > 0 ? (
                  processedUsers.map((u, idx) => {
                    const isUserActive = u.active !== false;
                    const statusBadge = u.locked ? (
                      <Badge variant="error">locked</Badge>
                    ) : isUserActive ? (
                      <Badge variant="success">active</Badge>
                    ) : (
                      <Badge variant="inactive">inactive</Badge>
                    );
                    const rs = u.roles || (u.role ? [u.role] : []);
                    const initials = getInitials(u.name, u.email);

                    return (
                      <TableRow key={u.email || idx} className="border-b border-border/70 hover:bg-muted/40 transition-colors">
                        <TableCell className="py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-800 dark:bg-slate-800 dark:text-primary border border-amber-200 dark:border-slate-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                              {initials}
                            </div>
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs text-slate-900 dark:text-slate-100">{u.name || '—'}</span>
                                {u.employee_id && (
                                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border">
                                    {u.employee_id}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">{u.email}</div>
                              {(u.designation || u.department) && (
                                <div className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                  {[u.designation, u.department].filter(Boolean).join(' • ')}
                                </div>
                              )}
                              {u.primary_project && (
                                <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                                  Site: <span className="text-foreground font-semibold">{u.primary_project}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="py-3.5">
                          <div className="flex gap-1 flex-wrap">
                            {rs.map(r => getRoleBadge(r))}
                          </div>
                        </TableCell>
                        <TableCell className="py-3.5">{statusBadge}</TableCell>
                        <TableCell className="py-3.5 text-xs">
                          {u.lastLogin ? (
                            <div className="space-y-0.5">
                              <div className="text-slate-800 dark:text-slate-200 font-semibold text-[11px]">{new Date(u.lastLogin).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}</div>
                              {(u.lastLoginIp || u.lastLoginDevice) && (
                                <div className="text-[10px] text-slate-500 font-mono tracking-tight leading-tight">
                                  {u.lastLoginIp && <div>IP: {u.lastLoginIp}</div>}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="italic text-[11px] text-slate-500">Never</span>
                          )}
                        </TableCell>
                        <TableCell className="py-3.5 text-right whitespace-nowrap space-x-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 px-2 font-medium"
                            title="Edit User Details"
                            onClick={() => {
                              setTargetEmail(u.email);
                              const updatedRoles = { proc: false, finance: false, operations: false, accountant: false, director: false };
                              const rs = Array.isArray(u.roles) 
                                ? u.roles 
                                : (typeof u.roles === 'string' ? u.roles.split(',') : []).map(r => r.trim()).filter(Boolean);
                              rs.forEach(role => { updatedRoles[role] = true; });
                              setEditAccessRoles(updatedRoles);
                              if (setEditUserName) setEditUserName(u.name || '');
                              setEditEmployeeId(u.employee_id || '');
                              setEditDepartment(u.department || '');
                              if (setEditDesignation) setEditDesignation(u.designation || '');
                              setEditMobileNumber(u.mobile_number || '');
                              if (setEditPrimaryProject) setEditPrimaryProject(u.primary_project || '');
                              if (setEditUserPermissions) setEditUserPermissions(u.permissions && typeof u.permissions === 'object' ? u.permissions : {});
                              if (setEditModalTab) setEditModalTab('profile');
                              setAccessModalOpen(true);
                            }}
                          >
                            <Shield className="w-3.5 h-3.5 mr-1" /> Edit User
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-amber-700 dark:text-primary hover:bg-amber-50 dark:hover:bg-gold/10 px-2 font-medium"
                            title="Reset Password"
                            onClick={() => {
                              setTargetEmail(u.email);
                              setResetPasswordVal('ChangeMe123!');
                              setResetPwdModalOpen(true);
                            }}
                          >
                            <Key className="w-3.5 h-3.5 mr-1" /> Reset
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={cn("h-7 text-xs px-2 font-medium", isUserActive ? "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" : "text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10")}
                            title={isUserActive ? "Deactivate User" : "Activate User"}
                            onClick={() => handleToggleUserActive(u.email, isUserActive)}
                          >
                            {isUserActive ? <Ban className="w-3.5 h-3.5 mr-1" /> : <UserCheck className="w-3.5 h-3.5 mr-1" />}
                            {isUserActive ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 px-2 font-medium"
                            title="Delete User"
                            onClick={() => handleDeleteUser(u.email)}
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-10 text-slate-500 text-xs">
                      No users found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add custom role card */}
      <Card className="bg-card border-border shadow-xs rounded-xl">
        <CardHeader className="p-5 border-b border-border bg-muted/20">
          <CardTitle className="text-xs font-bold text-amber-700 dark:text-primary tracking-wider uppercase">Add Custom Access Role</CardTitle>
        </CardHeader>
        <CardContent className="p-5">
          <div className="flex gap-3 items-end max-w-md">
            <div className="flex-1 space-y-1.5">
              <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">New Role Name</label>
              <Input
                placeholder="e.g. auditor, manager"
                value={newRoleName}
                onChange={e => setNewRoleName(e.target.value)}
                className="bg-background text-foreground border-input text-xs"
              />
            </div>
            <Button onClick={handleAddCustomRole} variant="primary" className="text-xs font-semibold">
              Add Role
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function hasSiteManagementRole(roles = []) {
  return (roles || []).some(role =>
    ['admin', 'director', 'hr', 'hr_admin', 'pm', 'project_manager', 'site_supervisor', 'operations']
      .includes(String(role || '').toLowerCase().trim())
  );
}

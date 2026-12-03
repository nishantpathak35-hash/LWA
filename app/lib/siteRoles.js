export function hasSiteManagementRole(roles = []) {
  return roles.some(role => ['admin', 'director', 'pm', 'project_manager', 'site_supervisor', 'operations'].includes(role));
}

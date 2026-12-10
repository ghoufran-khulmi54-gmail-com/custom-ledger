// app_metadata is verified by Supabase Auth. Never use user_metadata for roles.
export function getUserRole(user) {
  if (user?.app_metadata?.authorized !== true) return 'none';
  const role = user.app_metadata.role;
  // Existing authorized owners keep access during the explicit role migration.
  if (role == null || role === '') return 'admin';
  return ['admin', 'staff'].includes(role) ? role : 'none';
}

export function hasPermission(user, permission = 'write') {
  const role = getUserRole(user);
  if (permission === 'read' || permission === 'write') return role === 'admin' || role === 'staff';
  return role === 'admin' && ['delete', 'import', 'restore', 'settle', 'backup'].includes(permission);
}

export function normalizeUserRole(role) {
  if (role === 'OWNER' || role === 'ADMIN') return 'ADMIN';
  if (role === 'CHEF') return 'CHEF';
  if (role === 'WAITER') return 'WAITER';
  return role || 'STAFF';
}

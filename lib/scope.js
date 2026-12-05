const db = require('../database/db');

/**
 * Kendra ids a user may manage.
 * Returns null for admin (all kendras), otherwise an array of ids:
 * coordinator = kendras in their taluka or jilla, teacher = their own kendra.
 */
async function getScopedKendraIds(user) {
  if (user.role === 'admin') return null;
  if (user.role === 'teacher') return user.kendra_id ? [user.kendra_id] : [];
  if (user.role === 'coordinator') {
    const coordinator = await db.get('SELECT role, taluka, jilla FROM coordinators WHERE user_id = ? AND is_active = 1', [user.id]);
    if (!coordinator) return [];
    const rows = coordinator.role === 'taluka_sayojak'
      ? await db.all('SELECT id FROM kalika_kendras WHERE taluka = ? AND is_active = 1', [coordinator.taluka])
      : await db.all('SELECT id FROM kalika_kendras WHERE jilla = ? AND is_active = 1', [coordinator.jilla]);
    return rows.map(r => r.id);
  }
  return [];
}

/**
 * SQL condition restricting a kendra column to the given ids.
 * Returns an empty condition for null (admin) and FALSE when the list is empty.
 */
function kendraFilter(ids, column) {
  if (ids === null) return { sql: '', params: [] };
  if (ids.length === 0) return { sql: 'FALSE', params: [] };
  return { sql: `${column} IN (${ids.map(() => '?').join(', ')})`, params: ids };
}

module.exports = { getScopedKendraIds, kendraFilter };

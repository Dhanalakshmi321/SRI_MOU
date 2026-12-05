const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAdminOrCoordinator } = require('../middleware/auth');
const { getScopedKendraIds, kendraFilter } = require('../lib/scope');

router.use(ensureAuthenticated, ensureAdminOrCoordinator);

const ERROR_MESSAGES = {
  KENDRA_NOT_FOUND: 'Kendra not found',
  KENDRA_HAS_LOGIN: 'This kendra already has a teacher login',
  USERNAME_TAKEN: 'That login username is already in use',
  TEACHER_NOT_FOUND: 'Teacher login not found'
};

// GET / - Teacher logins for kendras in the user's scope
router.get('/', async (req, res) => {
  try {
    const scopeIds = await getScopedKendraIds(req.session.user);
    const scope = kendraFilter(scopeIds, 'k.id');
    const kendras = await db.all(`
      SELECT k.id, k.name, k.taluka, k.teacher_name, u.id AS login_id, u.username AS login_username
      FROM kalika_kendras k
      LEFT JOIN users u ON u.kendra_id = k.id AND u.role = 'teacher'
      WHERE k.is_active = 1 ${scope.sql ? 'AND ' + scope.sql : ''}
      ORDER BY k.taluka, k.name
    `, scope.params);
    res.render('teacher-logins/index', { kendras });
  } catch (err) {
    console.error('Teacher logins list error:', err.message);
    req.flash('error', 'Could not load teacher logins');
    res.redirect('/dashboard');
  }
});

// POST / - Create a teacher login for a kendra
router.post('/', async (req, res) => {
  try {
    const kendraId = Number(req.body.kendra_id);
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    if (!kendraId || !username || password.length < 6) {
      req.flash('error', 'Choose a kendra, enter a username and a password of at least 6 characters');
      return res.redirect('/teacher-logins');
    }

    const scopeIds = await getScopedKendraIds(req.session.user);
    if (scopeIds !== null && !scopeIds.includes(kendraId)) {
      req.flash('error', 'That kendra is outside your scope');
      return res.redirect('/teacher-logins');
    }

    await db.transaction(async tx => {
      const kendra = await tx.get('SELECT id, teacher_name FROM kalika_kendras WHERE id = ? AND is_active = 1', [kendraId]);
      if (!kendra) throw new Error('KENDRA_NOT_FOUND');
      const existing = await tx.get(`SELECT id FROM users WHERE kendra_id = ? AND role = 'teacher'`, [kendraId]);
      if (existing) throw new Error('KENDRA_HAS_LOGIN');
      const taken = await tx.get('SELECT id FROM users WHERE username = ?', [username]);
      if (taken) throw new Error('USERNAME_TAKEN');
      await tx.run(
        `INSERT INTO users (username, password, full_name, role, kendra_id) VALUES (?, ?, ?, 'teacher', ?)`,
        [username, bcrypt.hashSync(password, 10), kendra.teacher_name || username, kendraId]
      );
    });

    req.flash('success', 'Teacher login created for ' + username);
    res.redirect('/teacher-logins');
  } catch (err) {
    if (!ERROR_MESSAGES[err.message]) console.error('Create teacher login error:', err.message);
    req.flash('error', ERROR_MESSAGES[err.message] || 'Could not create teacher login');
    res.redirect('/teacher-logins');
  }
});

// POST /:id/reset-password - Set a new password for a teacher login in scope
router.post('/:id/reset-password', async (req, res) => {
  try {
    const password = req.body.password || '';
    if (password.length < 6) {
      req.flash('error', 'Password must be at least 6 characters');
      return res.redirect('/teacher-logins');
    }

    const teacher = await db.get(`SELECT id, kendra_id FROM users WHERE id = ? AND role = 'teacher'`, [req.params.id]);
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!teacher || (scopeIds !== null && !scopeIds.includes(teacher.kendra_id))) {
      throw new Error('TEACHER_NOT_FOUND');
    }

    await db.run('UPDATE users SET password = ? WHERE id = ?', [bcrypt.hashSync(password, 10), teacher.id]);
    req.flash('success', 'Teacher password updated');
    res.redirect('/teacher-logins');
  } catch (err) {
    if (!ERROR_MESSAGES[err.message]) console.error('Reset teacher password error:', err.message);
    req.flash('error', ERROR_MESSAGES[err.message] || 'Could not update password');
    res.redirect('/teacher-logins');
  }
});

module.exports = router;

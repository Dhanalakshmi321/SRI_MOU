const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAdmin, homePathFor } = require('../middleware/auth');

router.use(ensureAuthenticated);

// Coordinator records (including salaries) are not shown to teachers
router.use((req, res, next) => {
  if (req.session.user.role === 'teacher') {
    req.flash('error', 'Access denied. Coordinator details are not available to Teacher accounts.');
    return res.redirect(homePathFor('teacher'));
  }
  next();
});

// GET / - List all coordinators
router.get('/', async (req, res) => {
  try {
    const coordinators = await db.all(`
      SELECT c.*,
        (SELECT COUNT(*)::int FROM coordinator_salaries cs WHERE cs.coordinator_id = c.id AND cs.status = 'pending') AS pending_salaries
      FROM coordinators c
      ORDER BY c.role, c.taluka, c.name
    `, []);

    // Group by role
    const talukaSayojaks = coordinators.filter(c => c.role === 'taluka_sayojak');
    const jillaSayojaks = coordinators.filter(c => c.role === 'jilla_sayojak');

    res.render('coordinators/list', {
      talukaSayojaks,
      jillaSayojaks,
      coordinators
    });
  } catch (err) {
    console.error('Coordinators list error:', err.message);
    req.flash('error', 'Could not load coordinators');
    res.redirect('/dashboard');
  }
});

// GET /add - Add coordinator form
router.get('/add', ensureAdmin, async (req, res, next) => {
  try {
    // Get distinct talukas from kendras
    const talukas = await db.all('SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka', []);
    res.render('coordinators/form', { mode: 'add', coordinator: null, talukas });
  } catch (err) {
    next(err);
  }
});

// POST /add - Create coordinator (and their login, if a username is given)
router.post('/add', ensureAdmin, async (req, res) => {
  try {
    const { name, role, taluka, jilla, contact_number, upi_number } = req.body;
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    if (!name || !role) {
      req.flash('error', 'Name and Role are required');
      return res.redirect('/coordinators/add');
    }
    if (username && password.length < 6) {
      req.flash('error', 'Login password must be at least 6 characters');
      return res.redirect('/coordinators/add');
    }

    await db.transaction(async tx => {
      let userId = null;
      if (username) {
        const taken = await tx.get('SELECT id FROM users WHERE username = ?', [username]);
        if (taken) throw new Error('USERNAME_TAKEN');
        const user = await tx.get(
          'INSERT INTO users (username, password, full_name, role, kendra_id) VALUES (?, ?, ?, ?, NULL) RETURNING id',
          [username, bcrypt.hashSync(password, 10), name, 'coordinator']
        );
        userId = user.id;
      }
      await tx.run(`
        INSERT INTO coordinators (name, role, taluka, jilla, contact_number, upi_number, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [name, role, taluka || null, jilla || 'Yadgir', contact_number || '', upi_number || '', userId]);
    });

    req.flash('success', name + ' added as ' + (role === 'taluka_sayojak' ? 'Taluka Sayojak' : 'Jilla Sayojak') + (username ? ' (login: ' + username + ')' : ''));
    res.redirect('/coordinators');
  } catch (err) {
    console.error('Add coordinator error:', err.message);
    req.flash('error', err.message === 'USERNAME_TAKEN' ? 'That login username is already in use' : 'Could not add coordinator');
    res.redirect('/coordinators/add');
  }
});

// GET /:id/edit - Edit coordinator
router.get('/:id/edit', ensureAdmin, async (req, res) => {
  try {
    const coordinator = await db.get(`
      SELECT c.*, u.username AS login_username
      FROM coordinators c
      LEFT JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `, [req.params.id]);
    if (!coordinator) { req.flash('error', 'Coordinator not found'); return res.redirect('/coordinators'); }
    const talukas = await db.all('SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka', []);
    res.render('coordinators/form', { mode: 'edit', coordinator, talukas });
  } catch (err) {
    req.flash('error', 'Error loading coordinator');
    res.redirect('/coordinators');
  }
});

// POST /:id/edit - Update coordinator (and create/update their login)
router.post('/:id/edit', ensureAdmin, async (req, res) => {
  try {
    const { name, role, taluka, jilla, contact_number, upi_number } = req.body;
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    const now = "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')";

    if (password && password.length < 6) {
      req.flash('error', 'Login password must be at least 6 characters');
      return res.redirect('/coordinators/' + req.params.id + '/edit');
    }

    await db.transaction(async tx => {
      const coordinator = await tx.get('SELECT * FROM coordinators WHERE id = ?', [req.params.id]);
      if (!coordinator) throw new Error('NOT_FOUND');

      if (username) {
        const taken = await tx.get('SELECT id FROM users WHERE username = ? AND id <> ?', [username, coordinator.user_id || 0]);
        if (taken) throw new Error('USERNAME_TAKEN');
      }

      if (coordinator.user_id) {
        await tx.run(`
          UPDATE users SET username = ?, full_name = ?, updated_at = ${now}
          WHERE id = ?
        `, [username || (await tx.get('SELECT username FROM users WHERE id = ?', [coordinator.user_id])).username, name, coordinator.user_id]);
        if (password) {
          await tx.run('UPDATE users SET password = ? WHERE id = ?', [bcrypt.hashSync(password, 10), coordinator.user_id]);
        }
      } else if (username) {
        if (!password) throw new Error('PASSWORD_REQUIRED');
        const user = await tx.get(
          'INSERT INTO users (username, password, full_name, role, kendra_id) VALUES (?, ?, ?, ?, NULL) RETURNING id',
          [username, bcrypt.hashSync(password, 10), name, 'coordinator']
        );
        await tx.run('UPDATE coordinators SET user_id = ? WHERE id = ?', [user.id, coordinator.id]);
      }

      await tx.run(`
        UPDATE coordinators SET name=?, role=?, taluka=?, jilla=?, contact_number=?, upi_number=?, updated_at=${now}
        WHERE id=?
      `, [name, role, taluka || null, jilla || 'Yadgir', contact_number || '', upi_number || '', req.params.id]);
    });

    req.flash('success', 'Coordinator updated');
    res.redirect('/coordinators');
  } catch (err) {
    const messages = {
      USERNAME_TAKEN: 'That login username is already in use',
      PASSWORD_REQUIRED: 'Enter a password to create a login for this coordinator'
    };
    if (!messages[err.message]) console.error('Update coordinator error:', err.message);
    req.flash('error', messages[err.message] || 'Could not update coordinator');
    res.redirect('/coordinators/' + req.params.id + '/edit');
  }
});

// GET /salary - Coordinator salary listing (admin only; coordinators manage teacher salaries instead)
router.get('/salary', ensureAdmin, async (req, res) => {
  try {
    const month = parseInt(req.query.month) || (new Date().getMonth() + 1);
    const year = parseInt(req.query.year) || new Date().getFullYear();

    const salaries = (await db.all(`
      SELECT cs.*, c.name, c.role, c.taluka, c.jilla
      FROM coordinator_salaries cs
      JOIN coordinators c ON cs.coordinator_id = c.id
      WHERE cs.month = ? AND cs.year = ?
      ORDER BY c.role, c.taluka, c.name
    `, [month, year])).map(s => ({ ...s, amount: Number(s.amount) }));

    const coordinators = await db.all('SELECT * FROM coordinators WHERE is_active = 1 ORDER BY role, taluka', []);

    const summary = {
      totalPaid: salaries.filter(s => s.status === 'paid').reduce((sum, s) => sum + s.amount, 0),
      totalPending: salaries.filter(s => s.status === 'pending').reduce((sum, s) => sum + s.amount, 0),
      totalAmount: salaries.reduce((sum, s) => sum + s.amount, 0)
    };

    res.render('coordinators/salary', { salaries, coordinators, summary, filters: { month, year } });
  } catch (err) {
    console.error('Coordinator salary error:', err.message);
    req.flash('error', 'Could not load coordinator salaries');
    res.redirect('/coordinators');
  }
});

// POST /salary/add - Add coordinator salary
router.post('/salary/add', ensureAdmin, async (req, res) => {
  try {
    const { coordinator_id, month, year, amount, payment_mode, transaction_ref, status } = req.body;
    await db.run(`
      INSERT INTO coordinator_salaries (coordinator_id, month, year, amount, payment_mode, transaction_ref, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [coordinator_id, month, year, amount, payment_mode || null, transaction_ref || '', status || 'pending']);
    req.flash('success', 'Salary record added');
    res.redirect('/coordinators/salary?month=' + month + '&year=' + year);
  } catch (err) {
    req.flash('error', 'Could not add salary');
    res.redirect('/coordinators/salary');
  }
});

// POST /salary/:id/update-status - Update salary status
router.post('/salary/:id/update-status', ensureAdmin, async (req, res) => {
  try {
    const { status, signature_received } = req.body;
    await db.run(`
      UPDATE coordinator_salaries SET status=?, signature_received=?, payment_date=CASE WHEN ?='paid' THEN to_char(current_date, 'YYYY-MM-DD') ELSE payment_date END, updated_at=to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id=?
    `, [status, signature_received ? 1 : 0, status, req.params.id]);
    req.flash('success', 'Status updated');
    res.redirect('back');
  } catch (err) {
    req.flash('error', 'Could not update status');
    res.redirect('/coordinators/salary');
  }
});

module.exports = router;

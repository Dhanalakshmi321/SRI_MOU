const express = require('express');
const router = express.Router();
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

router.use(ensureAuthenticated);

// GET / - List all coordinators
router.get('/', (req, res) => {
  try {
    const coordinators = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM coordinator_salaries cs WHERE cs.coordinator_id = c.id AND cs.status = 'pending') AS pending_salaries
      FROM coordinators c
      ORDER BY c.role, c.taluka, c.name
    `).all();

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
router.get('/add', ensureAdmin, (req, res) => {
  // Get distinct talukas from kendras
  const talukas = db.prepare('SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka').all();
  res.render('coordinators/form', { mode: 'add', coordinator: null, talukas });
});

// POST /add - Create coordinator
router.post('/add', ensureAdmin, (req, res) => {
  try {
    const { name, role, taluka, jilla, contact_number, upi_number } = req.body;
    if (!name || !role) {
      req.flash('error', 'Name and Role are required');
      return res.redirect('/coordinators/add');
    }
    db.prepare(`
      INSERT INTO coordinators (name, role, taluka, jilla, contact_number, upi_number)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(name, role, taluka || null, jilla || 'Yadgir', contact_number || '', upi_number || '');

    req.flash('success', name + ' added as ' + (role === 'taluka_sayojak' ? 'Taluka Sayojak' : 'Jilla Sayojak'));
    res.redirect('/coordinators');
  } catch (err) {
    console.error('Add coordinator error:', err.message);
    req.flash('error', 'Could not add coordinator');
    res.redirect('/coordinators/add');
  }
});

// GET /:id/edit - Edit coordinator
router.get('/:id/edit', ensureAdmin, (req, res) => {
  try {
    const coordinator = db.prepare('SELECT * FROM coordinators WHERE id = ?').get(req.params.id);
    if (!coordinator) { req.flash('error', 'Coordinator not found'); return res.redirect('/coordinators'); }
    const talukas = db.prepare('SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka').all();
    res.render('coordinators/form', { mode: 'edit', coordinator, talukas });
  } catch (err) {
    req.flash('error', 'Error loading coordinator');
    res.redirect('/coordinators');
  }
});

// POST /:id/edit - Update coordinator
router.post('/:id/edit', ensureAdmin, (req, res) => {
  try {
    const { name, role, taluka, jilla, contact_number, upi_number } = req.body;
    db.prepare(`
      UPDATE coordinators SET name=?, role=?, taluka=?, jilla=?, contact_number=?, upi_number=?, updated_at=datetime('now')
      WHERE id=?
    `).run(name, role, taluka || null, jilla || 'Yadgir', contact_number || '', upi_number || '', req.params.id);
    req.flash('success', 'Coordinator updated');
    res.redirect('/coordinators');
  } catch (err) {
    req.flash('error', 'Could not update coordinator');
    res.redirect('/coordinators');
  }
});

// GET /salary - Coordinator salary listing
router.get('/salary', (req, res) => {
  try {
    const month = parseInt(req.query.month) || (new Date().getMonth() + 1);
    const year = parseInt(req.query.year) || new Date().getFullYear();

    const salaries = db.prepare(`
      SELECT cs.*, c.name, c.role, c.taluka, c.jilla
      FROM coordinator_salaries cs
      JOIN coordinators c ON cs.coordinator_id = c.id
      WHERE cs.month = ? AND cs.year = ?
      ORDER BY c.role, c.taluka, c.name
    `).all(month, year);

    const coordinators = db.prepare('SELECT * FROM coordinators WHERE is_active = 1 ORDER BY role, taluka').all();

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
router.post('/salary/add', ensureAdmin, (req, res) => {
  try {
    const { coordinator_id, month, year, amount, payment_mode, transaction_ref, status } = req.body;
    db.prepare(`
      INSERT INTO coordinator_salaries (coordinator_id, month, year, amount, payment_mode, transaction_ref, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(coordinator_id, month, year, amount, payment_mode || null, transaction_ref || '', status || 'pending');
    req.flash('success', 'Salary record added');
    res.redirect('/coordinators/salary?month=' + month + '&year=' + year);
  } catch (err) {
    req.flash('error', 'Could not add salary');
    res.redirect('/coordinators/salary');
  }
});

// POST /salary/:id/update-status - Update salary status
router.post('/salary/:id/update-status', ensureAdmin, (req, res) => {
  try {
    const { status, signature_received } = req.body;
    db.prepare(`
      UPDATE coordinator_salaries SET status=?, signature_received=?, payment_date=CASE WHEN ?='paid' THEN date('now') ELSE payment_date END, updated_at=datetime('now')
      WHERE id=?
    `).run(status, signature_received ? 1 : 0, status, req.params.id);
    req.flash('success', 'Status updated');
    res.redirect('back');
  } catch (err) {
    req.flash('error', 'Could not update status');
    res.redirect('/coordinators/salary');
  }
});

module.exports = router;

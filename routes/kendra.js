/**
 * Kalika Kendra Management Routes
 * SRI MOURYA RURAL EDUCATION TRUST
 *
 * Manages rural education centers (Kalika Kendras) in Karnataka, India.
 * All routes require authentication; admin-only routes are marked.
 */

const express = require('express');
const router = express.Router();
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

// All routes require authentication
router.use(ensureAuthenticated);

// ---------------------------------------------------------------------------
// GET / — List all kendras with search and filter support
// ---------------------------------------------------------------------------
router.get('/', (req, res) => {
  try {
    const { search, taluka, jilla, active } = req.query;

    let whereClauses = [];
    let params = {};

    // Search filter — matches name, gram, teacher_name, or contact_number
    if (search && search.trim()) {
      whereClauses.push(
        `(k.name LIKE @search OR k.gram LIKE @search OR k.teacher_name LIKE @search OR k.contact_number LIKE @search)`
      );
      params.search = `%${search.trim()}%`;
    }

    // Taluka filter
    if (taluka && taluka.trim()) {
      whereClauses.push('k.taluka = @taluka');
      params.taluka = taluka.trim();
    }

    // Jilla (district) filter
    if (jilla && jilla.trim()) {
      whereClauses.push('k.jilla = @jilla');
      params.jilla = jilla.trim();
    }

    // Active status filter
    if (active !== undefined && active !== '') {
      whereClauses.push('k.is_active = @active');
      params.active = parseInt(active, 10);
    }

    const whereSQL = whereClauses.length > 0
      ? 'WHERE ' + whereClauses.join(' AND ')
      : '';

    const kendras = db.prepare(`
      SELECT
        k.id,
        k.name,
        k.gram,
        k.taluka,
        k.jilla,
        k.teacher_name,
        k.contact_number,
        k.is_active,
        COUNT(s.id) AS student_count
      FROM kalika_kendras k
      LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
      ${whereSQL}
      GROUP BY k.id
      ORDER BY k.name ASC
    `).all(params);

    // Fetch distinct talukas and jillas for filter dropdowns
    const talukas = db.prepare(
      'SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka'
    ).all();

    const jillas = db.prepare(
      'SELECT DISTINCT jilla FROM kalika_kendras ORDER BY jilla'
    ).all();

    res.render('kendra/list', {
      kendras,
      talukas,
      jillas,
      filters: { search: search || '', taluka: taluka || '', jilla: jilla || '', active: active || '' }
    });
  } catch (err) {
    console.error('Error listing kendras:', err);
    req.flash('error', 'Failed to load Kalika Kendras.');
    res.redirect('/dashboard');
  }
});

// ---------------------------------------------------------------------------
// GET /add — Show form to add a new kendra (admin only)
// ---------------------------------------------------------------------------
router.get('/add', ensureAdmin, (req, res) => {
  res.render('kendra/form', {
    kendra: {
      id: null,
      name: '',
      gram: '',
      taluka: '',
      jilla: '',
      state: 'Karnataka',
      contact_number: '',
      teacher_name: '',
      teacher_contact: '',
      upi_number: '',
      bank_name: '',
      account_holder: ''
    },
    mode: 'add'
  });
});

// ---------------------------------------------------------------------------
// POST /add — Create a new kendra (admin only)
// ---------------------------------------------------------------------------
router.post('/add', ensureAdmin, (req, res) => {
  try {
    const {
      name, gram, taluka, jilla, state,
      contact_number, teacher_name, teacher_contact,
      upi_number, bank_name, account_holder
    } = req.body;

    // Validate required fields
    const errors = [];
    if (!name || !name.trim()) errors.push('Kendra name is required.');
    if (!gram || !gram.trim()) errors.push('Gram (village) is required.');
    if (!taluka || !taluka.trim()) errors.push('Taluka is required.');
    if (!jilla || !jilla.trim()) errors.push('Jilla (district) is required.');

    if (errors.length > 0) {
      req.flash('error', errors.join(' '));
      return res.render('kendra/form', {
        kendra: req.body,
        mode: 'add'
      });
    }

    db.prepare(`
      INSERT INTO kalika_kendras
        (name, gram, taluka, jilla, state,
         contact_number, teacher_name, teacher_contact,
         upi_number, bank_name, account_holder, is_active)
      VALUES
        (@name, @gram, @taluka, @jilla, @state,
         @contact_number, @teacher_name, @teacher_contact,
         @upi_number, @bank_name, @account_holder, 1)
    `).run({
      name: name.trim(),
      gram: gram.trim(),
      taluka: taluka.trim(),
      jilla: jilla.trim(),
      state: (state && state.trim()) || 'Karnataka',
      contact_number: (contact_number && contact_number.trim()) || null,
      teacher_name: (teacher_name && teacher_name.trim()) || null,
      teacher_contact: (teacher_contact && teacher_contact.trim()) || null,
      upi_number: (upi_number && upi_number.trim()) || null,
      bank_name: (bank_name && bank_name.trim()) || null,
      account_holder: (account_holder && account_holder.trim()) || null
    });

    req.flash('success', 'Kalika Kendra created successfully.');
    res.redirect('/kendra');
  } catch (err) {
    console.error('Error creating kendra:', err);
    req.flash('error', 'Failed to create Kalika Kendra.');
    res.render('kendra/form', {
      kendra: req.body,
      mode: 'add'
    });
  }
});

// ---------------------------------------------------------------------------
// GET /:id — View single kendra with students, photos, salary, expenses
// ---------------------------------------------------------------------------
router.get('/:id', (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    // Full kendra info
    const kendra = db.prepare(
      'SELECT * FROM kalika_kendras WHERE id = ?'
    ).get(kendraId);

    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    // List of active students in this kendra
    const students = db.prepare(`
      SELECT id, name, father_name, class, age, gender, enrollment_date, is_active
      FROM students
      WHERE kendra_id = ?
      ORDER BY is_active DESC, name ASC
    `).all(kendraId);

    // Recent photos (last 30 days)
    const recentPhotos = db.prepare(`
      SELECT id, photo_path, caption, photo_date, uploaded_by, created_at
      FROM kendra_photos
      WHERE kendra_id = ?
        AND created_at >= datetime('now', '-30 days')
      ORDER BY created_at DESC
    `).all(kendraId);

    // Salary payment history (most recent first)
    const salaryHistory = db.prepare(`
      SELECT id, teacher_name, month, year, amount,
             payment_date, payment_mode, transaction_ref,
             status, signature_received
      FROM salary_payments
      WHERE kendra_id = ?
      ORDER BY year DESC, month DESC
    `).all(kendraId);

    // Monthly expense summary — aggregated by month/year and category
    const expenseSummary = db.prepare(`
      SELECT
        CAST(strftime('%m', date) AS INTEGER) AS month,
        CAST(strftime('%Y', date) AS INTEGER) AS year,
        category,
        SUM(amount) AS total_amount,
        COUNT(*) AS transaction_count
      FROM expenses
      WHERE kendra_id = ?
      GROUP BY year, month, category
      ORDER BY year DESC, month DESC, category ASC
    `).all(kendraId);

    res.render('kendra/view', {
      kendra,
      students,
      photos: recentPhotos,
      salaries: salaryHistory,
      expenses: expenseSummary
    });
  } catch (err) {
    console.error('Error viewing kendra:', err);
    req.flash('error', 'Failed to load Kendra details.');
    res.redirect('/kendra');
  }
});

// ---------------------------------------------------------------------------
// GET /:id/edit — Show edit form for a kendra (admin only)
// ---------------------------------------------------------------------------
router.get('/:id/edit', ensureAdmin, (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    const kendra = db.prepare(
      'SELECT * FROM kalika_kendras WHERE id = ?'
    ).get(kendraId);

    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    res.render('kendra/form', {
      kendra,
      mode: 'edit'
    });
  } catch (err) {
    console.error('Error loading kendra edit form:', err);
    req.flash('error', 'Failed to load edit form.');
    res.redirect('/kendra');
  }
});

// ---------------------------------------------------------------------------
// POST /:id/edit — Update a kendra (admin only)
// ---------------------------------------------------------------------------
router.post('/:id/edit', ensureAdmin, (req, res) => {
  const kendraId = parseInt(req.params.id, 10);
  if (isNaN(kendraId)) {
    req.flash('error', 'Invalid Kendra ID.');
    return res.redirect('/kendra');
  }

  try {
    const {
      name, gram, taluka, jilla, state,
      contact_number, teacher_name, teacher_contact,
      upi_number, bank_name, account_holder
    } = req.body;

    // Validate required fields
    const errors = [];
    if (!name || !name.trim()) errors.push('Kendra name is required.');
    if (!gram || !gram.trim()) errors.push('Gram (village) is required.');
    if (!taluka || !taluka.trim()) errors.push('Taluka is required.');
    if (!jilla || !jilla.trim()) errors.push('Jilla (district) is required.');

    if (errors.length > 0) {
      req.flash('error', errors.join(' '));
      return res.render('kendra/form', {
        kendra: { id: kendraId, ...req.body },
        mode: 'edit'
      });
    }

    const result = db.prepare(`
      UPDATE kalika_kendras SET
        name            = @name,
        gram            = @gram,
        taluka          = @taluka,
        jilla           = @jilla,
        state           = @state,
        contact_number  = @contact_number,
        teacher_name    = @teacher_name,
        teacher_contact = @teacher_contact,
        upi_number      = @upi_number,
        bank_name       = @bank_name,
        account_holder  = @account_holder,
        updated_at      = datetime('now')
      WHERE id = @id
    `).run({
      id: kendraId,
      name: name.trim(),
      gram: gram.trim(),
      taluka: taluka.trim(),
      jilla: jilla.trim(),
      state: (state && state.trim()) || 'Karnataka',
      contact_number: (contact_number && contact_number.trim()) || null,
      teacher_name: (teacher_name && teacher_name.trim()) || null,
      teacher_contact: (teacher_contact && teacher_contact.trim()) || null,
      upi_number: (upi_number && upi_number.trim()) || null,
      bank_name: (bank_name && bank_name.trim()) || null,
      account_holder: (account_holder && account_holder.trim()) || null
    });

    if (result.changes === 0) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    req.flash('success', 'Kalika Kendra updated successfully.');
    res.redirect(`/kendra/${kendraId}`);
  } catch (err) {
    console.error('Error updating kendra:', err);
    req.flash('error', 'Failed to update Kalika Kendra.');
    res.render('kendra/form', {
      kendra: { id: kendraId, ...req.body },
      mode: 'edit'
    });
  }
});

// ---------------------------------------------------------------------------
// POST /:id/toggle-active — Toggle active/inactive status (admin only)
// ---------------------------------------------------------------------------
router.post('/:id/toggle-active', ensureAdmin, (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    const kendra = db.prepare(
      'SELECT id, name, is_active FROM kalika_kendras WHERE id = ?'
    ).get(kendraId);

    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    const newStatus = kendra.is_active ? 0 : 1;

    db.prepare(`
      UPDATE kalika_kendras
      SET is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(newStatus, kendraId);

    const statusLabel = newStatus ? 'activated' : 'deactivated';
    req.flash('success', `${kendra.name} has been ${statusLabel}.`);
    res.redirect('/kendra');
  } catch (err) {
    console.error('Error toggling kendra status:', err);
    req.flash('error', 'Failed to update Kendra status.');
    res.redirect('/kendra');
  }
});

// ---------------------------------------------------------------------------
// GET /:id/report/:month/:year — Monthly report data as JSON (for AJAX)
// ---------------------------------------------------------------------------
router.get('/:id/report/:month/:year', (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    const month = parseInt(req.params.month, 10);
    const year = parseInt(req.params.year, 10);

    // Validate parameters
    if (isNaN(kendraId) || isNaN(month) || isNaN(year)) {
      return res.status(400).json({ error: 'Invalid parameters.' });
    }
    if (month < 1 || month > 12) {
      return res.status(400).json({ error: 'Month must be between 1 and 12.' });
    }

    // Kendra details
    const kendra = db.prepare(
      'SELECT * FROM kalika_kendras WHERE id = ?'
    ).get(kendraId);

    if (!kendra) {
      return res.status(404).json({ error: 'Kalika Kendra not found.' });
    }

    // Student count (active at the time)
    const studentStats = db.prepare(`
      SELECT
        COUNT(*) AS total_students,
        SUM(CASE WHEN gender = 'male' THEN 1 ELSE 0 END) AS male_count,
        SUM(CASE WHEN gender = 'female' THEN 1 ELSE 0 END) AS female_count
      FROM students
      WHERE kendra_id = ? AND is_active = 1
    `).get(kendraId);

    // Student performance for the given month/year
    const performance = db.prepare(`
      SELECT
        sp.student_id,
        s.name AS student_name,
        s.class,
        sp.test_score,
        sp.max_score,
        sp.grade,
        sp.attendance_days,
        sp.total_days,
        sp.topics_covered,
        sp.remarks
      FROM student_performance sp
      JOIN students s ON s.id = sp.student_id
      WHERE sp.kendra_id = ? AND sp.month = ? AND sp.year = ?
      ORDER BY s.name ASC
    `).all(kendraId, month, year);

    // Expenses for the month
    // Build date range: YYYY-MM-01 to YYYY-MM-31 (SQLite handles end-of-month)
    const monthStr = String(month).padStart(2, '0');
    const datePrefix = `${year}-${monthStr}`;

    const expenses = db.prepare(`
      SELECT
        category,
        SUM(amount) AS total_amount,
        COUNT(*) AS transaction_count
      FROM expenses
      WHERE kendra_id = ?
        AND date LIKE ?
      GROUP BY category
      ORDER BY category ASC
    `).all(kendraId, `${datePrefix}%`);

    const totalExpense = expenses.reduce((sum, e) => sum + e.total_amount, 0);

    // Salary payment for the month
    const salary = db.prepare(`
      SELECT teacher_name, amount, payment_date, payment_mode,
             transaction_ref, status, signature_received
      FROM salary_payments
      WHERE kendra_id = ? AND month = ? AND year = ?
    `).all(kendraId, month, year);

    // Photos uploaded during the month
    const photos = db.prepare(`
      SELECT id, photo_path, caption, photo_date, uploaded_by
      FROM kendra_photos
      WHERE kendra_id = ?
        AND created_at LIKE ?
      ORDER BY created_at DESC
    `).all(kendraId, `${datePrefix}%`);

    // Attendance summary from performance data
    let attendanceSummary = null;
    if (performance.length > 0) {
      const totalAttendanceDays = performance.reduce(
        (sum, p) => sum + (p.attendance_days || 0), 0
      );
      const totalPossibleDays = performance.reduce(
        (sum, p) => sum + (p.total_days || 0), 0
      );
      attendanceSummary = {
        average_attendance_days: Math.round(totalAttendanceDays / performance.length),
        total_possible_days: performance[0].total_days || 0,
        attendance_percentage: totalPossibleDays > 0
          ? Math.round((totalAttendanceDays / totalPossibleDays) * 100)
          : 0
      };
    }

    res.json({
      kendra: {
        id: kendra.id,
        name: kendra.name,
        gram: kendra.gram,
        taluka: kendra.taluka,
        jilla: kendra.jilla,
        teacher_name: kendra.teacher_name
      },
      month,
      year,
      studentStats,
      performance,
      attendanceSummary,
      expenses,
      totalExpense,
      salary,
      photos: photos.length,
      photoList: photos
    });
  } catch (err) {
    console.error('Error generating kendra report:', err);
    res.status(500).json({ error: 'Failed to generate report.' });
  }
});

module.exports = router;

/**
 * Kalika Kendra Management Routes
 * SRI MOURYA RURAL EDUCATION TRUST
 *
 * Manages rural education centers (Kalika Kendras) in Karnataka, India.
 * All routes require authentication; admin-only routes are marked.
 */

const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAdmin, ensureReportAccess, ensureAdminOrCoordinator } = require('../middleware/auth');

// All routes require authentication
router.use(ensureAuthenticated);

// ---------------------------------------------------------------------------
// GET / — List all kendras with search and filter support
// ---------------------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { search, taluka, jilla, active } = req.query;

    let whereClauses = [];
    let params = [];

    // Search filter — matches name, gram, teacher_name, or contact_number
    if (search && search.trim()) {
      whereClauses.push(
        `(k.name ILIKE ? OR k.gram ILIKE ? OR k.teacher_name ILIKE ? OR k.contact_number ILIKE ?)`
      );
      const pattern = `%${search.trim()}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    // Taluka filter
    if (taluka && taluka.trim()) {
      whereClauses.push('k.taluka = ?');
      params.push(taluka.trim());
    }

    // Jilla (district) filter
    if (jilla && jilla.trim()) {
      whereClauses.push('k.jilla = ?');
      params.push(jilla.trim());
    }

    // Active status filter
    if (active !== undefined && active !== '') {
      whereClauses.push('k.is_active = ?');
      params.push(parseInt(active, 10));
    }

    const whereSQL = whereClauses.length > 0
      ? 'WHERE ' + whereClauses.join(' AND ')
      : '';

    const kendras = await db.all(`
      SELECT
        k.id,
        k.name,
        k.gram,
        k.taluka,
        k.jilla,
        k.teacher_name,
        k.contact_number,
        k.is_active,
        COUNT(s.id)::int AS student_count
      FROM kalika_kendras k
      LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
      ${whereSQL}
      GROUP BY k.id
      ORDER BY k.name ASC
    `, params);

    // Fetch distinct talukas and jillas for filter dropdowns
    const talukas = await db.all(
      'SELECT DISTINCT taluka FROM kalika_kendras ORDER BY taluka'
    );

    const jillas = await db.all(
      'SELECT DISTINCT jilla FROM kalika_kendras ORDER BY jilla'
    );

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
// GET /add — Show form to add a new kendra (admin or coordinator)
// ---------------------------------------------------------------------------
// A coordinator can only create kendras inside their own taluka / jilla.
async function coordinatorLocks(user) {
  if (user.role !== 'coordinator') return {};
  const coordinator = await db.get('SELECT taluka, jilla FROM coordinators WHERE user_id = ? AND is_active = 1', [user.id]);
  return coordinator ? { taluka: coordinator.taluka || '', jilla: coordinator.jilla || '' } : null;
}

router.get('/add', ensureAdminOrCoordinator, async (req, res) => {
  const locks = await coordinatorLocks(req.session.user);
  if (!locks) {
    req.flash('error', 'Your account is not linked to a coordinator profile.');
    return res.redirect('/kendra');
  }
  res.render('kendra/form', {
    kendra: {
      id: null,
      name: '',
      gram: '',
      taluka: locks.taluka || '',
      jilla: locks.jilla || '',
      state: 'Karnataka',
      contact_number: '',
      teacher_name: '',
      teacher_contact: '',
      upi_number: '',
      bank_name: '',
      account_holder: ''
    },
    locks,
    mode: 'add'
  });
});

// ---------------------------------------------------------------------------
// POST /add — Create a new kendra (admin or coordinator)
// ---------------------------------------------------------------------------
router.post('/add', ensureAdminOrCoordinator, async (req, res) => {
  const locks = await coordinatorLocks(req.session.user);
  if (!locks) {
    req.flash('error', 'Your account is not linked to a coordinator profile.');
    return res.redirect('/kendra');
  }
  if (locks.taluka) req.body.taluka = locks.taluka;
  if (locks.jilla) req.body.jilla = locks.jilla;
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
        locks,
        mode: 'add'
      });
    }

    await db.run(`
      INSERT INTO kalika_kendras
        (name, gram, taluka, jilla, state,
         contact_number, teacher_name, teacher_contact,
         upi_number, bank_name, account_holder, is_active)
      VALUES
        (?, ?, ?, ?, ?,
         ?, ?, ?,
         ?, ?, ?, 1)
    `, [
      name.trim(),
      gram.trim(),
      taluka.trim(),
      jilla.trim(),
      (state && state.trim()) || 'Karnataka',
      (contact_number && contact_number.trim()) || null,
      (teacher_name && teacher_name.trim()) || null,
      (teacher_contact && teacher_contact.trim()) || null,
      (upi_number && upi_number.trim()) || null,
      (bank_name && bank_name.trim()) || null,
      (account_holder && account_holder.trim()) || null
    ]);

    req.flash('success', 'Kalika Kendra created successfully.');
    res.redirect('/kendra');
  } catch (err) {
    console.error('Error creating kendra:', err);
    req.flash('error', 'Failed to create Kalika Kendra.');
    res.render('kendra/form', {
      kendra: req.body,
      locks,
      mode: 'add'
    });
  }
});

// ---------------------------------------------------------------------------
// GET /:id — View single kendra with students, photos, salary, expenses
// ---------------------------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    // Full kendra info
    const kendra = await db.get(
      'SELECT * FROM kalika_kendras WHERE id = ?',
      [kendraId]
    );

    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    // List of active students in this kendra
    const students = await db.all(`
      SELECT id, name, father_name, class, age, gender, enrollment_date, is_active
      FROM students
      WHERE kendra_id = ?
      ORDER BY is_active DESC, name ASC
    `, [kendraId]);

    // Recent photos (last 30 days)
    const recentPhotos = await db.all(`
      SELECT id, photo_path, caption, photo_date, uploaded_by, created_at
      FROM kendra_photos
      WHERE kendra_id = ?
        AND created_at >= to_char((now() AT TIME ZONE 'UTC') - interval '30 days', 'YYYY-MM-DD HH24:MI:SS')
      ORDER BY created_at DESC
    `, [kendraId]);

    // Salary payment history (most recent first)
    const salaryHistory = await db.all(`
      SELECT id, teacher_name, month, year, amount,
             payment_date, payment_mode, transaction_ref,
             status, signature_received
      FROM salary_payments
      WHERE kendra_id = ?
      ORDER BY year DESC, month DESC
    `, [kendraId]);

    // Monthly expense summary — aggregated by month/year and category
    const expenseSummary = await db.all(`
      SELECT
        CAST(substr(date, 6, 2) AS INTEGER) AS month,
        CAST(substr(date, 1, 4) AS INTEGER) AS year,
        category,
        COALESCE(SUM(amount), 0)::float8 AS total_amount,
        COUNT(*)::int AS transaction_count
      FROM expenses
      WHERE kendra_id = ?
      GROUP BY CAST(substr(date, 1, 4) AS INTEGER), CAST(substr(date, 6, 2) AS INTEGER), category
      ORDER BY year DESC, month DESC, category ASC
    `, [kendraId]);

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
router.get('/:id/edit', ensureAdmin, async (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    const kendra = await db.get(
      'SELECT * FROM kalika_kendras WHERE id = ?',
      [kendraId]
    );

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
router.post('/:id/edit', ensureAdmin, async (req, res) => {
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

    const result = await db.run(`
      UPDATE kalika_kendras SET
        name            = ?,
        gram            = ?,
        taluka          = ?,
        jilla           = ?,
        state           = ?,
        contact_number  = ?,
        teacher_name    = ?,
        teacher_contact = ?,
        upi_number      = ?,
        bank_name       = ?,
        account_holder  = ?,
        updated_at      = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      name.trim(),
      gram.trim(),
      taluka.trim(),
      jilla.trim(),
      (state && state.trim()) || 'Karnataka',
      (contact_number && contact_number.trim()) || null,
      (teacher_name && teacher_name.trim()) || null,
      (teacher_contact && teacher_contact.trim()) || null,
      (upi_number && upi_number.trim()) || null,
      (bank_name && bank_name.trim()) || null,
      (account_holder && account_holder.trim()) || null,
      kendraId
    ]);

    if (result.rowCount === 0) {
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
router.post('/:id/toggle-active', ensureAdmin, async (req, res) => {
  try {
    const kendraId = parseInt(req.params.id, 10);
    if (isNaN(kendraId)) {
      req.flash('error', 'Invalid Kendra ID.');
      return res.redirect('/kendra');
    }

    const kendra = await db.get(
      'SELECT id, name, is_active FROM kalika_kendras WHERE id = ?',
      [kendraId]
    );

    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    const newStatus = kendra.is_active ? 0 : 1;

    await db.run(`
      UPDATE kalika_kendras
      SET is_active = ?, updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [newStatus, kendraId]);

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
// POST /:id/delete — Permanently delete a kendra and its linked records (admin only)
// ---------------------------------------------------------------------------
router.post('/:id/delete', ensureAdmin, async (req, res) => {
  const kendraId = Number(req.params.id);
  if (!Number.isSafeInteger(kendraId) || kendraId < 1) {
    req.flash('error', 'Invalid Kendra ID.');
    return res.redirect('/kendra');
  }

  try {
    const deletedKendra = await db.transaction(async tx => {
      const kendra = await tx.get(
        'SELECT id, name FROM kalika_kendras WHERE id = ?',
        [kendraId]
      );
      if (!kendra) return null;

      const teachers = await tx.all(
        `SELECT id FROM users WHERE kendra_id = ? AND role = 'teacher'`,
        [kendraId]
      );
      if (teachers.length) {
        const teacherIds = teachers.map(teacher => String(teacher.id));
        const sessionStore = await tx.get(
          "SELECT to_regclass('public.session') AS table_name"
        );
        if (sessionStore && sessionStore.table_name) {
          await tx.run(
            `DELETE FROM public.session WHERE sess->'user'->>'id' = ANY(?)`,
            [teacherIds]
          );
        }
        await tx.run(
          `DELETE FROM users WHERE kendra_id = ? AND role = 'teacher'`,
          [kendraId]
        );
      }

      await tx.run('DELETE FROM kalika_kendras WHERE id = ?', [kendraId]);
      return { name: kendra.name, teacherCount: teachers.length };
    });

    if (!deletedKendra) {
      req.flash('error', 'Kalika Kendra not found.');
      return res.redirect('/kendra');
    }

    req.flash(
      'success',
      `${deletedKendra.name} was deleted. Related records were removed or detached, and ${deletedKendra.teacherCount} teacher login(s) were removed.`
    );
    res.redirect('/kendra');
  } catch (err) {
    console.error('Error deleting Kendra:', err);
    req.flash('error', 'Failed to delete Kalika Kendra and its linked records.');
    res.redirect('/kendra');
  }
});

// ---------------------------------------------------------------------------
// GET /:id/report/:month/:year — Monthly report data as JSON (for AJAX)
// ---------------------------------------------------------------------------
router.get('/:id/report/:month/:year', ensureReportAccess, async (req, res) => {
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
    const kendra = await db.get(
      'SELECT * FROM kalika_kendras WHERE id = ?',
      [kendraId]
    );

    if (!kendra) {
      return res.status(404).json({ error: 'Kalika Kendra not found.' });
    }

    // Student count (active at the time)
    const studentStats = await db.get(`
      SELECT
        COUNT(*)::int AS total_students,
        SUM(CASE WHEN gender = 'male' THEN 1 ELSE 0 END)::int AS male_count,
        SUM(CASE WHEN gender = 'female' THEN 1 ELSE 0 END)::int AS female_count
      FROM students
      WHERE kendra_id = ? AND is_active = 1
    `, [kendraId]);

    // Student performance for the given month/year
    const performance = await db.all(`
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
    `, [kendraId, month, year]);

    // Expenses for the month
    // Build date range: YYYY-MM-01 to YYYY-MM-31 (SQLite handles end-of-month)
    const monthStr = String(month).padStart(2, '0');
    const datePrefix = `${year}-${monthStr}`;

    const expenses = await db.all(`
      SELECT
        category,
        COALESCE(SUM(amount), 0)::float8 AS total_amount,
        COUNT(*)::int AS transaction_count
      FROM expenses
      WHERE kendra_id = ?
        AND date LIKE ?
      GROUP BY category
      ORDER BY category ASC
    `, [kendraId, `${datePrefix}%`]);

    const totalExpense = expenses.reduce((sum, e) => sum + e.total_amount, 0);

    // Salary payment for the month
    const salary = await db.all(`
      SELECT teacher_name, amount, payment_date, payment_mode,
             transaction_ref, status, signature_received
      FROM salary_payments
      WHERE kendra_id = ? AND month = ? AND year = ?
    `, [kendraId, month, year]);

    // Photos uploaded during the month
    const photos = await db.all(`
      SELECT id, photo_path, caption, photo_date, uploaded_by
      FROM kendra_photos
      WHERE kendra_id = ?
        AND created_at LIKE ?
      ORDER BY created_at DESC
    `, [kendraId, `${datePrefix}%`]);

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

const express = require('express');
const router = express.Router();
const db = require('../database/setup');
const { ensureAuthenticated } = require('../middleware/auth');

// All dashboard routes require authentication
router.use(ensureAuthenticated);

// GET /dashboard - render main dashboard with stats
router.get('/', (req, res) => {
  try {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const monthStart = `${year}-${month}-01`;
    const nextMonth = now.getMonth() + 1 === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(now.getMonth() + 2).padStart(2, '0')}-01`;

    // Total active kendras count
    const totalKendras = db.prepare(
      'SELECT COUNT(*) AS count FROM kalika_kendras WHERE is_active = 1'
    ).get().count;

    // Total students count
    const totalStudents = db.prepare(
      'SELECT COUNT(*) AS count FROM students WHERE is_active = 1'
    ).get().count;

    // Current month expenses total
    const monthlyExpenses = db.prepare(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date >= ? AND date < ?'
    ).get(monthStart, nextMonth).total;

    // Pending salary payments count
    const pendingSalaries = db.prepare(
      "SELECT COUNT(*) AS count FROM salary_payments WHERE status = 'pending'"
    ).get().count;

    // Recent 5 kendra photos
    const recentPhotos = db.prepare(
      `SELECT p.*, k.name AS kendra_name
       FROM kendra_photos p
       LEFT JOIN kalika_kendras k ON p.kendra_id = k.id
       ORDER BY p.created_at DESC
       LIMIT 5`
    ).all();

    // Recent meetings
    const meetings = db.prepare(
      `SELECT * FROM meetings
       ORDER BY meeting_date DESC
       LIMIT 5`
    ).all();

    // Monthly expense breakdown by category for the current month
    const expenseBreakdown = db.prepare(
      `SELECT category, COALESCE(SUM(amount), 0) AS total
       FROM expenses
       WHERE date >= ? AND date < ?
       GROUP BY category
       ORDER BY total DESC`
    ).all(monthStart, nextMonth);

    // Active kendras list with student counts
    const kendrasWithStudents = db.prepare(
      `SELECT k.id, k.name, k.gram, k.taluka, k.jilla,
              COUNT(s.id) AS student_count
       FROM kalika_kendras k
       LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
       WHERE k.is_active = 1
       GROUP BY k.id
       ORDER BY k.name`
    ).all();

    res.render('dashboard', {
      totalKendras,
      totalStudents,
      monthlyExpenses,
      pendingSalaries,
      recentPhotos,
      meetings,
      expenseBreakdown,
      kendrasWithStudents,
      currentMonth: `${year}-${month}`
    });
  } catch (err) {
    console.error('Dashboard error:', err.message);
    req.flash('error', 'Could not load dashboard data');
    res.render('dashboard', {
      totalKendras: 0,
      totalStudents: 0,
      monthlyExpenses: 0,
      pendingSalaries: 0,
      recentPhotos: [],
      meetings: [],
      expenseBreakdown: [],
      kendrasWithStudents: [],
      currentMonth: ''
    });
  }
});

module.exports = router;

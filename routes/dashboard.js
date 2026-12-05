const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureDashboardAccess } = require('../middleware/auth');

router.use(ensureAuthenticated);
router.use(ensureDashboardAccess);

router.get('/', async (req, res) => {
  try {
    // Total active kendras
    const totalKendras = (await db.get(
      'SELECT COUNT(*)::int AS count FROM kalika_kendras WHERE is_active = 1'
    )).count;

    // Total students
    const totalStudents = (await db.get(
      'SELECT COUNT(*)::int AS count FROM students WHERE is_active = 1'
    )).count;

    // Total expenses (all time — shows meaningful number)
    const totalExpensesAll = (await db.get(
      'SELECT COALESCE(SUM(amount), 0)::float8 AS total FROM expenses'
    )).total;

    // Total salary amount
    const totalSalaryAll = (await db.get(
      'SELECT COALESCE(SUM(amount), 0)::float8 AS total FROM salary_payments'
    )).total;

    const monthlyExpenses = totalExpensesAll + totalSalaryAll;

    // Pending salary payments count
    const pendingSalaries = (await db.get(
      "SELECT COUNT(*)::int AS count FROM salary_payments WHERE status = 'pending'"
    )).count;

    // Recent kendra photos
    const recentPhotos = await db.all(
      `SELECT p.*, k.name AS kendra_name
       FROM kendra_photos p
       LEFT JOIN kalika_kendras k ON p.kendra_id = k.id
       ORDER BY p.created_at DESC LIMIT 5`
    );

    // Recent meetings
    const meetings = await db.all(
      'SELECT * FROM meetings ORDER BY meeting_date DESC LIMIT 5'
    );

    // Expense breakdown by category (all data)
    const expenseBreakdown = await db.all(
      `SELECT category, COALESCE(SUM(amount), 0)::float8 AS total
       FROM expenses GROUP BY category ORDER BY total DESC`
    );

    // Add salary as a category
    if (totalSalaryAll > 0) {
      expenseBreakdown.unshift({ category: 'salary (teachers)', total: totalSalaryAll });
    }

    // Active kendras with student counts
    const kendrasWithStudents = await db.all(
      `SELECT k.id, k.name, k.gram, k.taluka, k.jilla,
              COUNT(s.id)::int AS student_count
       FROM kalika_kendras k
       LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
       WHERE k.is_active = 1
       GROUP BY k.id ORDER BY k.taluka, k.name`
    );

    // Salary payment list for quick status view
    const salaryPayments = await db.all(
      `SELECT sp.*, k.name AS kendra_name, k.gram, k.taluka
       FROM salary_payments sp
       JOIN kalika_kendras k ON sp.kendra_id = k.id
       ORDER BY sp.status ASC, k.taluka, k.name
       LIMIT 30`
    );

    const now = new Date();
    res.render('dashboard', {
      totalKendras,
      totalStudents,
      monthlyExpenses,
      pendingSalaries,
      recentPhotos,
      meetings,
      expenseBreakdown,
      kendrasWithStudents,
      salaryPayments,
      currentMonth: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    });
  } catch (err) {
    console.error('Dashboard error:', err.message);
    req.flash('error', 'Could not load dashboard data');
    res.render('dashboard', {
      totalKendras: 0, totalStudents: 0, monthlyExpenses: 0,
      pendingSalaries: 0, recentPhotos: [], meetings: [],
      expenseBreakdown: [], kendrasWithStudents: [], salaryPayments: [],
      currentMonth: ''
    });
  }
});

module.exports = router;

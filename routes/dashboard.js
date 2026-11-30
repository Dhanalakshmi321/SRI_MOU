const express = require('express');
const router = express.Router();
const db = require('../database/setup');
const { ensureAuthenticated } = require('../middleware/auth');

router.use(ensureAuthenticated);

router.get('/', (req, res) => {
  try {
    // Total active kendras
    const totalKendras = db.prepare(
      'SELECT COUNT(*) AS count FROM kalika_kendras WHERE is_active = 1'
    ).get().count;

    // Total students
    const totalStudents = db.prepare(
      'SELECT COUNT(*) AS count FROM students WHERE is_active = 1'
    ).get().count;

    // Total expenses (all time — shows meaningful number)
    const totalExpensesAll = db.prepare(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses'
    ).get().total;

    // Total salary amount
    const totalSalaryAll = db.prepare(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM salary_payments'
    ).get().total;

    const monthlyExpenses = totalExpensesAll + totalSalaryAll;

    // Pending salary payments count
    const pendingSalaries = db.prepare(
      "SELECT COUNT(*) AS count FROM salary_payments WHERE status = 'pending'"
    ).get().count;

    // Recent kendra photos
    const recentPhotos = db.prepare(
      `SELECT p.*, k.name AS kendra_name
       FROM kendra_photos p
       LEFT JOIN kalika_kendras k ON p.kendra_id = k.id
       ORDER BY p.created_at DESC LIMIT 5`
    ).all();

    // Recent meetings
    const meetings = db.prepare(
      'SELECT * FROM meetings ORDER BY meeting_date DESC LIMIT 5'
    ).all();

    // Expense breakdown by category (all data)
    const expenseBreakdown = db.prepare(
      `SELECT category, COALESCE(SUM(amount), 0) AS total
       FROM expenses GROUP BY category ORDER BY total DESC`
    ).all();

    // Add salary as a category
    if (totalSalaryAll > 0) {
      expenseBreakdown.unshift({ category: 'salary (teachers)', total: totalSalaryAll });
    }

    // Active kendras with student counts
    const kendrasWithStudents = db.prepare(
      `SELECT k.id, k.name, k.gram, k.taluka, k.jilla,
              COUNT(s.id) AS student_count
       FROM kalika_kendras k
       LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
       WHERE k.is_active = 1
       GROUP BY k.id ORDER BY k.taluka, k.name`
    ).all();

    // Salary payment list for quick status view
    const salaryPayments = db.prepare(
      `SELECT sp.*, k.name AS kendra_name, k.gram, k.taluka
       FROM salary_payments sp
       JOIN kalika_kendras k ON sp.kendra_id = k.id
       ORDER BY sp.status ASC, k.taluka, k.name
       LIMIT 30`
    ).all();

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

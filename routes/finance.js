/**
 * Finance / Expense Management Routes
 * SRI MOURYA RURAL EDUCATION TRUST
 *
 * Handles expense tracking, salary payments, and financial summaries
 * for Kalika Kendra rural education centers.
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// Multer setup for voucher image uploads
// ---------------------------------------------------------------------------
const voucherDir = path.join(__dirname, '../public/uploads/vouchers');
if (!fs.existsSync(voucherDir)) {
  fs.mkdirSync(voucherDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, voucherDir),
  filename: (req, file, cb) => cb(null, 'voucher-' + Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ---------------------------------------------------------------------------
// All finance routes require authentication
// ---------------------------------------------------------------------------
router.use(ensureAuthenticated);

// ===========================================================================
//  EXPENSE ROUTES
// ===========================================================================

/**
 * GET / - List expenses with filters and summary cards
 * Query params: ?month=, ?year=, ?category=, ?kendra_id=, ?page=
 */
router.get('/', (req, res) => {
  try {
    const now = new Date();
    const filterMonth = req.query.month || '';
    const filterYear = req.query.year || '';
    const filterCategory = req.query.category || '';
    const filterKendraId = req.query.kendra_id || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const perPage = 20;
    const offset = (page - 1) * perPage;

    // Build dynamic WHERE clauses
    const conditions = [];
    const params = [];

    if (filterMonth && filterYear) {
      // Filter by specific month: date starts with YYYY-MM
      const mm = String(filterMonth).padStart(2, '0');
      conditions.push("strftime('%Y-%m', e.date) = ?");
      params.push(`${filterYear}-${mm}`);
    } else if (filterYear) {
      conditions.push("strftime('%Y', e.date) = ?");
      params.push(String(filterYear));
    } else if (filterMonth) {
      conditions.push("strftime('%m', e.date) = ?");
      params.push(String(filterMonth).padStart(2, '0'));
    }

    if (filterCategory) {
      conditions.push('e.category = ?');
      params.push(filterCategory);
    }

    if (filterKendraId) {
      conditions.push('e.kendra_id = ?');
      params.push(Number(filterKendraId));
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Total matching count (for pagination)
    const countRow = db.prepare(
      `SELECT COUNT(*) AS total FROM expenses e ${whereClause}`
    ).get(...params);
    const totalRecords = countRow.total;
    const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

    // Fetch paginated expenses with kendra name
    const expenses = db.prepare(
      `SELECT e.*, k.name AS kendra_name
       FROM expenses e
       LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
       ${whereClause}
       ORDER BY e.date DESC, e.id DESC
       LIMIT ? OFFSET ?`
    ).all(...params, perPage, offset);

    // Summary cards: total and by category (using same filters)
    const summaryTotal = db.prepare(
      `SELECT COALESCE(SUM(e.amount), 0) AS total FROM expenses e ${whereClause}`
    ).get(...params).total;

    const summaryByCategory = db.prepare(
      `SELECT e.category, COALESCE(SUM(e.amount), 0) AS total, COUNT(*) AS count
       FROM expenses e
       ${whereClause}
       GROUP BY e.category
       ORDER BY total DESC`
    ).all(...params);

    // Fetch kendras for filter dropdown
    const kendras = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    // Build summary object expected by the view
    const summary = { total: summaryTotal };
    summaryByCategory.forEach(row => { summary[row.category] = row.total; });

    res.render('finance/expenses', {
      expenses,
      kendras,
      summary,
      summaryTotal,
      summaryByCategory,
      filters: {
        month: filterMonth,
        year: filterYear,
        category: filterCategory,
        kendra_id: filterKendraId
      },
      pagination: {
        page,
        totalPages,
        totalRecords
      }
    });
  } catch (err) {
    console.error('Finance list error:', err.message);
    req.flash('error', 'Could not load expenses');
    res.render('finance/expenses', {
      expenses: [],
      kendras: [],
      summary: { total: 0 },
      summaryTotal: 0,
      summaryByCategory: [],
      filters: { month: '', year: '', category: '', kendra_id: '' },
      pagination: { page: 1, totalPages: 1, totalRecords: 0 }
    });
  }
});

/**
 * GET /add-expense - Add expense form (admin only)
 */
router.get('/add-expense', ensureAdmin, (req, res) => {
  try {
    const kendras = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    res.render('finance/expense-form', {
      mode: 'add',
      expense: null,
      kendras
    });
  } catch (err) {
    console.error('Add expense form error:', err.message);
    req.flash('error', 'Could not load expense form');
    res.redirect('/finance');
  }
});

/**
 * POST /add-expense - Create a new expense record (admin only)
 */
router.post('/add-expense', ensureAdmin, upload.single('voucher_image'), (req, res) => {
  try {
    const { kendra_id, category, description, amount, date, receipt_number, approved_by } = req.body;
    const parsedAmount = parseFloat(amount);

    if (!category || !date || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please provide valid category, date, and amount (must be greater than 0)');
      return res.redirect('/finance/add-expense');
    }

    const voucherImage = req.file ? '/uploads/vouchers/' + req.file.filename : null;

    db.prepare(
      `INSERT INTO expenses (kendra_id, category, description, amount, date, receipt_number, voucher_image, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      kendra_id ? Number(kendra_id) : null,
      category,
      description || null,
      parsedAmount,
      date,
      receipt_number || null,
      voucherImage,
      approved_by || null
    );

    req.flash('success', 'Expense added successfully');
    res.redirect('/finance');
  } catch (err) {
    console.error('Add expense error:', err.message);
    req.flash('error', 'Could not add expense. Please try again.');
    res.redirect('/finance/add-expense');
  }
});

/**
 * GET /expense/:id/edit - Edit expense form (admin only)
 */
router.get('/expense/:id/edit', ensureAdmin, (req, res) => {
  try {
    const expense = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance');
    }

    const kendras = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    res.render('finance/expense-form', {
      mode: 'edit',
      expense,
      kendras
    });
  } catch (err) {
    console.error('Edit expense form error:', err.message);
    req.flash('error', 'Could not load expense for editing');
    res.redirect('/finance');
  }
});

/**
 * POST /expense/:id/edit - Update an existing expense (admin only)
 */
router.post('/expense/:id/edit', ensureAdmin, upload.single('voucher_image'), (req, res) => {
  try {
    const expense = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance');
    }

    const { kendra_id, category, description, amount, date, receipt_number, approved_by } = req.body;
    const parsedAmount = parseFloat(amount);

    if (!category || !date || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please provide valid category, date, and amount (must be greater than 0)');
      return res.redirect('/finance/expense/' + req.params.id + '/edit');
    }

    // Use new voucher image if uploaded, otherwise keep existing
    const voucherImage = req.file
      ? '/uploads/vouchers/' + req.file.filename
      : expense.voucher_image;

    db.prepare(
      `UPDATE expenses
       SET kendra_id = ?, category = ?, description = ?, amount = ?, date = ?,
           receipt_number = ?, voucher_image = ?, approved_by = ?
       WHERE id = ?`
    ).run(
      kendra_id ? Number(kendra_id) : null,
      category,
      description || null,
      parsedAmount,
      date,
      receipt_number || null,
      voucherImage,
      approved_by || null,
      req.params.id
    );

    req.flash('success', 'Expense updated successfully');
    res.redirect('/finance');
  } catch (err) {
    console.error('Update expense error:', err.message);
    req.flash('error', 'Could not update expense. Please try again.');
    res.redirect('/finance');
  }
});

/**
 * POST /expense/:id/delete - Delete an expense (admin only)
 */
router.post('/expense/:id/delete', ensureAdmin, (req, res) => {
  try {
    const result = db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      req.flash('error', 'Expense not found');
    } else {
      req.flash('success', 'Expense deleted successfully');
    }
    res.redirect('/finance');
  } catch (err) {
    console.error('Delete expense error:', err.message);
    req.flash('error', 'Could not delete expense. Please try again.');
    res.redirect('/finance');
  }
});

// ===========================================================================
//  SALARY PAYMENT ROUTES
// ===========================================================================

/**
 * GET /salary - List salary payments with filters and summary
 * Query params: ?month=, ?year=, ?status=, ?kendra_id=, ?page=
 */
router.get('/salary', (req, res) => {
  try {
    const filterMonth = req.query.month || '';
    const filterYear = req.query.year || '';
    const filterStatus = req.query.status || '';
    const filterKendraId = req.query.kendra_id || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const perPage = 20;
    const offset = (page - 1) * perPage;

    // Build dynamic WHERE clauses
    const conditions = [];
    const params = [];

    if (filterMonth) {
      conditions.push('sp.month = ?');
      params.push(Number(filterMonth));
    }

    if (filterYear) {
      conditions.push('sp.year = ?');
      params.push(Number(filterYear));
    }

    if (filterStatus) {
      conditions.push('sp.status = ?');
      params.push(filterStatus);
    }

    if (filterKendraId) {
      conditions.push('sp.kendra_id = ?');
      params.push(Number(filterKendraId));
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Total matching count
    const countRow = db.prepare(
      `SELECT COUNT(*) AS total FROM salary_payments sp ${whereClause}`
    ).get(...params);
    const totalRecords = countRow.total;
    const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

    // Fetch paginated salary payments with kendra name
    const salaries = db.prepare(
      `SELECT sp.*, k.name AS kendra_name
       FROM salary_payments sp
       LEFT JOIN kalika_kendras k ON sp.kendra_id = k.id
       ${whereClause}
       ORDER BY sp.year DESC, sp.month DESC, sp.id DESC
       LIMIT ? OFFSET ?`
    ).all(...params, perPage, offset);

    // Summary totals (using same filters)
    const summaryRow = db.prepare(
      `SELECT
         COALESCE(SUM(sp.amount), 0) AS total_amount,
         COALESCE(SUM(CASE WHEN sp.status = 'paid' THEN sp.amount ELSE 0 END), 0) AS total_paid,
         COALESCE(SUM(CASE WHEN sp.status = 'pending' THEN sp.amount ELSE 0 END), 0) AS total_pending
       FROM salary_payments sp
       ${whereClause}`
    ).get(...params);

    // Fetch kendras for filter dropdown
    const kendras = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    res.render('finance/salary', {
      salaries,
      kendras,
      summary: {
        total_amount: summaryRow.total_amount,
        total_paid: summaryRow.total_paid,
        total_pending: summaryRow.total_pending
      },
      filters: {
        month: filterMonth,
        year: filterYear,
        status: filterStatus,
        kendra_id: filterKendraId
      },
      pagination: {
        page,
        totalPages,
        totalRecords
      }
    });
  } catch (err) {
    console.error('Salary list error:', err.message);
    req.flash('error', 'Could not load salary payments');
    res.render('finance/salary', {
      salaries: [],
      kendras: [],
      summary: { total_amount: 0, total_paid: 0, total_pending: 0 },
      filters: { month: '', year: '', status: '', kendra_id: '' },
      pagination: { page: 1, totalPages: 1, totalRecords: 0 }
    });
  }
});

/**
 * GET /salary/add - Add salary payment form (admin only)
 * Pre-fills teacher names from kalika_kendras
 */
router.get('/salary/add', ensureAdmin, (req, res) => {
  try {
    const kendras = db.prepare(
      'SELECT id, name, teacher_name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    res.render('finance/salary-form', {
      mode: 'add',
      salary: null,
      kendras
    });
  } catch (err) {
    console.error('Add salary form error:', err.message);
    req.flash('error', 'Could not load salary form');
    res.redirect('/finance/salary');
  }
});

/**
 * POST /salary/add - Create a new salary payment (admin only)
 */
router.post('/salary/add', ensureAdmin, (req, res) => {
  try {
    const {
      kendra_id, teacher_name, month, year, amount,
      payment_date, payment_mode, transaction_ref, status
    } = req.body;

    const parsedAmount = parseFloat(amount);

    if (!kendra_id || !teacher_name || !month || !year || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please fill in all required fields with valid values');
      return res.redirect('/finance/salary/add');
    }

    db.prepare(
      `INSERT INTO salary_payments
        (kendra_id, teacher_name, month, year, amount, payment_date, payment_mode, transaction_ref, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      Number(kendra_id),
      teacher_name,
      Number(month),
      Number(year),
      parsedAmount,
      payment_date || null,
      payment_mode || null,
      transaction_ref || null,
      status || 'pending'
    );

    req.flash('success', 'Salary payment record created successfully');
    res.redirect('/finance/salary');
  } catch (err) {
    console.error('Add salary error:', err.message);
    req.flash('error', 'Could not create salary payment. Please try again.');
    res.redirect('/finance/salary/add');
  }
});

/**
 * POST /salary/:id/update-status - Update salary status and signature_received
 */
router.post('/salary/:id/update-status', (req, res) => {
  try {
    const salary = db.prepare('SELECT * FROM salary_payments WHERE id = ?').get(req.params.id);
    if (!salary) {
      req.flash('error', 'Salary payment not found');
      return res.redirect('/finance/salary');
    }

    const { status, signature_received } = req.body;

    if (status && !['pending', 'paid', 'partial'].includes(status)) {
      req.flash('error', 'Invalid status value');
      return res.redirect('/finance/salary');
    }

    db.prepare(
      `UPDATE salary_payments
       SET status = ?, signature_received = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      status || salary.status,
      signature_received ? 1 : 0,
      req.params.id
    );

    req.flash('success', 'Salary payment status updated');
    res.redirect('/finance/salary');
  } catch (err) {
    console.error('Update salary status error:', err.message);
    req.flash('error', 'Could not update salary status. Please try again.');
    res.redirect('/finance/salary');
  }
});

/**
 * GET /salary/:id/edit - Edit salary payment form (admin only)
 */
router.get('/salary/:id/edit', ensureAdmin, (req, res) => {
  try {
    const salary = db.prepare('SELECT * FROM salary_payments WHERE id = ?').get(req.params.id);
    if (!salary) {
      req.flash('error', 'Salary payment not found');
      return res.redirect('/finance/salary');
    }

    const kendras = db.prepare(
      'SELECT id, name, teacher_name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    res.render('finance/salary-form', {
      mode: 'edit',
      salary,
      kendras
    });
  } catch (err) {
    console.error('Edit salary form error:', err.message);
    req.flash('error', 'Could not load salary payment for editing');
    res.redirect('/finance/salary');
  }
});

/**
 * POST /salary/:id/edit - Update an existing salary payment (admin only)
 */
router.post('/salary/:id/edit', ensureAdmin, (req, res) => {
  try {
    const salary = db.prepare('SELECT * FROM salary_payments WHERE id = ?').get(req.params.id);
    if (!salary) {
      req.flash('error', 'Salary payment not found');
      return res.redirect('/finance/salary');
    }

    const {
      kendra_id, teacher_name, month, year, amount,
      payment_date, payment_mode, transaction_ref, status, signature_received
    } = req.body;

    const parsedAmount = parseFloat(amount);

    if (!kendra_id || !teacher_name || !month || !year || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please fill in all required fields with valid values');
      return res.redirect('/finance/salary/' + req.params.id + '/edit');
    }

    db.prepare(
      `UPDATE salary_payments
       SET kendra_id = ?, teacher_name = ?, month = ?, year = ?, amount = ?,
           payment_date = ?, payment_mode = ?, transaction_ref = ?,
           status = ?, signature_received = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      Number(kendra_id),
      teacher_name,
      Number(month),
      Number(year),
      parsedAmount,
      payment_date || null,
      payment_mode || null,
      transaction_ref || null,
      status || 'pending',
      signature_received ? 1 : 0,
      req.params.id
    );

    req.flash('success', 'Salary payment updated successfully');
    res.redirect('/finance/salary');
  } catch (err) {
    console.error('Update salary error:', err.message);
    req.flash('error', 'Could not update salary payment. Please try again.');
    res.redirect('/finance/salary');
  }
});

// ===========================================================================
//  SUMMARY ROUTE
// ===========================================================================

/**
 * GET /summary - Monthly/yearly expense summary
 * Query params: ?month=, ?year=
 * Returns JSON if Accept: application/json, otherwise renders EJS view
 */
router.get('/summary', (req, res) => {
  try {
    const now = new Date();
    const filterMonth = req.query.month || '';
    const filterYear = req.query.year || String(now.getFullYear());

    // Build date filters for expenses
    const expenseConditions = [];
    const expenseParams = [];

    if (filterMonth && filterYear) {
      const mm = String(filterMonth).padStart(2, '0');
      expenseConditions.push("strftime('%Y-%m', e.date) = ?");
      expenseParams.push(`${filterYear}-${mm}`);
    } else if (filterYear) {
      expenseConditions.push("strftime('%Y', e.date) = ?");
      expenseParams.push(String(filterYear));
    }

    const expenseWhere = expenseConditions.length > 0
      ? 'WHERE ' + expenseConditions.join(' AND ')
      : '';

    // Total by category (pie chart data)
    const totalByCategory = db.prepare(
      `SELECT e.category, COALESCE(SUM(e.amount), 0) AS total, COUNT(*) AS count
       FROM expenses e
       ${expenseWhere}
       GROUP BY e.category
       ORDER BY total DESC`
    ).all(...expenseParams);

    // Total by kendra
    const totalByKendra = db.prepare(
      `SELECT k.id, k.name AS kendra_name, COALESCE(SUM(e.amount), 0) AS total, COUNT(*) AS count
       FROM expenses e
       LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
       ${expenseWhere}
       GROUP BY e.kendra_id
       ORDER BY total DESC`
    ).all(...expenseParams);

    // Expense grand total
    const expenseGrandTotal = db.prepare(
      `SELECT COALESCE(SUM(e.amount), 0) AS total FROM expenses e ${expenseWhere}`
    ).get(...expenseParams).total;

    // Build salary filters
    const salaryConditions = [];
    const salaryParams = [];

    if (filterMonth) {
      salaryConditions.push('sp.month = ?');
      salaryParams.push(Number(filterMonth));
    }
    if (filterYear) {
      salaryConditions.push('sp.year = ?');
      salaryParams.push(Number(filterYear));
    }

    const salaryWhere = salaryConditions.length > 0
      ? 'WHERE ' + salaryConditions.join(' AND ')
      : '';

    // Salary summary
    const salarySummary = db.prepare(
      `SELECT
         COALESCE(SUM(sp.amount), 0) AS total_amount,
         COALESCE(SUM(CASE WHEN sp.status = 'paid' THEN sp.amount ELSE 0 END), 0) AS total_paid,
         COALESCE(SUM(CASE WHEN sp.status = 'pending' THEN sp.amount ELSE 0 END), 0) AS total_pending,
         COALESCE(SUM(CASE WHEN sp.status = 'partial' THEN sp.amount ELSE 0 END), 0) AS total_partial,
         COUNT(*) AS total_records
       FROM salary_payments sp
       ${salaryWhere}`
    ).get(...salaryParams);

    // Grand total (expenses + salary paid)
    const grandTotal = expenseGrandTotal + salarySummary.total_paid;

    const summaryData = {
      filters: {
        month: filterMonth,
        year: filterYear
      },
      totalByCategory,
      totalByKendra,
      salarySummary,
      expenseGrandTotal,
      grandTotal
    };

    // Return JSON or render view based on Accept header
    if (req.accepts('json') && req.get('Accept') === 'application/json') {
      return res.json(summaryData);
    }

    res.render('finance/summary', summaryData);
  } catch (err) {
    console.error('Summary error:', err.message);

    if (req.accepts('json') && req.get('Accept') === 'application/json') {
      return res.status(500).json({ error: 'Could not generate summary' });
    }

    req.flash('error', 'Could not load financial summary');
    res.render('finance/summary', {
      filters: { month: '', year: '' },
      totalByCategory: [],
      totalByKendra: [],
      salarySummary: { total_amount: 0, total_paid: 0, total_pending: 0, total_partial: 0, total_records: 0 },
      expenseGrandTotal: 0,
      grandTotal: 0
    });
  }
});

module.exports = router;

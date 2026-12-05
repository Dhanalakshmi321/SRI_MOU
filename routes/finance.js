/**
 * Finance / Expense Management Routes
 * SRI MOURYA RURAL EDUCATION TRUST
 *
 * Handles expense tracking, salary payments, and financial summaries
 * for Kalika Kendra rural education centers.
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');
const db = require('../database/db');
const { uploadFile } = require('../lib/storage');
const { ensureAuthenticated, ensureAdmin, ensureMemberOrAdmin, ensureAdminOrCoordinator, ensureSalaryAccess, ensureExpenseEntryAccess, ensureNotTeacher } = require('../middleware/auth');
const { getScopedKendraIds, kendraFilter } = require('../lib/scope');

// ---------------------------------------------------------------------------
// Multer setup for voucher image uploads (kept in memory, then sent to Storage)
// ---------------------------------------------------------------------------
const VOUCHER_BUCKET = 'vouchers';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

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
router.get('/', ensureNotTeacher, async (req, res) => {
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
      conditions.push("substr(e.date, 1, 7) = ?");
      params.push(`${filterYear}-${mm}`);
    } else if (filterYear) {
      conditions.push("substr(e.date, 1, 4) = ?");
      params.push(String(filterYear));
    } else if (filterMonth) {
      conditions.push("substr(e.date, 6, 2) = ?");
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
    const countRow = await db.get(
      `SELECT COUNT(*)::int AS total FROM expenses e ${whereClause}`,
      params
    );
    const totalRecords = countRow.total;
    const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

    // Fetch paginated expenses with kendra name
    const expenses = await db.all(
      `SELECT e.*, k.name AS kendra_name
       FROM expenses e
       LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
       ${whereClause}
       ORDER BY e.date DESC, e.id DESC
       LIMIT ? OFFSET ?`,
      [...params, perPage, offset]
    );

    // Summary cards: total and by category (using same filters)
    const summaryTotal = (await db.get(
      `SELECT COALESCE(SUM(e.amount), 0)::float8 AS total FROM expenses e ${whereClause}`,
      params
    )).total;

    const summaryByCategory = await db.all(
      `SELECT e.category, COALESCE(SUM(e.amount), 0)::float8 AS total, COUNT(*)::int AS count
       FROM expenses e
       ${whereClause}
       GROUP BY e.category
       ORDER BY total DESC`,
      params
    );

    // Fetch kendras for filter dropdown
    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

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
 * GET /add-expense - Add expense form (admin, coordinator, or teacher).
 * Teachers can only record expenses for their own kendra.
 */
router.get('/add-expense', ensureExpenseEntryAccess, async (req, res) => {
  try {
    const user = req.session.user;
    const isTeacher = user.role === 'teacher';
    if (isTeacher && !user.kendra_id) {
      req.flash('error', 'Your account is not linked to a kendra');
      return res.redirect('/finance/salary');
    }

    const kendras = isTeacher
      ? await db.all('SELECT id, name FROM kalika_kendras WHERE id = ? AND is_active = 1', [user.kendra_id])
      : await db.all('SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name');

    res.render('finance/expense-form', {
      mode: 'add',
      expense: null,
      kendras
    });
  } catch (err) {
    console.error('Add expense form error:', err.message);
    req.flash('error', 'Could not load expense form');
    res.redirect(req.session.user.role === 'teacher' ? '/finance/salary' : '/finance');
  }
});

/**
 * POST /add-expense - Create a new expense record (admin, coordinator, or teacher).
 * A teacher's expense is always stored against their own kendra.
 */
router.post('/add-expense', ensureExpenseEntryAccess, upload.single('voucher_image'), async (req, res) => {
  try {
    const user = req.session.user;
    const { kendra_id, category, description, amount, date, receipt_number, approved_by } = req.body;
    const parsedAmount = parseFloat(amount);

    if (!category || !date || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please provide valid category, date, and amount (must be greater than 0)');
      return res.redirect('/finance/add-expense');
    }

    let expenseKendraId = kendra_id ? Number(kendra_id) : null;
    if (user.role === 'teacher') {
      if (!user.kendra_id) {
        req.flash('error', 'Your account is not linked to a kendra');
        return res.redirect('/finance/salary');
      }
      expenseKendraId = user.kendra_id;
    }

    const voucherImage = req.file ? await uploadFile(VOUCHER_BUCKET, 'voucher', req.file) : null;

    await db.run(
      `INSERT INTO expenses (kendra_id, category, description, amount, date, receipt_number, voucher_image, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        expenseKendraId,
        category,
        description || null,
        parsedAmount,
        date,
        receipt_number || null,
        voucherImage,
        approved_by || null
      ]
    );

    req.flash('success', 'Expense added successfully');
    res.redirect(user.role === 'teacher' ? '/finance/add-expense' : '/finance');
  } catch (err) {
    console.error('Add expense error:', err.message);
    req.flash('error', 'Could not add expense. Please try again.');
    res.redirect('/finance/add-expense');
  }
});

/**
 * GET /expense/:id/edit - Edit expense form (admin only)
 */
router.get('/expense/:id/edit', ensureAdmin, async (req, res) => {
  try {
    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance');
    }

    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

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
router.post('/expense/:id/edit', ensureAdmin, upload.single('voucher_image'), async (req, res) => {
  try {
    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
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
      ? await uploadFile(VOUCHER_BUCKET, 'voucher', req.file)
      : expense.voucher_image;

    await db.run(
      `UPDATE expenses
       SET kendra_id = ?, category = ?, description = ?, amount = ?, date = ?,
           receipt_number = ?, voucher_image = ?, approved_by = ?
       WHERE id = ?`,
      [
        kendra_id ? Number(kendra_id) : null,
        category,
        description || null,
        parsedAmount,
        date,
        receipt_number || null,
        voucherImage,
        approved_by || null,
        req.params.id
      ]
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
router.post('/expense/:id/delete', ensureAdmin, async (req, res) => {
  try {
    const result = await db.run('DELETE FROM expenses WHERE id = ?', [req.params.id]);
    if (result.rowCount === 0) {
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
router.get('/salary', ensureSalaryAccess, async (req, res) => {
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

    const scopeIds = await getScopedKendraIds(req.session.user);
    const scope = kendraFilter(scopeIds, 'sp.kendra_id');
    if (scope.sql) {
      conditions.push(scope.sql);
      params.push(...scope.params);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Total matching count
    const countRow = await db.get(
      `SELECT COUNT(*)::int AS total FROM salary_payments sp ${whereClause}`,
      params
    );
    const totalRecords = countRow.total;
    const totalPages = Math.max(1, Math.ceil(totalRecords / perPage));

    // Fetch paginated salary payments with kendra name
    const salaries = await db.all(
      `SELECT sp.*, k.name AS kendra_name
       FROM salary_payments sp
       LEFT JOIN kalika_kendras k ON sp.kendra_id = k.id
       ${whereClause}
       ORDER BY sp.year DESC, sp.month DESC, sp.id DESC
       LIMIT ? OFFSET ?`,
      [...params, perPage, offset]
    );

    // Summary totals (using same filters)
    const summaryRow = await db.get(
      `SELECT
         COALESCE(SUM(sp.amount), 0)::float8 AS total_amount,
         COALESCE(SUM(CASE WHEN sp.status = 'paid' THEN sp.amount ELSE 0 END), 0)::float8 AS total_paid,
         COALESCE(SUM(CASE WHEN sp.status = 'pending' THEN sp.amount ELSE 0 END), 0)::float8 AS total_pending
       FROM salary_payments sp
       ${whereClause}`,
      params
    );

    // Fetch kendras for filter dropdown (limited to the user's scope)
    const kendraScope = kendraFilter(scopeIds, 'id');
    const kendras = await db.all(
      `SELECT id, name FROM kalika_kendras WHERE is_active = 1 ${kendraScope.sql ? 'AND ' + kendraScope.sql : ''} ORDER BY name`,
      kendraScope.params
    );

    res.render('finance/salary', {
      salaries,
      kendras,
      summary: {
        total_amount: summaryRow.total_amount,
        total_paid: summaryRow.total_paid,
        total_pending: summaryRow.total_pending
      },
      showSummary: req.session.user.role !== 'teacher',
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
      showSummary: req.session.user.role !== 'teacher',
      filters: { month: '', year: '', status: '', kendra_id: '' },
      pagination: { page: 1, totalPages: 1, totalRecords: 0 }
    });
  }
});

/**
 * POST /salary/generate - Create pending salary rows for every teacher in scope for one month
 */
router.post('/salary/generate', ensureAdminOrCoordinator, async (req, res) => {
  const month = parseInt(req.body.month, 10);
  const year = parseInt(req.body.year, 10);
  const amountText = (req.body.amount || '').trim();
  const defaultAmount = amountText === '' ? null : parseFloat(amountText);
  const backUrl = '/finance/salary?month=' + (month || '') + '&year=' + (year || '');

  if (!(month >= 1 && month <= 12) || !(year >= 2000 && year <= 2100) ||
      (defaultAmount !== null && (isNaN(defaultAmount) || defaultAmount < 0))) {
    req.flash('error', 'Choose a valid month and year, and a valid amount (or leave the amount blank)');
    return res.redirect('/finance/salary');
  }

  try {
    const scope = kendraFilter(await getScopedKendraIds(req.session.user), 'k.id');
    const kendras = await db.all(
      `SELECT k.id, k.teacher_name,
              (SELECT sp.amount FROM salary_payments sp WHERE sp.kendra_id = k.id
               ORDER BY sp.year DESC, sp.month DESC LIMIT 1) AS last_amount
       FROM kalika_kendras k
       WHERE k.is_active = 1 AND k.teacher_name IS NOT NULL AND TRIM(k.teacher_name) <> ''
       ${scope.sql ? 'AND ' + scope.sql : ''}
       ORDER BY k.name`,
      scope.params
    );

    let created = 0;
    await db.transaction(async tx => {
      for (const k of kendras) {
        const existing = await tx.get(
          'SELECT id FROM salary_payments WHERE kendra_id = ? AND month = ? AND year = ?',
          [k.id, month, year]
        );
        if (existing) continue;
        const amount = defaultAmount !== null ? defaultAmount : Number(k.last_amount || 0);
        await tx.run(
          `INSERT INTO salary_payments (kendra_id, teacher_name, month, year, amount, status)
           VALUES (?, ?, ?, ?, ?, 'pending')`,
          [k.id, k.teacher_name.trim(), month, year, amount]
        );
        created++;
      }
    });

    const skipped = kendras.length - created;
    req.flash('success', created
      ? `Created ${created} pending salary record(s)` + (skipped ? `; ${skipped} already existed` : '')
      : (kendras.length ? 'All teachers already have a salary record for that month' : 'No teachers found in your area'));
    res.redirect(backUrl);
  } catch (err) {
    console.error('Generate salary error:', err.message);
    req.flash('error', 'Could not create monthly salary records. Please try again.');
    res.redirect('/finance/salary');
  }
});

/**
 * GET /salary/add - Add salary payment form (admin or coordinator)
 * Pre-fills teacher names from kalika_kendras
 */
router.get('/salary/add', ensureAdminOrCoordinator, async (req, res) => {
  try {
    const scope = kendraFilter(await getScopedKendraIds(req.session.user), 'id');
    const kendras = await db.all(
      `SELECT id, name, teacher_name FROM kalika_kendras WHERE is_active = 1 ${scope.sql ? 'AND ' + scope.sql : ''} ORDER BY name`,
      scope.params
    );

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
router.post('/salary/add', ensureAdminOrCoordinator, async (req, res) => {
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

    const scopeIds = await getScopedKendraIds(req.session.user);
    if (scopeIds !== null && !scopeIds.includes(Number(kendra_id))) {
      req.flash('error', 'You can only add salary payments for Kendras in your area');
      return res.redirect('/finance/salary/add');
    }

    await db.run(
      `INSERT INTO salary_payments
        (kendra_id, teacher_name, month, year, amount, payment_date, payment_mode, transaction_ref, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(kendra_id),
        teacher_name,
        Number(month),
        Number(year),
        parsedAmount,
        payment_date || null,
        payment_mode || null,
        transaction_ref || null,
        status || 'pending'
      ]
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
router.post('/salary/:id/update-status', ensureSalaryAccess, async (req, res) => {
  const backUrl = '/finance/salary';
  try {
    const salary = await db.get('SELECT * FROM salary_payments WHERE id = ?', [req.params.id]);
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!salary || (scopeIds !== null && !scopeIds.includes(salary.kendra_id))) {
      req.flash('error', 'Salary payment not found');
      return res.redirect(backUrl);
    }

    const { status, signature_received } = req.body;

    // Teachers can only confirm receipt of a salary the coordinator has marked paid
    if (req.session.user.role === 'teacher') {
      if (status || signature_received !== '1') {
        req.flash('error', 'Teachers can only confirm receipt of a paid salary');
        return res.redirect(backUrl);
      }
      if (salary.status !== 'paid') {
        req.flash('error', 'Receipt can be confirmed only after the salary is marked paid');
        return res.redirect(backUrl);
      }
      await db.run(
        `UPDATE salary_payments SET signature_received = 1, updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE id = ?`,
        [salary.id]
      );
      req.flash('success', 'Receipt confirmed');
      return res.redirect(backUrl);
    }

    if (status && !['pending', 'paid', 'partial'].includes(status)) {
      req.flash('error', 'Invalid status value');
      return res.redirect(backUrl);
    }

    // Keep the existing signature unless the form sends the field; a signature only applies to paid salaries
    const finalStatus = status || salary.status;
    const newSignature = signature_received === undefined
      ? salary.signature_received
      : (signature_received === '1' ? 1 : 0);

    await db.run(
      `UPDATE salary_payments
       SET status = ?, signature_received = ?, updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = ?`,
      [finalStatus, finalStatus === 'paid' ? newSignature : 0, salary.id]
    );

    req.flash('success', 'Salary payment status updated');
    res.redirect(backUrl);
  } catch (err) {
    console.error('Update salary status error:', err.message);
    req.flash('error', 'Could not update salary status. Please try again.');
    res.redirect(backUrl);
  }
});

/**
 * GET /salary/:id/pay - Record payment details (admin or coordinator, within scope)
 */
router.get('/salary/:id/pay', ensureAdminOrCoordinator, async (req, res) => {
  try {
    const salary = await db.get(
      `SELECT sp.*, k.name AS kendra_name FROM salary_payments sp
       LEFT JOIN kalika_kendras k ON sp.kendra_id = k.id WHERE sp.id = ?`,
      [req.params.id]
    );
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!salary || (scopeIds !== null && !scopeIds.includes(salary.kendra_id))) {
      req.flash('error', 'Salary payment not found');
      return res.redirect('/finance/salary');
    }
    res.render('finance/salary-pay', { salary });
  } catch (err) {
    console.error('Salary pay form error:', err.message);
    req.flash('error', 'Could not open payment form');
    res.redirect('/finance/salary');
  }
});

/**
 * POST /salary/:id/pay - Save payment date, mode, reference and status (admin or coordinator, within scope)
 */
router.post('/salary/:id/pay', ensureAdminOrCoordinator, async (req, res) => {
  const backUrl = '/finance/salary';
  try {
    const salary = await db.get('SELECT * FROM salary_payments WHERE id = ?', [req.params.id]);
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!salary || (scopeIds !== null && !scopeIds.includes(salary.kendra_id))) {
      req.flash('error', 'Salary payment not found');
      return res.redirect(backUrl);
    }

    const status = req.body.status === 'paid' ? 'paid' : 'pending';
    const paymentDate = (req.body.payment_date || '').trim();
    const paymentMode = (req.body.payment_mode || '').trim();
    const transactionRef = (req.body.transaction_ref || '').trim();

    if (status === 'paid' && !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      req.flash('error', 'Enter the payment date to mark the salary as paid');
      return res.redirect('/finance/salary/' + salary.id + '/pay');
    }
    if (paymentMode && !['cash', 'upi', 'bank'].includes(paymentMode)) {
      req.flash('error', 'Invalid payment mode');
      return res.redirect('/finance/salary/' + salary.id + '/pay');
    }

    await db.run(
      `UPDATE salary_payments
       SET status = ?, payment_date = ?, payment_mode = ?, transaction_ref = ?,
           signature_received = ?,
           updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = ?`,
      [
        status,
        status === 'paid' ? paymentDate : null,
        paymentMode || null,
        transactionRef || null,
        status === 'paid' ? salary.signature_received : 0,
        salary.id
      ]
    );

    req.flash('success', 'Payment details saved');
    res.redirect(backUrl);
  } catch (err) {
    console.error('Save salary payment error:', err.message);
    req.flash('error', 'Could not save payment details. Please try again.');
    res.redirect(backUrl);
  }
});

/**
 * GET /salary/:id/edit - Edit salary payment form (admin only)
 */
router.get('/salary/:id/edit', ensureAdminOrCoordinator, async (req, res) => {
  try {
    const salary = await db.get('SELECT * FROM salary_payments WHERE id = ?', [req.params.id]);
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!salary || (scopeIds !== null && !scopeIds.includes(salary.kendra_id))) {
      req.flash('error', 'Salary payment not found');
      return res.redirect('/finance/salary');
    }

    const scope = kendraFilter(scopeIds, 'id');
    const kendras = await db.all(
      `SELECT id, name, teacher_name FROM kalika_kendras WHERE is_active = 1 ${scope.sql ? 'AND ' + scope.sql : ''} ORDER BY name`,
      scope.params
    );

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
router.post('/salary/:id/edit', ensureAdminOrCoordinator, async (req, res) => {
  try {
    const salary = await db.get('SELECT * FROM salary_payments WHERE id = ?', [req.params.id]);
    const scopeIds = await getScopedKendraIds(req.session.user);
    if (!salary || (scopeIds !== null && !scopeIds.includes(salary.kendra_id))) {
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
    if (scopeIds !== null && !scopeIds.includes(Number(kendra_id))) {
      req.flash('error', 'You can only assign salary payments to Kendras in your area');
      return res.redirect('/finance/salary/' + req.params.id + '/edit');
    }

    await db.run(
      `UPDATE salary_payments
       SET kendra_id = ?, teacher_name = ?, month = ?, year = ?, amount = ?,
           payment_date = ?, payment_mode = ?, transaction_ref = ?,
           status = ?, signature_received = ?, updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
       WHERE id = ?`,
      [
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
      ]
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
router.get('/summary', ensureNotTeacher, async (req, res) => {
  try {
    const now = new Date();
    const filterMonth = req.query.month || '';
    const filterYear = req.query.year || String(now.getFullYear());

    // Build date filters for expenses
    const expenseConditions = [];
    const expenseParams = [];

    if (filterMonth && filterYear) {
      const mm = String(filterMonth).padStart(2, '0');
      expenseConditions.push("substr(e.date, 1, 7) = ?");
      expenseParams.push(`${filterYear}-${mm}`);
    } else if (filterYear) {
      expenseConditions.push("substr(e.date, 1, 4) = ?");
      expenseParams.push(String(filterYear));
    }

    const expenseWhere = expenseConditions.length > 0
      ? 'WHERE ' + expenseConditions.join(' AND ')
      : '';

    // Total by category (pie chart data)
    const totalByCategory = await db.all(
      `SELECT e.category, COALESCE(SUM(e.amount), 0)::float8 AS total, COUNT(*)::int AS count
       FROM expenses e
       ${expenseWhere}
       GROUP BY e.category
       ORDER BY total DESC`,
      expenseParams
    );

    // Total by kendra
    const totalByKendra = await db.all(
      `SELECT k.id, k.name AS kendra_name, COALESCE(SUM(e.amount), 0)::float8 AS total, COUNT(*)::int AS count
       FROM expenses e
       LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
       ${expenseWhere}
       GROUP BY e.kendra_id, k.id, k.name
       ORDER BY total DESC`,
      expenseParams
    );

    // Expense grand total
    const expenseGrandTotal = (await db.get(
      `SELECT COALESCE(SUM(e.amount), 0)::float8 AS total FROM expenses e ${expenseWhere}`,
      expenseParams
    )).total;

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
    const salarySummary = await db.get(
      `SELECT
         COALESCE(SUM(sp.amount), 0)::float8 AS total_amount,
         COALESCE(SUM(CASE WHEN sp.status = 'paid' THEN sp.amount ELSE 0 END), 0)::float8 AS total_paid,
         COALESCE(SUM(CASE WHEN sp.status = 'pending' THEN sp.amount ELSE 0 END), 0)::float8 AS total_pending,
         COALESCE(SUM(CASE WHEN sp.status = 'partial' THEN sp.amount ELSE 0 END), 0)::float8 AS total_partial,
         COUNT(*)::int AS total_records
       FROM salary_payments sp
       ${salaryWhere}`,
      salaryParams
    );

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

// ===========================================================================
//  MEMBER EXPENSE SUBMISSION & ADMIN APPROVAL WORKFLOW
// ===========================================================================

/**
 * GET /submit-expense - Form for members to submit expenses
 */
router.get('/submit-expense', ensureMemberOrAdmin, async (req, res) => {
  try {
    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

    res.render('finance/submit-expense', {
      kendras
    });
  } catch (err) {
    console.error('Submit expense form error:', err.message);
    req.flash('error', 'Could not load expense submission form');
    res.redirect('/finance');
  }
});

/**
 * POST /submit-expense - Submit expense for admin approval
 * Members submit expenses with status='pending' until admin approves
 */
router.post('/submit-expense', ensureMemberOrAdmin, upload.single('voucher_image'), async (req, res) => {
  try {
    const { kendra_id, category, description, amount, date, receipt_number } = req.body;
    const parsedAmount = parseFloat(amount);

    if (!category || !date || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please provide valid category, date, and amount (must be greater than 0)');
      return res.redirect('/finance/submit-expense');
    }

    const voucherImage = req.file ? await uploadFile(VOUCHER_BUCKET, 'voucher', req.file) : null;

    await db.run(
      `INSERT INTO expenses 
        (kendra_id, submitted_by, category, description, amount, date, receipt_number, voucher_image, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        kendra_id ? Number(kendra_id) : null,
        req.session.user.id,
        category,
        description || null,
        parsedAmount,
        date,
        receipt_number || null,
        voucherImage
      ]
    );

    req.flash('success', 'Expense submitted successfully! Waiting for admin approval.');
    res.redirect('/finance/my-submissions');
  } catch (err) {
    console.error('Submit expense error:', err.message);
    req.flash('error', 'Could not submit expense. Please try again.');
    res.redirect('/finance/submit-expense');
  }
});

/**
 * GET /my-submissions - View expenses submitted by current member
 */
router.get('/my-submissions', ensureMemberOrAdmin, async (req, res) => {
  try {
    const isAdmin = req.session.user.role === 'admin';
    
    if (isAdmin) {
      // For admin, show all pending/needs_correction expenses for review
      const expenses = await db.all(`
        SELECT e.*, k.name AS kendra_name, u.full_name AS submitted_by_name
        FROM expenses e
        LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
        LEFT JOIN users u ON e.submitted_by = u.id
        WHERE e.status IN ('pending', 'needs_correction')
        ORDER BY e.created_at DESC
      `);

      res.render('finance/approval-pending', {
        expenses,
        isAdmin: true
      });
    } else {
      // For members, show only their submitted expenses
      const expenses = await db.all(`
        SELECT e.*, k.name AS kendra_name
        FROM expenses e
        LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
        WHERE e.submitted_by = ?
        ORDER BY e.created_at DESC
      `, [req.session.user.id]);

      res.render('finance/my-submissions', {
        expenses,
        isAdmin: false
      });
    }
  } catch (err) {
    console.error('My submissions error:', err.message);
    req.flash('error', 'Could not load your submissions');
    res.redirect('/finance');
  }
});

/**
 * GET /expense/:id/approve-view - Admin view for approving/rejecting/correcting expense
 */
router.get('/expense/:id/approve-view', ensureAdmin, async (req, res) => {
  try {
    const expense = await db.get(`
      SELECT e.*, k.name AS kendra_name, u.full_name AS submitted_by_name
      FROM expenses e
      LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
      LEFT JOIN users u ON e.submitted_by = u.id
      WHERE e.id = ?
    `, [req.params.id]);

    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance/my-submissions');
    }

    res.render('finance/approve-expense', {
      expense
    });
  } catch (err) {
    console.error('Approve view error:', err.message);
    req.flash('error', 'Could not load expense for approval');
    res.redirect('/finance/my-submissions');
  }
});

/**
 * POST /expense/:id/approve - Admin approves an expense
 */
router.post('/expense/:id/approve', ensureAdmin, async (req, res) => {
  try {
    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance/my-submissions');
    }

    const approveDate = new Date().toISOString().split('T')[0];

    await db.run(`
      UPDATE expenses
      SET status = 'approved', 
          approved_by = ?,
          approved_date = ?,
          updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      req.session.user.full_name,
      approveDate,
      req.params.id
    ]);

    req.flash('success', `Expense #${req.params.id} approved successfully`);
    res.redirect('/finance/my-submissions');
  } catch (err) {
    console.error('Approve expense error:', err.message);
    req.flash('error', 'Could not approve expense. Please try again.');
    res.redirect('/finance/my-submissions');
  }
});

/**
 * POST /expense/:id/reject - Admin rejects an expense with reason
 */
router.post('/expense/:id/reject', ensureAdmin, async (req, res) => {
  try {
    const { reason } = req.body;
    
    if (!reason || reason.trim() === '') {
      req.flash('error', 'Please provide a reason for rejection');
      return res.redirect('/finance/expense/' + req.params.id + '/approve-view');
    }

    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance/my-submissions');
    }

    await db.run(`
      UPDATE expenses
      SET status = 'rejected',
          rejection_reason = ?,
          approved_by = ?,
          approved_date = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
          updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      reason,
      req.session.user.full_name,
      req.params.id
    ]);

    req.flash('success', `Expense #${req.params.id} rejected. Reason: ${reason}`);
    res.redirect('/finance/my-submissions');
  } catch (err) {
    console.error('Reject expense error:', err.message);
    req.flash('error', 'Could not reject expense. Please try again.');
    res.redirect('/finance/my-submissions');
  }
});

/**
 * POST /expense/:id/request-correction - Admin requests corrections to expense
 */
router.post('/expense/:id/request-correction', ensureAdmin, async (req, res) => {
  try {
    const { notes } = req.body;
    
    if (!notes || notes.trim() === '') {
      req.flash('error', 'Please provide correction notes');
      return res.redirect('/finance/expense/' + req.params.id + '/approve-view');
    }

    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance/my-submissions');
    }

    await db.run(`
      UPDATE expenses
      SET status = 'needs_correction',
          correction_notes = ?,
          approved_by = ?,
          approved_date = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
          updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      notes,
      req.session.user.full_name,
      req.params.id
    ]);

    req.flash('success', `Expense #${req.params.id} marked for correction. Member notified.`);
    res.redirect('/finance/my-submissions');
  } catch (err) {
    console.error('Request correction error:', err.message);
    req.flash('error', 'Could not request correction. Please try again.');
    res.redirect('/finance/my-submissions');
  }
});

/**
 * POST /expense/:id/resubmit - Member resubmits a corrected expense
 */
router.post('/expense/:id/resubmit', ensureMemberOrAdmin, upload.single('voucher_image'), async (req, res) => {
  try {
    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', [req.params.id]);
    if (!expense) {
      req.flash('error', 'Expense not found');
      return res.redirect('/finance/my-submissions');
    }

    if (expense.submitted_by !== req.session.user.id && req.session.user.role !== 'admin') {
      req.flash('error', 'You can only resubmit your own expenses');
      return res.redirect('/finance/my-submissions');
    }

    const { description, amount } = req.body;
    const parsedAmount = parseFloat(amount);

    if (!amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      req.flash('error', 'Please provide a valid amount');
      return res.redirect('/finance/my-submissions');
    }

    // Keep existing voucher if not uploading a new one
    const voucherImage = req.file
      ? await uploadFile(VOUCHER_BUCKET, 'voucher', req.file)
      : expense.voucher_image;

    await db.run(`
      UPDATE expenses
      SET description = ?,
          amount = ?,
          voucher_image = ?,
          status = 'pending',
          correction_notes = NULL,
          updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      description || expense.description,
      parsedAmount,
      voucherImage,
      req.params.id
    ]);

    req.flash('success', `Expense #${req.params.id} resubmitted for approval`);
    res.redirect('/finance/my-submissions');
  } catch (err) {
    console.error('Resubmit expense error:', err.message);
    req.flash('error', 'Could not resubmit expense. Please try again.');
    res.redirect('/finance/my-submissions');
  }
});

module.exports = router;

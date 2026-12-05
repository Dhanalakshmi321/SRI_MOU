/**
 * Authentication middleware for SRI MOURYA RURAL EDUCATION TRUST
 * Uses session-based authentication (req.session.user)
 */

/**
 * Ensure the user is authenticated.
 * Redirects to /auth/login if no active session.
 */
function ensureAuthenticated(req, res, next) {
  if (req.session && req.session.user) {
    return next();
  }
  req.flash('error', 'Please log in to access this page');
  res.redirect('/auth/login');
}

/**
 * Ensure the user has the admin role.
 * Must be used after ensureAuthenticated.
 */
function ensureAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') {
    return next();
  }
  req.flash('error', 'Access denied. Admin privileges required.');
  res.redirect('/dashboard');
}

/**
 * Ensure the user is either a teacher or an admin.
 * Must be used after ensureAuthenticated.
 */
function ensureTeacherOrAdmin(req, res, next) {
  if (
    req.session &&
    req.session.user &&
    (req.session.user.role === 'teacher' || req.session.user.role === 'admin')
  ) {
    return next();
  }
  req.flash('error', 'Access denied. Teacher or Admin privileges required.');
  res.redirect('/dashboard');
}

/**
 * Ensure the user is a member (can submit expenses).
 * Must be used after ensureAuthenticated.
 */
function ensureMember(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'member') {
    return next();
  }
  req.flash('error', 'Access denied. Member privileges required.');
  res.redirect('/dashboard');
}

/**
 * Ensure the user is a member or admin.
 * Must be used after ensureAuthenticated.
 */
function ensureMemberOrAdmin(req, res, next) {
  if (
    req.session &&
    req.session.user &&
    (req.session.user.role === 'member' || req.session.user.role === 'admin')
  ) {
    return next();
  }
  req.flash('error', 'Access denied. Member or Admin privileges required.');
  res.redirect('/dashboard');
}

/**
 * Ensure the user can use the attendance monitor (admin, coordinator, or teacher).
 * Must be used after ensureAuthenticated.
 */
function ensureAttendanceAccess(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'admin' || role === 'coordinator' || role === 'teacher') {
    return next();
  }
  req.flash('error', 'Access denied. Attendance is available to Admin, Coordinator and Teacher accounts.');
  res.redirect('/dashboard');
}

/**
 * Landing page for each role. Admin and Member start at the dashboard;
 * Teacher and Coordinator start at the attendance monitor.
 * Unknown roles go to logout so the redirect chain can never loop.
 */
function homePathFor(role) {
  if (role === 'admin' || role === 'member') return '/dashboard';
  if (role === 'teacher' || role === 'coordinator') return '/attendance';
  return '/auth/logout';
}

/**
 * Ensure the user can see the dashboard (admin and member only).
 * Must be used after ensureAuthenticated.
 */
function ensureDashboardAccess(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'admin' || role === 'member') {
    return next();
  }
  req.flash('info', 'The dashboard is available to Admin and Member accounts.');
  res.redirect(homePathFor(role));
}

/**
 * Ensure the user is an admin or a coordinator (can add expenses).
 * Must be used after ensureAuthenticated.
 */
function ensureAdminOrCoordinator(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'admin' || role === 'coordinator') {
    return next();
  }
  req.flash('error', 'Access denied. Admin or Coordinator privileges required.');
  res.redirect('/dashboard');
}

/**
 * Ensure the user can add expenses (admin, coordinator, or teacher).
 * Teachers are restricted to their own kendra in the route handlers.
 * Must be used after ensureAuthenticated.
 */
function ensureExpenseEntryAccess(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'admin' || role === 'coordinator' || role === 'teacher') {
    return next();
  }
  req.flash('error', 'Access denied. Expense entry is available to Admin, Coordinator and Teacher accounts.');
  res.redirect(homePathFor(role));
}

/**
 * Ensure the user can see salary payments (admin, coordinator, or teacher).
 * Row-level scope is applied in the route handlers.
 * Must be used after ensureAuthenticated.
 */
function ensureSalaryAccess(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'admin' || role === 'coordinator' || role === 'teacher') {
    return next();
  }
  req.flash('error', 'Access denied. Salary payments are available to Admin, Coordinator and Teacher accounts.');
  res.redirect(homePathFor(role));
}

/**
 * Block Teacher accounts from a page. Other roles, and logged-out visitors,
 * pass through to the route's own authentication check.
 */
function ensureNotTeacher(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'teacher') {
    req.flash('error', 'Access denied. This page is not available to Teacher accounts.');
    return res.redirect(homePathFor(role));
  }
  next();
}

/**
 * Reports are for Admin and Member accounts only; Teacher and Coordinator
 * accounts are sent back to their home page.
 */
function ensureReportAccess(req, res, next) {
  const role = req.session && req.session.user && req.session.user.role;
  if (role === 'teacher' || role === 'coordinator') {
    req.flash('error', 'Access denied. Reports are not available to your account.');
    return res.redirect(homePathFor(role));
  }
  next();
}

module.exports = {
  ensureNotTeacher,
  ensureReportAccess,
  ensureSalaryAccess,
  ensureExpenseEntryAccess,
  ensureAuthenticated,
  ensureAdmin,
  ensureTeacherOrAdmin,
  ensureMember,
  ensureMemberOrAdmin,
  ensureAttendanceAccess,
  ensureDashboardAccess,
  ensureAdminOrCoordinator,
  homePathFor
};


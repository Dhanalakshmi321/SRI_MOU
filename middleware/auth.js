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

module.exports = {
  ensureAuthenticated,
  ensureAdmin,
  ensureTeacherOrAdmin
};

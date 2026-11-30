const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

// GET /auth/login - render login page
router.get('/login', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  res.render('login');
});

// POST /auth/login - authenticate user
router.post('/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    req.flash('error', 'Please provide both username and password');
    return res.redirect('/auth/login');
  }

  try {
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);

    if (!user) {
      req.flash('error', 'Invalid username or password');
      return res.redirect('/auth/login');
    }

    if (user.is_active !== undefined && !user.is_active) {
      req.flash('error', 'Your account has been deactivated. Please contact an administrator.');
      return res.redirect('/auth/login');
    }

    const isMatch = bcrypt.compareSync(password, user.password);
    if (!isMatch) {
      req.flash('error', 'Invalid username or password');
      return res.redirect('/auth/login');
    }

    // Set session user data
    req.session.user = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      kendra_id: user.kendra_id
    };

    req.flash('success', 'Welcome back, ' + user.full_name + '!');
    res.redirect('/dashboard');
  } catch (err) {
    console.error('Login error:', err.message);
    req.flash('error', 'An error occurred during login. Please try again.');
    res.redirect('/auth/login');
  }
});

// GET /auth/logout - destroy session and redirect
router.get('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Logout error:', err.message);
    }
    res.redirect('/auth/login');
  });
});

// GET /auth/register - render register page (admin only)
router.get('/register', ensureAuthenticated, ensureAdmin, (req, res) => {
  try {
    const kendras = db.prepare('SELECT id, name FROM kendras WHERE is_active = 1 ORDER BY name').all();
    res.render('register', { kendras });
  } catch (err) {
    console.error('Register page error:', err.message);
    req.flash('error', 'Could not load registration page');
    res.redirect('/dashboard');
  }
});

// POST /auth/register - create new user (admin only)
router.post('/register', ensureAuthenticated, ensureAdmin, (req, res) => {
  const { username, password, confirm_password, full_name, role, kendra_id } = req.body;

  // Validation
  if (!username || !password || !full_name || !role) {
    req.flash('error', 'Please fill in all required fields');
    return res.redirect('/auth/register');
  }

  if (password.length < 6) {
    req.flash('error', 'Password must be at least 6 characters long');
    return res.redirect('/auth/register');
  }

  if (password !== confirm_password) {
    req.flash('error', 'Passwords do not match');
    return res.redirect('/auth/register');
  }

  try {
    // Check if username already exists
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) {
      req.flash('error', 'Username already exists');
      return res.redirect('/auth/register');
    }

    const hashedPassword = bcrypt.hashSync(password, 10);

    db.prepare(
      'INSERT INTO users (username, password, full_name, role, kendra_id) VALUES (?, ?, ?, ?, ?)'
    ).run(username, hashedPassword, full_name, role, kendra_id || null);

    req.flash('success', 'User "' + username + '" registered successfully');
    res.redirect('/auth/register');
  } catch (err) {
    console.error('Registration error:', err.message);
    req.flash('error', 'An error occurred during registration. Please try again.');
    res.redirect('/auth/register');
  }
});

// GET /auth/change-password - render change password form
router.get('/change-password', ensureAuthenticated, (req, res) => {
  res.render('change-password');
});

// POST /auth/change-password - change password with old password verification
router.post('/change-password', ensureAuthenticated, (req, res) => {
  const { old_password, new_password, confirm_password } = req.body;

  if (!old_password || !new_password || !confirm_password) {
    req.flash('error', 'Please fill in all fields');
    return res.redirect('/auth/change-password');
  }

  if (new_password.length < 6) {
    req.flash('error', 'New password must be at least 6 characters long');
    return res.redirect('/auth/change-password');
  }

  if (new_password !== confirm_password) {
    req.flash('error', 'New passwords do not match');
    return res.redirect('/auth/change-password');
  }

  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.user.id);

    if (!user) {
      req.flash('error', 'User not found');
      return res.redirect('/auth/change-password');
    }

    const isMatch = bcrypt.compareSync(old_password, user.password);
    if (!isMatch) {
      req.flash('error', 'Current password is incorrect');
      return res.redirect('/auth/change-password');
    }

    const hashedPassword = bcrypt.hashSync(new_password, 10);
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, user.id);

    req.flash('success', 'Password changed successfully');
    res.redirect('/auth/change-password');
  } catch (err) {
    console.error('Change password error:', err.message);
    req.flash('error', 'An error occurred while changing password. Please try again.');
    res.redirect('/auth/change-password');
  }
});

module.exports = router;

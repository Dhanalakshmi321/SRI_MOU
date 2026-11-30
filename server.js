require('dotenv').config();

const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const path = require('path');

const app = express();

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Body parser
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session configuration
app.use(session({
  secret: process.env.SESSION_SECRET || 'fallback-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));

// Flash messages
app.use(flash());

// Global middleware - pass user and flash messages to all views
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.success_msg = req.flash('success');
  res.locals.error_msg = req.flash('error');
  res.locals.info_msg = req.flash('info');
  next();
});

// Database initialization
require('./database/setup');

// Routes
app.use('/auth', require('./routes/auth'));
app.use('/dashboard', require('./routes/dashboard'));
app.use('/kendra', require('./routes/kendra'));
app.use('/students', require('./routes/students'));
app.use('/finance', require('./routes/finance'));
app.use('/meetings', require('./routes/meetings'));
app.use('/photos', require('./routes/photos'));
app.use('/reports', require('./routes/reports'));
app.use('/coordinators', require('./routes/coordinators'));

// Root redirect
app.get('/', (req, res) => {
  res.redirect('/dashboard');
});

// Error handler middleware
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  console.error(err.stack);
  res.status(err.status || 500).send(`
    <h1>Error</h1>
    <p>${err.message || 'Something went wrong!'}</p>
    <a href="/dashboard">Go to Dashboard</a>
    ${process.env.NODE_ENV === 'development' ? '<pre>' + err.stack + '</pre>' : ''}
  `);
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`SRI MOURYA RURAL EDUCATION TRUST server running on port ${PORT}`);
});

module.exports = app;

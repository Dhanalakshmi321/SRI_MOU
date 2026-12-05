require('dotenv').config();

const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const flash = require('connect-flash');
const path = require('path');
const db = require('./database/db');
const { setupDatabase } = require('./database/schema');

const app = express();

if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Body parser
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session configuration (stored in Supabase Postgres so logins survive restarts)
app.use(session({
  store: new pgSession({
    pool: db.pool,
    tableName: 'session',
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET || 'fallback-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
    secure: process.env.NODE_ENV === 'production'
  }
}));


// Flash messages
app.use(flash());

// Global middleware - pass user and flash messages to all views
const { homePathFor, ensureNotTeacher, ensureReportAccess } = require('./middleware/auth');
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.homePath = homePathFor(res.locals.user && res.locals.user.role);
  res.locals.success_msg = req.flash('success');
  res.locals.error_msg = req.flash('error');
  res.locals.info_msg = req.flash('info');
  next();
});

// Database initialization
// (schema is applied at startup in setupDatabase, see end of file)

// Routes
app.use('/auth', require('./routes/auth'));
app.use('/dashboard', require('./routes/dashboard'));
app.use('/kendra', require('./routes/kendra'));
app.use('/students', require('./routes/students'));
app.use('/finance', require('./routes/finance'));
app.use('/meetings', ensureNotTeacher, require('./routes/meetings'));
app.use('/photos', ensureNotTeacher, require('./routes/photos'));
app.use('/reports', ensureReportAccess, require('./routes/reports'));
app.use('/coordinators', require('./routes/coordinators'));
app.use('/attendance', require('./routes/attendance'));
app.use('/teacher-logins', require('./routes/teacher-logins'));

// Root redirect
app.get('/', (req, res) => {
  res.redirect('/auth/login');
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

// Start server once the Postgres schema is ready
const PORT = process.env.PORT || 3000;
setupDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`SRI MOURYA RURAL EDUCATION TRUST server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exit(1);
  });

module.exports = app;

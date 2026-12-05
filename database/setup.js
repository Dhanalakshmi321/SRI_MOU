/**
 * Database Setup for SRI MOURYA RURAL EDUCATION TRUST
 * Kalika Kendra Management System
 *
 * Creates all tables, indexes, and seeds initial data.
 * Uses better-sqlite3 (synchronous) with CommonJS modules.
 *
 * Run: node database/setup.js
 */

const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'sri_mourya.db');

function createDatabase() {
  const db = new Database(DB_PATH);

  // Enable WAL mode for better concurrent read performance
  db.pragma('journal_mode = WAL');
  // Enforce foreign key constraints
  db.pragma('foreign_keys = ON');

  // -------------------------------------------------------
  // 1. users
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT    NOT NULL UNIQUE,
      password      TEXT    NOT NULL,
      full_name     TEXT    NOT NULL,
      role          TEXT    NOT NULL CHECK (role IN ('admin', 'member', 'teacher', 'viewer')),
      kendra_id     INTEGER,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE SET NULL
    );
  `);

  // -------------------------------------------------------
  // 2. kalika_kendras
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS kalika_kendras (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      name            TEXT    NOT NULL,
      gram            TEXT    NOT NULL,
      taluka          TEXT    NOT NULL,
      jilla           TEXT    NOT NULL,
      state           TEXT    NOT NULL DEFAULT 'Karnataka',
      contact_number  TEXT,
      teacher_name    TEXT,
      teacher_contact TEXT,
      upi_number      TEXT,
      bank_name       TEXT,
      account_holder  TEXT,
      is_active       INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // -------------------------------------------------------
  // 3. students
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      kendra_id       INTEGER NOT NULL,
      name            TEXT    NOT NULL,
      father_name     TEXT,
      mother_name     TEXT,
      class           TEXT,
      age             INTEGER,
      gender          TEXT    CHECK (gender IN ('male', 'female', 'other')),
      enrollment_date TEXT    NOT NULL DEFAULT (date('now')),
      is_active       INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 4. student_performance
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_performance (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id      INTEGER NOT NULL,
      kendra_id       INTEGER NOT NULL,
      month           INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      year            INTEGER NOT NULL,
      test_score      REAL,
      max_score       REAL,
      grade           TEXT    CHECK (grade IN ('A', 'B', 'C', 'D', 'F')),
      attendance_days INTEGER,
      total_days      INTEGER,
      topics_covered  TEXT,
      remarks         TEXT,
      created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 5. expenses
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS expenses (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      kendra_id       INTEGER,
      submitted_by    INTEGER,
      category        TEXT    NOT NULL CHECK (category IN ('salary', 'travel', 'food', 'stationery', 'resources', 'meeting', 'other')),
      description     TEXT,
      amount          REAL    NOT NULL,
      date            TEXT    NOT NULL,
      receipt_number  TEXT,
      voucher_image   TEXT,
      status          TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'needs_correction')),
      approved_by     TEXT,
      approved_date   TEXT,
      rejection_reason TEXT,
      correction_notes TEXT,
      created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE SET NULL,
      FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // -------------------------------------------------------
  // 6. salary_payments
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS salary_payments (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      kendra_id           INTEGER NOT NULL,
      teacher_name        TEXT    NOT NULL,
      month               INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      year                INTEGER NOT NULL,
      amount              REAL    NOT NULL,
      payment_date        TEXT,
      payment_mode        TEXT    CHECK (payment_mode IN ('cash', 'upi', 'bank')),
      transaction_ref     TEXT,
      status              TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'partial')),
      signature_received  INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 7. meetings
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS meetings (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      title         TEXT    NOT NULL,
      meeting_date  TEXT    NOT NULL,
      venue         TEXT,
      agenda        TEXT,
      summary       TEXT,
      guests        TEXT,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // -------------------------------------------------------
  // 8. meeting_speeches
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS meeting_speeches (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id            INTEGER NOT NULL,
      speaker_name          TEXT    NOT NULL,
      speaker_designation   TEXT,
      topic                 TEXT,
      summary               TEXT,
      created_at            TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 9. meeting_photos
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS meeting_photos (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id    INTEGER NOT NULL,
      photo_path    TEXT    NOT NULL,
      caption       TEXT,
      uploaded_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 10. kendra_photos
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS kendra_photos (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      kendra_id     INTEGER NOT NULL,
      photo_path    TEXT    NOT NULL,
      caption       TEXT,
      photo_date    TEXT,
      uploaded_by   TEXT,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE CASCADE
    );
  `);

  // -------------------------------------------------------
  // 11. resource_papers
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS resource_papers (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      meeting_id        INTEGER,
      title             TEXT    NOT NULL,
      description       TEXT,
      file_path         TEXT,
      distributed_date  TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE SET NULL
    );
  `);

  // -------------------------------------------------------
  // 12. monthly_reports
  // -------------------------------------------------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS monthly_reports (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      kendra_id     INTEGER,
      month         INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      year          INTEGER NOT NULL,
      report_type   TEXT    NOT NULL CHECK (report_type IN ('kendra', 'trust', 'expense', 'monthly-summary')),
      generated_by  TEXT,
      file_path     TEXT,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (kendra_id) REFERENCES kalika_kendras(id) ON DELETE SET NULL
    );
  `);

  // -------------------------------------------------------
  // Indexes
  // -------------------------------------------------------
  db.exec(`
    -- users
    CREATE INDEX IF NOT EXISTS idx_users_username    ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_role        ON users(role);
    CREATE INDEX IF NOT EXISTS idx_users_kendra_id   ON users(kendra_id);

    -- kalika_kendras
    CREATE INDEX IF NOT EXISTS idx_kendras_jilla     ON kalika_kendras(jilla);
    CREATE INDEX IF NOT EXISTS idx_kendras_taluka    ON kalika_kendras(taluka);
    CREATE INDEX IF NOT EXISTS idx_kendras_active    ON kalika_kendras(is_active);

    -- students
    CREATE INDEX IF NOT EXISTS idx_students_kendra   ON students(kendra_id);
    CREATE INDEX IF NOT EXISTS idx_students_active   ON students(is_active);
    CREATE INDEX IF NOT EXISTS idx_students_class    ON students(class);

    -- student_performance
    CREATE INDEX IF NOT EXISTS idx_perf_student      ON student_performance(student_id);
    CREATE INDEX IF NOT EXISTS idx_perf_kendra       ON student_performance(kendra_id);
    CREATE INDEX IF NOT EXISTS idx_perf_month_year   ON student_performance(year, month);

    -- expenses
    CREATE INDEX IF NOT EXISTS idx_expenses_kendra   ON expenses(kendra_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
    CREATE INDEX IF NOT EXISTS idx_expenses_date     ON expenses(date);

    -- salary_payments
    CREATE INDEX IF NOT EXISTS idx_salary_kendra     ON salary_payments(kendra_id);
    CREATE INDEX IF NOT EXISTS idx_salary_month_year ON salary_payments(year, month);
    CREATE INDEX IF NOT EXISTS idx_salary_status     ON salary_payments(status);

    -- meetings
    CREATE INDEX IF NOT EXISTS idx_meetings_date     ON meetings(meeting_date);

    -- meeting_speeches
    CREATE INDEX IF NOT EXISTS idx_speeches_meeting  ON meeting_speeches(meeting_id);

    -- meeting_photos
    CREATE INDEX IF NOT EXISTS idx_mphotos_meeting   ON meeting_photos(meeting_id);

    -- kendra_photos
    CREATE INDEX IF NOT EXISTS idx_kphotos_kendra    ON kendra_photos(kendra_id);

    -- resource_papers
    CREATE INDEX IF NOT EXISTS idx_resources_meeting ON resource_papers(meeting_id);

    -- monthly_reports
    CREATE INDEX IF NOT EXISTS idx_reports_kendra    ON monthly_reports(kendra_id);
    CREATE INDEX IF NOT EXISTS idx_reports_period    ON monthly_reports(year, month);
    CREATE INDEX IF NOT EXISTS idx_reports_type      ON monthly_reports(report_type);
  `);

  // -------------------------------------------------------
  // Seed Data
  // -------------------------------------------------------
  seedData(db);

  console.log('Database setup completed successfully.');
  console.log('Database location:', DB_PATH);

  return db;
}

/**
 * Insert default admin user, sample kendras, and sample students.
 * Skips seeding if the admin user already exists (safe to re-run).
 */
function seedData(db) {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (existing) {
    console.log('Seed data already exists — skipping.');
    return;
  }

  console.log('Inserting seed data...');

  // --- Default admin user ---
  const hashedPassword = bcrypt.hashSync('admin123', 10);
  db.prepare(`
    INSERT INTO users (username, password, full_name, role, kendra_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('admin', hashedPassword, 'Trust Administrator', 'admin', null);

  // --- Sample Kalika Kendras ---
  const insertKendra = db.prepare(`
    INSERT INTO kalika_kendras
      (name, gram, taluka, jilla, state, contact_number, teacher_name, teacher_contact, upi_number, bank_name, account_holder, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const kendra1Id = insertKendra.run(
    'Kalika Kendra - Hirebaganal',
    'Hirebaganal',
    'Saundatti',
    'Belagavi',
    'Karnataka',
    '9876543210',
    'Smt. Lakshmi Patil',
    '9876543210',
    'lakshmipatil@upi',
    'Karnataka Gramin Bank',
    'Lakshmi R Patil',
    1
  ).lastInsertRowid;

  const kendra2Id = insertKendra.run(
    'Kalika Kendra - Honnalli',
    'Honnalli',
    'Mudhol',
    'Bagalkot',
    'Karnataka',
    '9123456780',
    'Sri. Basavaraj Kumbar',
    '9123456780',
    'basavaraj.kumbar@upi',
    'State Bank of India',
    'Basavaraj S Kumbar',
    1
  ).lastInsertRowid;

  // --- Teacher users for each kendra ---
  db.prepare(`
    INSERT INTO users (username, password, full_name, role, kendra_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('lakshmi.patil', bcrypt.hashSync('teacher123', 10), 'Smt. Lakshmi Patil', 'teacher', kendra1Id);

  db.prepare(`
    INSERT INTO users (username, password, full_name, role, kendra_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('basavaraj.kumbar', bcrypt.hashSync('teacher123', 10), 'Sri. Basavaraj Kumbar', 'teacher', kendra2Id);

  // --- Sample Member user (can submit expenses) ---
  db.prepare(`
    INSERT INTO users (username, password, full_name, role, kendra_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('harish.member', bcrypt.hashSync('member123', 10), 'Harish Kumar', 'member', kendra1Id);

  // --- Sample Viewer user (read-only access) ---
  db.prepare(`
    INSERT INTO users (username, password, full_name, role, kendra_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('viewer.user', bcrypt.hashSync('viewer123', 10), 'Viewer Account', 'viewer', null);

  // --- Sample Students for Kendra 1 (Hirebaganal) ---
  const insertStudent = db.prepare(`
    INSERT INTO students (kendra_id, name, father_name, mother_name, class, age, gender, enrollment_date, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const k1Students = [
    [kendra1Id, 'Renuka Goudar',    'Mallappa Goudar',    'Savitri Goudar',    '5th',  10, 'female', '2026-06-15', 1],
    [kendra1Id, 'Mahesh Navi',      'Irappa Navi',        'Basamma Navi',      '4th',   9, 'male',   '2026-06-15', 1],
    [kendra1Id, 'Priya Kamble',     'Shankar Kamble',     'Laxmi Kamble',      '6th',  11, 'female', '2026-06-20', 1],
    [kendra1Id, 'Ravi Halli',       'Ningappa Halli',     'Gangamma Halli',    '3rd',   8, 'male',   '2026-07-01', 1],
  ];

  // --- Sample Students for Kendra 2 (Honnalli) ---
  const k2Students = [
    [kendra2Id, 'Anjali Meti',      'Siddappa Meti',      'Parvati Meti',      '5th',  10, 'female', '2026-06-10', 1],
    [kendra2Id, 'Suresh Badiger',   'Hanumant Badiger',   'Yellamma Badiger',  '4th',   9, 'male',   '2026-06-10', 1],
    [kendra2Id, 'Deepa Pujar',      'Dyamanna Pujar',     'Mahadevi Pujar',    '6th',  11, 'female', '2026-06-18', 1],
    [kendra2Id, 'Veeresh Hadapad',  'Basappa Hadapad',    'Shantavva Hadapad', '3rd',   8, 'male',   '2026-07-05', 1],
  ];

  const insertStudents = db.transaction((students) => {
    for (const s of students) {
      insertStudent.run(...s);
    }
  });

  insertStudents(k1Students);
  insertStudents(k2Students);

  // --- Sample Performance Data (October 2026) ---
  const insertPerf = db.prepare(`
    INSERT INTO student_performance
      (student_id, kendra_id, month, year, test_score, max_score, grade, attendance_days, total_days, topics_covered, remarks)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Student IDs will be 1-8 since we just inserted them in order
  const perfData = [
    [1, kendra1Id, 10, 2026, 42, 50, 'A', 24, 26, 'Kannada reading, Basic arithmetic, Environmental science',   'Excellent progress in reading'],
    [2, kendra1Id, 10, 2026, 35, 50, 'B', 22, 26, 'Kannada alphabets, Number recognition, Drawing',            'Needs practice in writing'],
    [3, kendra1Id, 10, 2026, 38, 50, 'B', 25, 26, 'Kannada grammar, Fractions, India geography',               'Very attentive in class'],
    [4, kendra1Id, 10, 2026, 28, 50, 'C', 20, 26, 'Kannada stories, Counting, Shapes and colours',             'Improving steadily'],
    [5, kendra2Id, 10, 2026, 45, 50, 'A', 25, 26, 'Kannada reading, Multiplication, Science experiments',      'Top performer in the kendra'],
    [6, kendra2Id, 10, 2026, 30, 50, 'C', 18, 26, 'Kannada alphabets, Addition-Subtraction, Nature study',     'Irregular attendance due to harvest season'],
    [7, kendra2Id, 10, 2026, 40, 50, 'A', 24, 26, 'Kannada essay writing, Division, Indian history',           'Shows leadership qualities'],
    [8, kendra2Id, 10, 2026, 32, 50, 'B', 22, 26, 'Kannada reading basics, Number patterns, Art and craft',    'Enthusiastic learner'],
  ];

  const insertPerformance = db.transaction((records) => {
    for (const r of records) {
      insertPerf.run(...r);
    }
  });

  insertPerformance(perfData);

  // --- A sample meeting ---
  const meetingResult = db.prepare(`
    INSERT INTO meetings (title, meeting_date, venue, agenda, summary, guests)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    'Quarterly Review - Q3 2026',
    '2026-10-15',
    'Trust Office, Belagavi',
    'Review of Kalika Kendra performance; Teacher feedback; Budget planning for next quarter',
    'All kendras showed improvement in student attendance. New teaching materials approved. Budget allocated for two additional kendras.',
    JSON.stringify([
      { name: 'Sri. Ramesh Desai', designation: 'Trust President' },
      { name: 'Smt. Meera Kulkarni', designation: 'Education Coordinator' },
      { name: 'Sri. Vinayak Hegde', designation: 'District Education Officer' }
    ])
  );

  // --- Sample expenses ---
  const insertExpense = db.prepare(`
    INSERT INTO expenses (kendra_id, category, description, amount, date, receipt_number, approved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertExpense.run(kendra1Id, 'stationery',  'Notebooks and pens for students',         1200.00, '2026-10-05', 'REC-2026-001', 'Trust Administrator');
  insertExpense.run(kendra1Id, 'salary',       'Teacher salary - October 2026',           8000.00, '2026-10-31', 'REC-2026-002', 'Trust Administrator');
  insertExpense.run(kendra2Id, 'stationery',   'Charts and drawing materials',             800.00, '2026-10-08', 'REC-2026-003', 'Trust Administrator');
  insertExpense.run(kendra2Id, 'salary',        'Teacher salary - October 2026',           8000.00, '2026-10-31', 'REC-2026-004', 'Trust Administrator');
  insertExpense.run(null,      'meeting',       'Quarterly review meeting arrangements',   3500.00, '2026-10-15', 'REC-2026-005', 'Trust Administrator');
  insertExpense.run(null,      'travel',        'Travel to kendras for inspection',        2200.00, '2026-10-20', 'REC-2026-006', 'Trust Administrator');

  // --- Sample salary payment ---
  const insertSalary = db.prepare(`
    INSERT INTO salary_payments
      (kendra_id, teacher_name, month, year, amount, payment_date, payment_mode, transaction_ref, status, signature_received)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertSalary.run(kendra1Id, 'Smt. Lakshmi Patil',     10, 2026, 8000.00, '2026-10-31', 'upi',  'UPI-20261031-001', 'paid', 1);
  insertSalary.run(kendra2Id, 'Sri. Basavaraj Kumbar',   10, 2026, 8000.00, '2026-10-31', 'bank', 'NEFT-20261031-002', 'paid', 1);

  console.log('Seed data inserted:');
  console.log('  - 1 admin user (username: admin, password: admin123)');
  console.log('  - 1 member user (username: harish.member, password: member123)');
  console.log('  - 1 viewer user (username: viewer.user, password: viewer123)');
  console.log('  - 2 teacher users');
  console.log('  - 2 Kalika Kendras');
  console.log('  - 8 students (4 per kendra)');
  console.log('  - 8 performance records');
  console.log('  - 6 expense records');
  console.log('  - 2 salary payment records');
  console.log('  - 1 meeting record');
}

/**
 * Returns the database instance (singleton).
 * Creates tables and seeds data on first run.
 */
let _db = null;
function getDatabase() {
  if (!_db) {
    _db = createDatabase();
  }
  return _db;
}

// Run setup when executed directly
if (require.main === module) {
  const db = createDatabase();
  db.close();
  console.log('\nSetup complete. You can now start the server with: npm start');
}

// Export the db instance directly (singleton)
module.exports = getDatabase();

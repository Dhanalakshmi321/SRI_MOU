const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAttendanceAccess } = require('../middleware/auth');

const STATUSES = ['present', 'absent', 'leave'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KENDRA_COLUMNS = 'k.id, k.name, k.gram, k.taluka, k.jilla, k.teacher_name';

router.use(ensureAuthenticated, ensureAttendanceAccess);

function pad(n) {
  return String(n).padStart(2, '0');
}

// Today's date in India (YYYY-MM-DD), used as the default for daily attendance
function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

// Kendras this user may see or mark:
// admin = all, taluka sayojak = kendras in their taluka, jilla sayojak = kendras in their jilla,
// teacher = their own kendra only.
async function getScopedKendras(user) {
  if (user.role === 'admin') {
    return db.all(`SELECT ${KENDRA_COLUMNS} FROM kalika_kendras k WHERE k.is_active = 1 ORDER BY k.taluka, k.name`, []);
  }
  if (user.role === 'teacher') {
    if (!user.kendra_id) return [];
    return db.all(`SELECT ${KENDRA_COLUMNS} FROM kalika_kendras k WHERE k.id = ? AND k.is_active = 1`, [user.kendra_id]);
  }
  if (user.role === 'coordinator') {
    const coordinator = await db.get('SELECT * FROM coordinators WHERE user_id = ? AND is_active = 1', [user.id]);
    if (!coordinator) return [];
    if (coordinator.role === 'taluka_sayojak') {
      return db.all(`SELECT ${KENDRA_COLUMNS} FROM kalika_kendras k WHERE k.taluka = ? AND k.is_active = 1 ORDER BY k.name`, [coordinator.taluka]);
    }
    return db.all(`SELECT ${KENDRA_COLUMNS} FROM kalika_kendras k WHERE k.jilla = ? AND k.is_active = 1 ORDER BY k.taluka, k.name`, [coordinator.jilla]);
  }
  return [];
}

// GET / - Daily attendance page
router.get('/', async (req, res) => {
  try {
    const user = req.session.user;
    const date = DATE_RE.test(req.query.date || '') ? req.query.date : todayIST();
    const kendras = await getScopedKendras(user);
    const records = kendras.length
      ? await db.all('SELECT kendra_id, status, remarks FROM teacher_attendance WHERE attendance_date = ?', [date])
      : [];
    const recordByKendra = new Map(records.map(r => [r.kendra_id, r]));

    const rows = kendras.map(k => ({
      ...k,
      status: recordByKendra.get(k.id) ? recordByKendra.get(k.id).status : '',
      remarks: recordByKendra.get(k.id) ? recordByKendra.get(k.id).remarks || '' : ''
    }));
    const counts = {
      present: rows.filter(r => r.status === 'present').length,
      absent: rows.filter(r => r.status === 'absent').length,
      leave: rows.filter(r => r.status === 'leave').length,
      unmarked: rows.filter(r => !r.status).length
    };

    res.render('attendance/daily', {
      currentPage: 'attendance',
      date,
      rows,
      counts,
      canMark: user.role !== 'teacher'
    });
  } catch (err) {
    console.error('Attendance daily error:', err.message);
    req.flash('error', 'Could not load attendance');
    res.redirect('/dashboard');
  }
});

// POST /mark - Save attendance for a date (admin and coordinators only)
router.post('/mark', async (req, res) => {
  const user = req.session.user;
  const date = req.body.date;
  const back = '/attendance?date=' + encodeURIComponent(date || '');

  if (user.role === 'teacher') {
    req.flash('error', 'Teachers can view attendance but cannot mark it');
    return res.redirect(back);
  }
  if (!DATE_RE.test(date || '')) {
    req.flash('error', 'Please choose a valid date');
    return res.redirect('/attendance');
  }

  try {
    const allowedIds = new Set((await getScopedKendras(user)).map(k => String(k.id)));
    // Field names are status_<id> / remarks_<id>; bracket names like status[1] are parsed into arrays by qs
    const statuses = {};
    const remarks = {};
    for (const [key, value] of Object.entries(req.body)) {
      const m = /^(status|remarks)_(\d+)$/.exec(key);
      if (m) (m[1] === 'status' ? statuses : remarks)[m[2]] = value;
    }
    const now = "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')";

    let saved = 0;
    await db.transaction(async tx => {
      for (const kendraId of Object.keys(statuses)) {
        const status = statuses[kendraId];
        if (!allowedIds.has(kendraId) || !STATUSES.includes(status)) continue;
        await tx.run(`
          INSERT INTO teacher_attendance (kendra_id, attendance_date, status, marked_by, remarks)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (kendra_id, attendance_date) DO UPDATE SET
            status = EXCLUDED.status,
            marked_by = EXCLUDED.marked_by,
            remarks = EXCLUDED.remarks,
            updated_at = ${now}
        `, [kendraId, date, status, user.username, (remarks[kendraId] || '').trim() || null]);
        saved++;
      }
    });

    req.flash('success', saved ? `Attendance saved for ${saved} kendra(s)` : 'No attendance selected to save');
    res.redirect(back);
  } catch (err) {
    console.error('Attendance save error:', err.message);
    req.flash('error', 'Could not save attendance');
    res.redirect(back);
  }
});

// GET /register - Monthly register (teachers as rows, days as columns)
router.get('/register', async (req, res) => {
  try {
    const today = todayIST().split('-');
    const month = Math.min(12, Math.max(1, parseInt(req.query.month, 10) || parseInt(today[1], 10)));
    const year = parseInt(req.query.year, 10) || parseInt(today[0], 10);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const start = `${year}-${pad(month)}-01`;
    const end = `${year}-${pad(month)}-${pad(daysInMonth)}`;

    const kendras = await getScopedKendras(req.session.user);
    const records = kendras.length
      ? await db.all('SELECT kendra_id, attendance_date, status FROM teacher_attendance WHERE attendance_date >= ? AND attendance_date <= ?', [start, end])
      : [];

    const codeByStatus = { present: 'P', absent: 'A', leave: 'L' };
    const grid = new Map();
    for (const k of kendras) {
      grid.set(k.id, { ...k, days: Array(daysInMonth).fill(''), present: 0, absent: 0, leave: 0 });
    }
    for (const r of records) {
      const row = grid.get(r.kendra_id);
      if (!row) continue;
      const day = parseInt(r.attendance_date.slice(8, 10), 10);
      row.days[day - 1] = codeByStatus[r.status];
      row[r.status]++;
    }

    res.render('attendance/register', {
      currentPage: 'attendance',
      month,
      year,
      daysInMonth,
      rows: [...grid.values()],
      filters: { month, year }
    });
  } catch (err) {
    console.error('Attendance register error:', err.message);
    req.flash('error', 'Could not load attendance register');
    res.redirect('/attendance');
  }
});

module.exports = router;

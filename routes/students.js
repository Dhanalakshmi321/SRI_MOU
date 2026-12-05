const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAdmin, ensureTeacherOrAdmin } = require('../middleware/auth');

// All student routes require authentication
router.use(ensureAuthenticated);

// -------------------------------------------------------
// Helper: calculate grade from score percentage
// -------------------------------------------------------
function calculateGrade(testScore, maxScore) {
  if (!maxScore || maxScore <= 0) return null;
  const pct = (testScore / maxScore) * 100;
  if (pct >= 90) return 'A';
  if (pct >= 75) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 40) return 'D';
  return 'F';
}

// -------------------------------------------------------
// 1. GET / - List all students with filters
// -------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const { kendra_id, class: studentClass, search, active } = req.query;
    const user = req.session.user;

    // Fetch kendras for filter dropdown
    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

    // Build query dynamically
    let sql = `
      SELECT s.id, s.name, s.class, s.age, s.gender, s.is_active,
             s.enrollment_date, s.kendra_id,
             k.name AS kendra_name,
             (SELECT sp.grade FROM student_performance sp
              WHERE sp.student_id = s.id
              ORDER BY sp.year DESC, sp.month DESC
              LIMIT 1) AS latest_grade
      FROM students s
      LEFT JOIN kalika_kendras k ON s.kendra_id = k.id
      WHERE 1=1
    `;
    const params = [];

    // Teachers can only see students from their own kendra
    if (user.role === 'teacher' && user.kendra_id) {
      sql += ' AND s.kendra_id = ?';
      params.push(user.kendra_id);
    } else if (kendra_id) {
      sql += ' AND s.kendra_id = ?';
      params.push(kendra_id);
    }

    if (studentClass) {
      sql += ' AND s.class = ?';
      params.push(studentClass);
    }

    if (search) {
      sql += ' AND (s.name ILIKE ? OR s.father_name ILIKE ? OR s.mother_name ILIKE ?)';
      const searchPattern = '%' + search + '%';
      params.push(searchPattern, searchPattern, searchPattern);
    }

    // Filter by active status (default: show active only)
    if (active === '0') {
      sql += ' AND s.is_active = 0';
    } else if (active === 'all') {
      // show all, no filter
    } else {
      sql += ' AND s.is_active = 1';
    }

    sql += ' ORDER BY k.name, s.name';

    const students = await db.all(sql, params);

    res.render('students/list', {
      students,
      kendras,
      filters: {
        kendra_id: kendra_id || '',
        class: studentClass || '',
        search: search || '',
        active: active || '1'
      }
    });
  } catch (err) {
    console.error('Student list error:', err.message);
    req.flash('error', 'Could not load student list');
    res.redirect('/dashboard');
  }
});

// -------------------------------------------------------
// 2. GET /add - Add student form (teacher or admin)
// -------------------------------------------------------
router.get('/add', ensureTeacherOrAdmin, async (req, res) => {
  try {
    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

    res.render('students/form', {
      mode: 'add',
      student: {
        kendra_id: req.session.user.kendra_id || '',
        name: '',
        father_name: '',
        mother_name: '',
        class: '',
        age: '',
        gender: '',
        enrollment_date: new Date().toISOString().split('T')[0]
      },
      kendras
    });
  } catch (err) {
    console.error('Add student form error:', err.message);
    req.flash('error', 'Could not load add student form');
    res.redirect('/students');
  }
});

// -------------------------------------------------------
// 3. POST /add - Create student
// -------------------------------------------------------
router.post('/add', ensureTeacherOrAdmin, async (req, res) => {
  const { name, kendra_id, father_name, mother_name, class: studentClass, age, gender, enrollment_date } = req.body;

  // Validation
  if (!name || !name.trim()) {
    req.flash('error', 'Student name is required');
    return res.redirect('/students/add');
  }
  if (!kendra_id) {
    req.flash('error', 'Kalika Kendra is required');
    return res.redirect('/students/add');
  }
  if (!studentClass || !studentClass.trim()) {
    req.flash('error', 'Class is required');
    return res.redirect('/students/add');
  }

  // For teachers, enforce their own kendra
  const effectiveKendraId = (req.session.user.role === 'teacher' && req.session.user.kendra_id)
    ? req.session.user.kendra_id
    : kendra_id;

  try {
    await db.run(`
      INSERT INTO students (kendra_id, name, father_name, mother_name, class, age, gender, enrollment_date, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `, [
      effectiveKendraId,
      name.trim(),
      father_name ? father_name.trim() : null,
      mother_name ? mother_name.trim() : null,
      studentClass.trim(),
      age ? parseInt(age, 10) : null,
      gender || null,
      enrollment_date || new Date().toISOString().split('T')[0]
    ]);

    req.flash('success', 'Student "' + name.trim() + '" added successfully');
    res.redirect('/students');
  } catch (err) {
    console.error('Add student error:', err.message);
    req.flash('error', 'Could not add student. Please try again.');
    res.redirect('/students/add');
  }
});

// -------------------------------------------------------
// 9. GET /bulk-performance/:kendraId - Bulk performance form
//    (placed before /:id to avoid route conflict)
// -------------------------------------------------------
router.get('/bulk-performance/:kendraId', ensureTeacherOrAdmin, async (req, res) => {
  try {
    const kendraId = req.params.kendraId;
    const user = req.session.user;

    // Teachers can only add bulk performance for their own kendra
    if (user.role === 'teacher' && user.kendra_id && String(user.kendra_id) !== String(kendraId)) {
      req.flash('error', 'You can only manage performance for your own Kalika Kendra');
      return res.redirect('/students');
    }

    const kendra = await db.get('SELECT * FROM kalika_kendras WHERE id = ?', [kendraId]);
    if (!kendra) {
      req.flash('error', 'Kalika Kendra not found');
      return res.redirect('/students');
    }

    const students = await db.all(
      'SELECT id, name, class FROM students WHERE kendra_id = ? AND is_active = 1 ORDER BY name',
      [kendraId]
    );

    const now = new Date();
    res.render('students/bulk-performance', {
      kendra,
      students,
      currentMonth: now.getMonth() + 1,
      currentYear: now.getFullYear()
    });
  } catch (err) {
    console.error('Bulk performance form error:', err.message);
    req.flash('error', 'Could not load bulk performance form');
    res.redirect('/students');
  }
});

// -------------------------------------------------------
// 10. POST /bulk-performance/:kendraId - Save bulk performance
// -------------------------------------------------------
router.post('/bulk-performance/:kendraId', ensureTeacherOrAdmin, async (req, res) => {
  const kendraId = req.params.kendraId;
  const user = req.session.user;

  // Teachers can only add bulk performance for their own kendra
  if (user.role === 'teacher' && user.kendra_id && String(user.kendra_id) !== String(kendraId)) {
    req.flash('error', 'You can only manage performance for your own Kalika Kendra');
    return res.redirect('/students');
  }

  const { month, year, student_id, test_score, max_score, attendance_days, total_days, topics_covered, remarks } = req.body;

  if (!month || !year) {
    req.flash('error', 'Month and year are required');
    return res.redirect('/students/bulk-performance/' + kendraId);
  }

  if (!student_id || !Array.isArray(student_id)) {
    req.flash('error', 'No student data submitted');
    return res.redirect('/students/bulk-performance/' + kendraId);
  }

  try {
    await db.transaction(async (tx) => {
      for (let i = 0; i < student_id.length; i++) {
        const sid = student_id[i];
        const score = test_score[i] ? parseFloat(test_score[i]) : null;
        const maxScr = max_score[i] ? parseFloat(max_score[i]) : null;
        const attDays = attendance_days[i] ? parseInt(attendance_days[i], 10) : null;
        const totDays = total_days[i] ? parseInt(total_days[i], 10) : null;
        const topics = topics_covered[i] || null;
        const remark = remarks[i] || null;

        const grade = (score !== null && maxScr !== null) ? calculateGrade(score, maxScr) : null;

        await tx.run(`
          INSERT INTO student_performance
            (student_id, kendra_id, month, year, test_score, max_score, grade, attendance_days, total_days, topics_covered, remarks)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          sid,
          kendraId,
          parseInt(month, 10),
          parseInt(year, 10),
          score,
          maxScr,
          grade,
          attDays,
          totDays,
          topics,
          remark
        ]);
      }
    });

    req.flash('success', 'Performance records saved for ' + student_id.length + ' students');
    res.redirect('/kendra/' + kendraId);
  } catch (err) {
    console.error('Bulk performance save error:', err.message);
    req.flash('error', 'Could not save performance records. Please try again.');
    res.redirect('/students/bulk-performance/' + kendraId);
  }
});

// -------------------------------------------------------
// 4. GET /:id - View student profile
// -------------------------------------------------------
router.get('/:id', async (req, res) => {
  try {
    const studentId = req.params.id;
    const user = req.session.user;

    // Fetch student with kendra info
    const student = await db.get(`
      SELECT s.*, k.name AS kendra_name, k.gram, k.taluka, k.jilla,
             k.teacher_name AS kendra_teacher
      FROM students s
      LEFT JOIN kalika_kendras k ON s.kendra_id = k.id
      WHERE s.id = ?
    `, [studentId]);

    if (!student) {
      req.flash('error', 'Student not found');
      return res.redirect('/students');
    }

    // Teachers can only view students from their own kendra
    if (user.role === 'teacher' && user.kendra_id && student.kendra_id !== user.kendra_id) {
      req.flash('error', 'You can only view students from your own Kalika Kendra');
      return res.redirect('/students');
    }

    // Fetch performance history ordered by year desc, month desc
    const performance = await db.all(`
      SELECT * FROM student_performance
      WHERE student_id = ?
      ORDER BY year DESC, month DESC
    `, [studentId]);

    // Calculate average grade and attendance percentage
    let avgAttendance = null;
    let gradeDistribution = { A: 0, B: 0, C: 0, D: 0, F: 0 };
    let totalAttDays = 0;
    let totalPossibleDays = 0;

    for (const p of performance) {
      if (p.grade) {
        gradeDistribution[p.grade] = (gradeDistribution[p.grade] || 0) + 1;
      }
      if (p.attendance_days !== null && p.total_days !== null && p.total_days > 0) {
        totalAttDays += p.attendance_days;
        totalPossibleDays += p.total_days;
      }
    }

    if (totalPossibleDays > 0) {
      avgAttendance = (totalAttDays / totalPossibleDays) * 100;
    }

    // Determine most frequent grade as "average grade"
    let avgGrade = null;
    if (performance.length > 0) {
      const gradeEntries = Object.entries(gradeDistribution).filter(([, count]) => count > 0);
      if (gradeEntries.length > 0) {
        gradeEntries.sort((a, b) => b[1] - a[1]);
        avgGrade = gradeEntries[0][0];
      }
    }

    // Calculate average score percentage
    let avgScore = null;
    const scoredPerf = performance.filter(p => p.test_score != null && p.max_score > 0);
    if (scoredPerf.length > 0) {
      const totalPct = scoredPerf.reduce((sum, p) => sum + (p.test_score / p.max_score) * 100, 0);
      avgScore = totalPct / scoredPerf.length;
    }

    res.render('students/view', {
      student,
      performance,
      avgScore,
      avgAttendance,
      avgGrade,
      gradeDistribution
    });
  } catch (err) {
    console.error('View student error:', err.message);
    req.flash('error', 'Could not load student profile');
    res.redirect('/students');
  }
});

// -------------------------------------------------------
// 5. GET /:id/edit - Edit student form
// -------------------------------------------------------
router.get('/:id/edit', ensureTeacherOrAdmin, async (req, res) => {
  try {
    const studentId = req.params.id;
    const user = req.session.user;

    const student = await db.get('SELECT * FROM students WHERE id = ?', [studentId]);
    if (!student) {
      req.flash('error', 'Student not found');
      return res.redirect('/students');
    }

    // Teachers can only edit students from their own kendra
    if (user.role === 'teacher' && user.kendra_id && student.kendra_id !== user.kendra_id) {
      req.flash('error', 'You can only edit students from your own Kalika Kendra');
      return res.redirect('/students');
    }

    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

    res.render('students/form', {
      mode: 'edit',
      student,
      kendras
    });
  } catch (err) {
    console.error('Edit student form error:', err.message);
    req.flash('error', 'Could not load edit form');
    res.redirect('/students');
  }
});

// -------------------------------------------------------
// 6. POST /:id/edit - Update student
// -------------------------------------------------------
router.post('/:id/edit', ensureTeacherOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  const user = req.session.user;
  const { name, kendra_id, father_name, mother_name, class: studentClass, age, gender, enrollment_date, is_active } = req.body;

  // Validation
  if (!name || !name.trim()) {
    req.flash('error', 'Student name is required');
    return res.redirect('/students/' + studentId + '/edit');
  }
  if (!kendra_id) {
    req.flash('error', 'Kalika Kendra is required');
    return res.redirect('/students/' + studentId + '/edit');
  }
  if (!studentClass || !studentClass.trim()) {
    req.flash('error', 'Class is required');
    return res.redirect('/students/' + studentId + '/edit');
  }

  try {
    const existing = await db.get('SELECT * FROM students WHERE id = ?', [studentId]);
    if (!existing) {
      req.flash('error', 'Student not found');
      return res.redirect('/students');
    }

    // Teachers can only edit students from their own kendra
    if (user.role === 'teacher' && user.kendra_id && existing.kendra_id !== user.kendra_id) {
      req.flash('error', 'You can only edit students from your own Kalika Kendra');
      return res.redirect('/students');
    }

    // For teachers, enforce their own kendra
    const effectiveKendraId = (user.role === 'teacher' && user.kendra_id)
      ? user.kendra_id
      : kendra_id;

    await db.run(`
      UPDATE students
      SET kendra_id = ?, name = ?, father_name = ?, mother_name = ?,
          class = ?, age = ?, gender = ?, enrollment_date = ?,
          is_active = ?, updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      WHERE id = ?
    `, [
      effectiveKendraId,
      name.trim(),
      father_name ? father_name.trim() : null,
      mother_name ? mother_name.trim() : null,
      studentClass.trim(),
      age ? parseInt(age, 10) : null,
      gender || null,
      enrollment_date || existing.enrollment_date,
      is_active !== undefined ? parseInt(is_active, 10) : existing.is_active,
      studentId
    ]);

    req.flash('success', 'Student "' + name.trim() + '" updated successfully');
    res.redirect('/students/' + studentId);
  } catch (err) {
    console.error('Update student error:', err.message);
    req.flash('error', 'Could not update student. Please try again.');
    res.redirect('/students/' + studentId + '/edit');
  }
});

// -------------------------------------------------------
// 7. GET /:id/performance/add - Add performance form
// -------------------------------------------------------
router.get('/:id/performance/add', ensureTeacherOrAdmin, async (req, res) => {
  try {
    const studentId = req.params.id;
    const user = req.session.user;

    const student = await db.get(`
      SELECT s.*, k.name AS kendra_name
      FROM students s
      LEFT JOIN kalika_kendras k ON s.kendra_id = k.id
      WHERE s.id = ?
    `, [studentId]);

    if (!student) {
      req.flash('error', 'Student not found');
      return res.redirect('/students');
    }

    // Teachers can only add performance for students in their own kendra
    if (user.role === 'teacher' && user.kendra_id && student.kendra_id !== user.kendra_id) {
      req.flash('error', 'You can only manage performance for students in your own Kalika Kendra');
      return res.redirect('/students');
    }

    const now = new Date();
    res.render('students/performance-form', {
      student,
      performance: {
        month: now.getMonth() + 1,
        year: now.getFullYear(),
        test_score: '',
        max_score: '',
        attendance_days: '',
        total_days: '',
        topics_covered: '',
        remarks: ''
      }
    });
  } catch (err) {
    console.error('Performance form error:', err.message);
    req.flash('error', 'Could not load performance form');
    res.redirect('/students');
  }
});

// -------------------------------------------------------
// 8. POST /:id/performance/add - Save performance record
// -------------------------------------------------------
router.post('/:id/performance/add', ensureTeacherOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  const user = req.session.user;
  const { month, year, test_score, max_score, attendance_days, total_days, topics_covered, remarks } = req.body;

  if (!month || !year) {
    req.flash('error', 'Month and year are required');
    return res.redirect('/students/' + studentId + '/performance/add');
  }

  try {
    const student = await db.get('SELECT * FROM students WHERE id = ?', [studentId]);
    if (!student) {
      req.flash('error', 'Student not found');
      return res.redirect('/students');
    }

    // Teachers can only add performance for students in their own kendra
    if (user.role === 'teacher' && user.kendra_id && student.kendra_id !== user.kendra_id) {
      req.flash('error', 'You can only manage performance for students in your own Kalika Kendra');
      return res.redirect('/students');
    }

    const score = test_score ? parseFloat(test_score) : null;
    const maxScr = max_score ? parseFloat(max_score) : null;
    const grade = (score !== null && maxScr !== null) ? calculateGrade(score, maxScr) : null;

    await db.run(`
      INSERT INTO student_performance
        (student_id, kendra_id, month, year, test_score, max_score, grade, attendance_days, total_days, topics_covered, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      studentId,
      student.kendra_id,
      parseInt(month, 10),
      parseInt(year, 10),
      score,
      maxScr,
      grade,
      attendance_days ? parseInt(attendance_days, 10) : null,
      total_days ? parseInt(total_days, 10) : null,
      topics_covered || null,
      remarks || null
    ]);

    req.flash('success', 'Performance record added successfully');
    res.redirect('/students/' + studentId);
  } catch (err) {
    console.error('Add performance error:', err.message);
    req.flash('error', 'Could not save performance record. Please try again.');
    res.redirect('/students/' + studentId + '/performance/add');
  }
});

module.exports = router;

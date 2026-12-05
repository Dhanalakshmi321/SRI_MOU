const express = require('express');
const router = express.Router();
const db = require('../database/db');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');
const { supabase, objectPathFromUrl } = require('../lib/storage');
const PDFDocument = require('pdfkit');

// All report routes require authentication
router.use(ensureAuthenticated);

// Month names for display
const MONTH_NAMES = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

// -------------------------------------------------------
// Helper: draw a horizontal line across the page
// -------------------------------------------------------
function drawHorizontalLine(doc, y, startX, endX) {
  doc.strokeColor('#333333')
    .lineWidth(0.5)
    .moveTo(startX, y)
    .lineTo(endX, y)
    .stroke();
}

// -------------------------------------------------------
// Helper: draw a table with headers and rows
// -------------------------------------------------------
function drawTable(doc, startX, startY, headers, rows, colWidths) {
  const rowHeight = 20;
  const cellPadding = 5;
  const tableWidth = colWidths.reduce((sum, w) => sum + w, 0);

  // Draw header background
  doc.fillColor('#2c3e50')
    .rect(startX, startY, tableWidth, rowHeight)
    .fill();

  // Draw header text
  let xPos = startX;
  headers.forEach((header, i) => {
    doc.fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(header, xPos + cellPadding, startY + 5, {
        width: colWidths[i] - cellPadding * 2,
        align: 'left'
      });
    xPos += colWidths[i];
  });

  // Draw header bottom line
  drawHorizontalLine(doc, startY + rowHeight, startX, startX + tableWidth);

  // Draw data rows
  let currentY = startY + rowHeight;
  rows.forEach((row, rowIndex) => {
    // Check if we need a new page
    if (currentY + rowHeight > doc.page.height - 60) {
      doc.addPage();
      currentY = 50;

      // Redraw header on new page
      doc.fillColor('#2c3e50')
        .rect(startX, currentY, tableWidth, rowHeight)
        .fill();

      xPos = startX;
      headers.forEach((header, i) => {
        doc.fillColor('#ffffff')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(header, xPos + cellPadding, currentY + 5, {
            width: colWidths[i] - cellPadding * 2,
            align: 'left'
          });
        xPos += colWidths[i];
      });

      drawHorizontalLine(doc, currentY + rowHeight, startX, startX + tableWidth);
      currentY += rowHeight;
    }

    // Alternate row background
    if (rowIndex % 2 === 0) {
      doc.fillColor('#f8f9fa')
        .rect(startX, currentY, tableWidth, rowHeight)
        .fill();
    }

    // Draw cell text
    xPos = startX;
    row.forEach((cell, i) => {
      doc.fillColor('#333333')
        .font('Helvetica')
        .fontSize(8)
        .text(String(cell != null ? cell : '-'), xPos + cellPadding, currentY + 5, {
          width: colWidths[i] - cellPadding * 2,
          align: 'left'
        });
      xPos += colWidths[i];
    });

    // Draw row bottom line
    drawHorizontalLine(doc, currentY + rowHeight, startX, startX + tableWidth);
    currentY += rowHeight;
  });

  // Draw vertical lines for each column
  xPos = startX;
  for (let i = 0; i <= headers.length; i++) {
    doc.strokeColor('#cccccc')
      .lineWidth(0.5)
      .moveTo(xPos, startY)
      .lineTo(xPos, currentY)
      .stroke();
    if (i < colWidths.length) {
      xPos += colWidths[i];
    }
  }

  return currentY + 10;
}

// -------------------------------------------------------
// Helper: draw the trust header on a PDF page
// -------------------------------------------------------
function drawTrustHeader(doc, reportTitle, month, year) {
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const startX = doc.page.margins.left;

  // Trust name
  doc.font('Helvetica-Bold')
    .fontSize(18)
    .fillColor('#1a5276')
    .text('SRI MOURYA RURAL EDUCATION TRUST', startX, 40, {
      width: pageWidth,
      align: 'center'
    });

  // Subtitle
  doc.font('Helvetica')
    .fontSize(10)
    .fillColor('#555555')
    .text('Kalika Kendra Management System', startX, 62, {
      width: pageWidth,
      align: 'center'
    });

  // Decorative line under header
  doc.strokeColor('#1a5276')
    .lineWidth(2)
    .moveTo(startX + 100, 78)
    .lineTo(startX + pageWidth - 100, 78)
    .stroke();

  // Report title
  doc.font('Helvetica-Bold')
    .fontSize(14)
    .fillColor('#2c3e50')
    .text(reportTitle, startX, 90, {
      width: pageWidth,
      align: 'center'
    });

  // Report period
  const monthName = MONTH_NAMES[parseInt(month, 10)] || month;
  doc.font('Helvetica')
    .fontSize(10)
    .fillColor('#666666')
    .text('Report Period: ' + monthName + ' ' + year, startX, 110, {
      width: pageWidth,
      align: 'center'
    });

  // Date generated
  doc.fontSize(8)
    .fillColor('#999999')
    .text('Generated on: ' + new Date().toLocaleDateString('en-IN', {
      day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }), startX, 125, {
      width: pageWidth,
      align: 'center'
    });

  drawHorizontalLine(doc, 140, startX, startX + pageWidth);

  return 155; // Y position after header
}

// -------------------------------------------------------
// Helper: draw a section heading
// -------------------------------------------------------
function drawSectionHeading(doc, text, y) {
  const startX = doc.page.margins.left;

  // Check for page break
  if (y + 30 > doc.page.height - 60) {
    doc.addPage();
    y = 50;
  }

  doc.font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#1a5276')
    .text(text, startX, y);

  drawHorizontalLine(doc, y + 16, startX, startX + 200);

  return y + 25;
}

// -------------------------------------------------------
// Helper: draw a key-value line
// -------------------------------------------------------
function drawKeyValue(doc, key, value, y, startX) {
  if (!startX) startX = doc.page.margins.left;

  if (y + 15 > doc.page.height - 60) {
    doc.addPage();
    y = 50;
  }

  doc.font('Helvetica-Bold')
    .fontSize(9)
    .fillColor('#333333')
    .text(key + ': ', startX, y, { continued: true });

  doc.font('Helvetica')
    .fontSize(9)
    .fillColor('#555555')
    .text(String(value != null ? value : 'N/A'));

  return y + 15;
}

function drawReportParagraph(doc, text, y, options) {
  const startX = options && options.startX ? options.startX : doc.page.margins.left;
  const width = options && options.width ? options.width : doc.page.width - startX - doc.page.margins.right;
  const fontSize = options && options.fontSize ? options.fontSize : 9;
  const font = options && options.bold ? 'Helvetica-Bold' : 'Helvetica';

  doc.font(font).fontSize(fontSize);
  const height = doc.heightOfString(String(text), { width: width, lineGap: 2 });
  if (y + height > doc.page.height - 55) {
    doc.addPage();
    y = 50;
  }

  doc.fillColor('#555555')
    .text(String(text), startX, y, {
      width: width,
      lineGap: 2,
      link: options && options.link
    });
  return doc.y + 6;
}

function drawStudentTopics(doc, students, y) {
  y = drawSectionHeading(doc, 'Student Topics Covered', y);
  const topicEntries = students
    .filter(student => student.topics_covered && student.topics_covered.trim())
    .map(student => [
      student.kendra_name,
      student.name,
      student.topics_covered.trim()
    ].filter(Boolean).join(' | '));

  if (topicEntries.length > 0) {
    for (const entry of topicEntries) y = drawReportParagraph(doc, entry, y);
  } else {
    y = drawReportParagraph(doc, 'No student topics were recorded for this period.', y);
  }
  return y;
}

async function drawMonthlyLearningActivities(doc, y, startX, monthStart, nextMonth) {
  y = drawSectionHeading(doc, 'Learning Resources Used', y);
  y = drawReportParagraph(
    doc,
    'Resources are listed by distribution date; resource papers are not currently assigned to individual kendras.',
    y,
    { fontSize: 8 }
  );
  const resources = await db.all(`
    SELECT rp.title, rp.description, rp.file_path,
           COALESCE(rp.distributed_date, m.meeting_date) AS resource_date
    FROM resource_papers rp
    LEFT JOIN meetings m ON m.id = rp.meeting_id
    WHERE COALESCE(rp.distributed_date, m.meeting_date) >= ?
      AND COALESCE(rp.distributed_date, m.meeting_date) < ?
    ORDER BY resource_date, rp.title
  `, [monthStart, nextMonth]);

  if (resources.length > 0) {
    for (const resource of resources) {
      const description = resource.description ? ' - ' + resource.description : '';
      y = drawReportParagraph(
        doc,
        (resource.title || 'Untitled resource') + description +
          (resource.resource_date ? ' (' + resource.resource_date + ')' : ''),
        y
      );
      if (resource.file_path) {
        y = drawReportParagraph(doc, 'Open resource file', y, {
          fontSize: 8,
          startX: startX + 10,
          width: doc.page.width - startX - doc.page.margins.right - 10,
          link: resource.file_path
        });
      }
    }
  } else {
    y = drawReportParagraph(doc, 'No learning resources were recorded for this period.', y);
  }

  y = drawSectionHeading(doc, 'Meetings & Activities Recorded This Month', y);
  y = drawReportParagraph(
    doc,
    'These meetings are shown for the selected month. Meeting records are not currently assigned to an individual Kendra.',
    y,
    { fontSize: 8 }
  );
  const meetings = await db.all(`
    SELECT id, title, meeting_date, venue, agenda, summary, guests
    FROM meetings
    WHERE meeting_date >= ? AND meeting_date < ?
    ORDER BY meeting_date, id
  `, [monthStart, nextMonth]);

  if (meetings.length === 0) {
    y = drawReportParagraph(doc, 'No meetings were recorded for this period.', y);
  }

  for (const meeting of meetings) {
    y = drawReportParagraph(
      doc,
      (meeting.meeting_date || 'Date not recorded') + ' - ' + meeting.title +
        (meeting.venue ? ' | Venue: ' + meeting.venue : ''),
      y,
      { bold: true }
    );
    if (meeting.agenda) y = drawReportParagraph(doc, 'Agenda: ' + meeting.agenda, y);
    if (meeting.summary) y = drawReportParagraph(doc, 'Description / Minutes: ' + meeting.summary, y);

    if (meeting.guests) {
      let guests = meeting.guests;
      try {
        const parsedGuests = JSON.parse(meeting.guests);
        if (Array.isArray(parsedGuests)) guests = parsedGuests.join(', ');
      } catch (err) {
        // Legacy meeting records may store guests as plain text.
      }
      y = drawReportParagraph(doc, 'Guests: ' + guests, y);
    }

    const speakers = await db.all(`
      SELECT speaker_name, speaker_designation, topic, summary
      FROM meeting_speeches
      WHERE meeting_id = ?
      ORDER BY created_at, id
    `, [meeting.id]);
    if (speakers.length > 0) {
      y = drawReportParagraph(doc, 'Speakers:', y, { bold: true });
      for (const speaker of speakers) {
        const details = [
          speaker.speaker_name,
          speaker.speaker_designation,
          speaker.topic ? 'Topic: ' + speaker.topic : null,
          speaker.summary ? 'Summary: ' + speaker.summary : null
        ].filter(Boolean).join(' | ');
        y = drawReportParagraph(doc, details, y, { startX: startX + 10 });
      }
    }

    const meetingPhotos = await db.all(`
      SELECT photo_path, caption
      FROM meeting_photos
      WHERE meeting_id = ?
      ORDER BY uploaded_at, id
    `, [meeting.id]);
    if (meetingPhotos.length > 0) {
      y = drawReportParagraph(doc, 'Meeting photos:', y, { bold: true });
      const photoData = await Promise.all(meetingPhotos.map(async photo => {
        try {
          const objectPath = objectPathFromUrl('meeting-photos', photo.photo_path);
          if (!objectPath) throw new Error('Photo URL is not a meeting-photo storage URL');
          const result = await supabase.storage.from('meeting-photos').download(objectPath);
          if (result.error) throw new Error(result.error.message);
          if (!result.data) throw new Error('Photo download returned no data');
          return { photo: photo, buffer: Buffer.from(await result.data.arrayBuffer()) };
        } catch (err) {
          console.error('Could not load meeting photo for report:', err.message);
          return { photo: photo, error: err.message };
        }
      }));

      for (let i = 0; i < photoData.length; i++) {
        const item = photoData[i];
        const column = i % 2;
        if (column === 0 && y + 165 > doc.page.height - 50) {
          doc.addPage();
          y = 50;
        }
        const x = startX + column * 245;
        if (item.buffer) {
          const isJpeg = item.buffer[0] === 0xff && item.buffer[1] === 0xd8;
          const isPng = item.buffer[0] === 0x89 && item.buffer.toString('ascii', 1, 4) === 'PNG';
          if (isJpeg || isPng) {
            doc.image(item.buffer, x, y, { fit: [235, 135], align: 'center', valign: 'center' });
          } else {
            doc.font('Helvetica').fontSize(8).fillColor('#666666')
              .text('Preview not supported; open photo', x, y, {
                width: 235,
                link: item.photo.photo_path
              });
          }
        } else {
          doc.font('Helvetica').fontSize(8).fillColor('#666666')
            .text('Photo could not be loaded; open photo', x, y, {
              width: 235,
              link: item.photo.photo_path
            });
        }
        doc.font('Helvetica').fontSize(8).fillColor('#555555')
          .text(item.photo.caption || 'Meeting photo', x, y + 138, { width: 235, height: 20 });
        if (column === 1 || i === photoData.length - 1) y += 165;
      }
    }
    y += 8;
  }
  return y;
}

// -------------------------------------------------------
// Helper: format currency in INR
// -------------------------------------------------------
function formatCurrency(amount) {
  if (amount == null) return 'Rs. 0.00';
  return 'Rs. ' + Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// -------------------------------------------------------
// 1. GET / - Report generator page
// -------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const kendras = await db.all(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    );

    res.render('reports/index', {
      kendras: kendras,
      title: 'Report Generator'
    });
  } catch (err) {
    console.error('Reports page error:', err.message);
    req.flash('error', 'Could not load report generator');
    res.redirect('/dashboard');
  }
});

// -------------------------------------------------------
// 2. GET /generate - Generate and download PDF report
// -------------------------------------------------------
router.get('/generate', async (req, res) => {
  try {
    const { month, year, kendra_id } = req.query;
    const requestedType = req.query.type;
    const type = requestedType === 'expense'
      ? 'monthly-summary'
      : requestedType === 'trust-overview'
        ? 'trust_overview'
        : requestedType;

    // Validate required params
    if (!type || !month || !year) {
      req.flash('error', 'Please select report type, month, and year');
      return res.redirect('/reports');
    }

    const supportedTypes = ['kendra', 'trust_overview', 'monthly-summary', 'taluk-wise', 'taluk_wise'];
    if (!supportedTypes.includes(type)) {
      req.flash('error', 'Invalid report type selected');
      return res.redirect('/reports');
    }

    const monthNum = parseInt(month, 10);
    const yearNum = parseInt(year, 10);

    if (monthNum < 1 || monthNum > 12 || yearNum < 2000 || yearNum > 2100) {
      req.flash('error', 'Invalid month or year');
      return res.redirect('/reports');
    }

    // Date range for the month
    const monthPadded = String(monthNum).padStart(2, '0');
    const monthStart = yearNum + '-' + monthPadded + '-01';
    const nextMonth = monthNum === 12
      ? (yearNum + 1) + '-01-01'
      : yearNum + '-' + String(monthNum + 1).padStart(2, '0') + '-01';

    // Create PDF document
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: 40, left: 50, right: 50 }
    });

    const monthName = MONTH_NAMES[monthNum];
    const filename = 'report-' + type + '-' + monthName.toLowerCase() + '-' + yearNum + '.pdf';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=' + filename);
    doc.pipe(res);

    // Route to the appropriate report generator
    if (type === 'kendra') {
      await generateKendraReport(doc, monthNum, yearNum, monthStart, nextMonth, kendra_id);
    } else if (type === 'trust_overview') {
      await generateTrustOverviewReport(doc, monthNum, yearNum, monthStart, nextMonth);
    } else if (type === 'monthly-summary') {
      await generateMonthlySummaryReport(doc, monthNum, yearNum, monthStart, nextMonth);
    } else if (type === 'taluk-wise' || type === 'taluk_wise') {
      await generateTalukWiseReport(doc, monthNum, yearNum, monthStart, nextMonth);
    } else {
      throw new Error('Unsupported report type: ' + type);
    }

    // Log the report generation
    try {
      await db.run(
        'INSERT INTO monthly_reports (kendra_id, month, year, report_type, generated_by) VALUES (?, ?, ?, ?, ?)',
        [
          kendra_id || null,
          monthNum,
          yearNum,
          type === 'trust_overview' ? 'trust' : type,
          req.session.user ? req.session.user.full_name : 'Unknown'
        ]
      );
    } catch (logErr) {
      console.error('Could not log report generation:', logErr.message);
    }

    doc.end();
  } catch (err) {
    console.error('Report generation error:', err.message);
    if (!res.headersSent) {
      req.flash('error', 'Failed to generate report: ' + err.message);
      res.redirect('/reports');
    }
  }
});

// -------------------------------------------------------
// Generate Kendra Report PDF
// -------------------------------------------------------
async function generateKendraReport(doc, month, year, monthStart, nextMonth, kendraId) {
  if (!kendraId) {
    doc.font('Helvetica-Bold')
      .fontSize(14)
      .text('Error: No Kendra selected for the report.', 50, 100);
    return;
  }

  // Fetch kendra details
  const kendra = await db.get(
    'SELECT * FROM kalika_kendras WHERE id = ?', [kendraId]
  );

  if (!kendra) {
    doc.font('Helvetica-Bold')
      .fontSize(14)
      .text('Error: Kendra not found.', 50, 100);
    return;
  }

  const startX = doc.page.margins.left;
  let y = drawTrustHeader(doc, 'Kalika Kendra Monthly Report', month, year);

  // --- Kendra Details ---
  y = drawSectionHeading(doc, 'Kendra Details', y);
  y = drawKeyValue(doc, 'Kendra Name', kendra.name, y);
  y = drawKeyValue(doc, 'Location', kendra.gram + ', ' + kendra.taluka + ', ' + kendra.jilla, y);
  y = drawKeyValue(doc, 'State', kendra.state, y);
  y = drawKeyValue(doc, 'Teacher', kendra.teacher_name, y);
  y = drawKeyValue(doc, 'Contact Number', kendra.teacher_contact || kendra.contact_number, y);
  y = drawKeyValue(doc, 'Status', kendra.is_active ? 'Active' : 'Inactive', y);
  y += 10;

  // --- Student List with Performance ---
  y = drawSectionHeading(doc, 'Student Performance', y);

  const students = await db.all(`
    SELECT s.name, s.class, s.gender,
           sp.test_score, sp.max_score, sp.grade,
           sp.topics_covered, sp.remarks
    FROM students s
    LEFT JOIN student_performance sp
      ON sp.student_id = s.id AND sp.month = ? AND sp.year = ?
    WHERE s.kendra_id = ? AND s.is_active = 1
    ORDER BY s.name
  `, [month, year, kendraId]);

  if (students.length > 0) {
    const headers = ['Student Name', 'Class', 'Score', 'Grade', 'Remarks'];
    const colWidths = [130, 45, 65, 45, 210];

    const rows = students.map(s => [
      s.name,
      s.class || '-',
      s.test_score != null ? (s.test_score + '/' + s.max_score) : '-',
      s.grade || '-',
      s.remarks || '-'
    ]);

    y = drawTable(doc, startX, y, headers, rows, colWidths);
  } else {
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#666666')
      .text('No student records found for this period.', startX, y);
    y += 20;
  }

  y += 10;

  // --- Monthly Expenses ---
  y = drawSectionHeading(doc, 'Monthly Expenses', y);

  const expenses = await db.all(`
    SELECT category, description, amount, date, receipt_number
    FROM expenses
    WHERE kendra_id = ? AND date >= ? AND date < ?
    ORDER BY date
  `, [kendraId, monthStart, nextMonth]);

  if (expenses.length > 0) {
    const expHeaders = ['Category', 'Description', 'Amount', 'Date', 'Receipt No.'];
    const expColWidths = [80, 160, 80, 80, 95];

    const expRows = expenses.map(e => [
      e.category.charAt(0).toUpperCase() + e.category.slice(1),
      e.description || '-',
      formatCurrency(e.amount),
      e.date,
      e.receipt_number || '-'
    ]);

    y = drawTable(doc, startX, y, expHeaders, expRows, expColWidths);

    const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);
    doc.font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#2c3e50')
      .text('Total Expenses: ' + formatCurrency(totalExpense), startX, y);
    y += 20;
  } else {
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#666666')
      .text('No expenses recorded for this period.', startX, y);
    y += 20;
  }

  y = drawStudentTopics(doc, students, y);
  y = await drawMonthlyLearningActivities(doc, y, startX, monthStart, nextMonth);

  // --- Photo Count ---
  y = drawSectionHeading(doc, 'Photo Records', y);

  const photoCount = await db.get(`
    SELECT COUNT(*)::int AS count FROM kendra_photos
    WHERE kendra_id = ? AND photo_date >= ? AND photo_date < ?
  `, [kendraId, monthStart, nextMonth]);

  y = drawKeyValue(doc, 'Photos Uploaded This Month', String(photoCount ? photoCount.count : 0), y);
  y += 10;

  // --- Teacher attendance and salary payment status ---
  y = drawSectionHeading(doc, 'Teacher Attendance & Payment Status', y);

  const teacherAttendance = await db.get(`
    SELECT
      COUNT(*)::int AS marked_days,
      COUNT(*) FILTER (WHERE status = 'present')::int AS present_days,
      COUNT(*) FILTER (WHERE status = 'absent')::int AS absent_days,
      COUNT(*) FILTER (WHERE status = 'leave')::int AS leave_days
    FROM teacher_attendance
    WHERE kendra_id = ? AND attendance_date >= ? AND attendance_date < ?
  `, [kendraId, monthStart, nextMonth]);
  const attendance = teacherAttendance || {
    marked_days: 0,
    present_days: 0,
    absent_days: 0,
    leave_days: 0
  };
  y = drawKeyValue(
    doc,
    'Teacher Present Days / Attendance Marked',
    attendance.present_days + ' / ' + attendance.marked_days + ' days',
    y
  );
  y = drawKeyValue(doc, 'Absent Days', String(attendance.absent_days), y);
  y = drawKeyValue(doc, 'Leave Days', String(attendance.leave_days), y);

  const salary = await db.all(`
    SELECT teacher_name, amount, payment_date, payment_mode, transaction_ref, status
    FROM salary_payments
    WHERE kendra_id = ? AND month = ? AND year = ?
    ORDER BY teacher_name
  `, [kendraId, month, year]);

  if (salary.length > 0) {
    const salHeaders = ['Teacher', 'Amount', 'Date', 'Mode', 'Reference', 'Status'];
    const salColWidths = [110, 75, 80, 55, 100, 75];

    const salRows = salary.map(s => [
      s.teacher_name,
      formatCurrency(s.amount),
      s.payment_date || 'Pending',
      s.payment_mode ? s.payment_mode.toUpperCase() : '-',
      s.transaction_ref || '-',
      s.status.charAt(0).toUpperCase() + s.status.slice(1)
    ]);

    y = drawTable(doc, startX, y, salHeaders, salRows, salColWidths);
  } else {
    y = drawReportParagraph(doc, 'No salary payment records for this period.', y);
  }

  if (y + 40 > doc.page.height - 40) {
    doc.addPage();
    y = 50;
  }

  // Footer
  y += 20;
  drawHorizontalLine(doc, y, startX, startX + 495);
  doc.font('Helvetica')
    .fontSize(7)
    .fillColor('#999999')
    .text('This is a system-generated report from SRI MOURYA RURAL EDUCATION TRUST - Kalika Kendra Management System.',
      startX, y + 5, { width: 495, align: 'center' });
}

async function drawMonthlyExpenseSection(doc, y, startX, month, year, monthStart, nextMonth) {
  const teacherSalary = await db.get(`
    SELECT
      COALESCE(SUM(amount), 0)::float8 AS total,
      COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0)::float8 AS paid
    FROM salary_payments WHERE month = ? AND year = ?
  `, [month, year]);
  const coordinatorSalary = await db.get(`
    SELECT
      COALESCE(SUM(amount), 0)::float8 AS total,
      COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0)::float8 AS paid
    FROM coordinator_salaries WHERE month = ? AND year = ?
  `, [month, year]);
  // Salary-category expense rows are excluded; salaries come from the salary tables.
  const categories = await db.all(`
    SELECT category, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::float8 AS total
    FROM expenses
    WHERE date >= ? AND date < ? AND status <> 'rejected' AND category <> 'salary'
    GROUP BY category
    ORDER BY total DESC
  `, [monthStart, nextMonth]);
  const coordinators = await db.all(`
    SELECT c.name, c.role, c.taluka, cs.amount::float8 AS amount, cs.status
    FROM coordinator_salaries cs
    JOIN coordinators c ON c.id = cs.coordinator_id
    WHERE cs.month = ? AND cs.year = ?
    ORDER BY c.name
  `, [month, year]);

  const otherTotal = categories.reduce((sum, c) => sum + c.total, 0);
  const grandTotal = teacherSalary.total + coordinatorSalary.total + otherTotal;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  y = drawSectionHeading(doc, 'Monthly Expense Summary', y);
  const rows = [
    ['Teacher Salary', formatCurrency(teacherSalary.total), formatCurrency(teacherSalary.paid), formatCurrency(teacherSalary.total - teacherSalary.paid)],
    ['Coordinator Salary', formatCurrency(coordinatorSalary.total), formatCurrency(coordinatorSalary.paid), formatCurrency(coordinatorSalary.total - coordinatorSalary.paid)],
    ...categories.map(c => [cap(c.category) + ' Expense (' + c.count + ')', formatCurrency(c.total), '-', '-']),
    ['TOTAL MONTHLY EXPENSE', formatCurrency(grandTotal), '', '']
  ];
  y = drawTable(doc, startX, y, ['Expense Head', 'Amount', 'Paid', 'Pending'], rows, [195, 110, 95, 95]);

  if (coordinators.length > 0) {
    y = drawSectionHeading(doc, 'Coordinator Salary Details', y);
    y = drawTable(
      doc,
      startX,
      y,
      ['Coordinator', 'Role', 'Taluka', 'Amount', 'Status'],
      coordinators.map(c => [
        c.name,
        c.role === 'jilla_sayojak' ? 'Jilla Sayojak' : 'Taluka Sayojak',
        c.taluka || '-',
        formatCurrency(c.amount),
        cap(c.status)
      ]),
      [130, 100, 85, 100, 80]
    );
  }
  return y;
}

async function generateMonthlySummaryReport(doc, month, year, monthStart, nextMonth) {
  const startX = doc.page.margins.left;
  let y = drawTrustHeader(doc, 'All-Kendra Monthly Summary', month, year);

  const kendras = await db.all(`
    SELECT
      k.id,
      k.name,
      k.teacher_name,
      COUNT(DISTINCT s.id)::int AS student_count,
      COALESCE((
        SELECT SUM(e.amount)
        FROM expenses e
        WHERE e.kendra_id = k.id AND e.date >= ? AND e.date < ?
      ), 0)::float8 AS monthly_expenses
    FROM kalika_kendras k
    LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
    WHERE k.is_active = 1
    GROUP BY k.id
    ORDER BY k.name
  `, [monthStart, nextMonth]);

  const activeStudentCount = kendras.reduce((total, kendra) => total + Number(kendra.student_count || 0), 0);
  y = drawSectionHeading(doc, 'Monthly Overview', y);
  y = drawKeyValue(doc, 'Active Kendras', String(kendras.length), y);
  y = drawKeyValue(doc, 'Active Students', String(activeStudentCount), y);
  y += 10;

  y = drawSectionHeading(doc, 'Kendra-wise Summary', y);
  if (kendras.length > 0) {
    const rows = kendras.map(kendra => [
      kendra.name,
      kendra.teacher_name || '-',
      String(kendra.student_count),
      formatCurrency(kendra.monthly_expenses)
    ]);
    y = drawTable(
      doc,
      startX,
      y,
      ['Kendra', 'Teacher', 'Students', 'Monthly Expenses'],
      rows,
      [170, 130, 75, 120]
    );
  } else {
    y = drawReportParagraph(doc, 'No active Kendras were found.', y);
  }

  y = await drawMonthlyExpenseSection(doc, y, startX, month, year, monthStart, nextMonth);

  y = await drawMonthlyLearningActivities(doc, y, startX, monthStart, nextMonth);

  y = drawSectionHeading(doc, 'Photo Records', y);
  const photoRecords = await db.all(`
    SELECT k.name AS kendra_name, COUNT(kp.id)::int AS photo_count
    FROM kalika_kendras k
    LEFT JOIN kendra_photos kp
      ON kp.kendra_id = k.id AND kp.photo_date >= ? AND kp.photo_date < ?
    WHERE k.is_active = 1
    GROUP BY k.id
    ORDER BY k.name
  `, [monthStart, nextMonth]);
  if (photoRecords.length > 0) {
    y = drawTable(
      doc,
      startX,
      y,
      ['Kendra', 'Photos Uploaded This Month'],
      photoRecords.map(row => [row.kendra_name, String(row.photo_count)]),
      [330, 165]
    );
  } else {
    y = drawReportParagraph(doc, 'No photo records were found for this period.', y);
  }

  y = drawSectionHeading(doc, 'Teacher Attendance & Payment Status', y);
  const attendanceRows = await db.all(`
    SELECT
      k.id,
      k.name AS kendra_name,
      k.teacher_name,
      COUNT(ta.id)::int AS marked_days,
      COUNT(ta.id) FILTER (WHERE ta.status = 'present')::int AS present_days,
      COUNT(ta.id) FILTER (WHERE ta.status = 'absent')::int AS absent_days,
      COUNT(ta.id) FILTER (WHERE ta.status = 'leave')::int AS leave_days
    FROM kalika_kendras k
    LEFT JOIN teacher_attendance ta
      ON ta.kendra_id = k.id AND ta.attendance_date >= ? AND ta.attendance_date < ?
    WHERE k.is_active = 1
    GROUP BY k.id
    ORDER BY k.name
  `, [monthStart, nextMonth]);
  const salaryPayments = await db.all(`
    SELECT kendra_id, teacher_name, amount, status, signature_received
    FROM salary_payments
    WHERE month = ? AND year = ?
    ORDER BY teacher_name
  `, [month, year]);
  const salaryByKendra = new Map();
  for (const payment of salaryPayments) {
    if (!salaryByKendra.has(payment.kendra_id)) salaryByKendra.set(payment.kendra_id, []);
    salaryByKendra.get(payment.kendra_id).push(payment);
  }

  const attendancePaymentRows = attendanceRows.flatMap(row => {
    const payments = salaryByKendra.get(row.id) || [];
    const attendance = row.present_days + ' / ' + row.marked_days + ' days';
    const attendanceValues = [
      row.kendra_name,
      row.teacher_name || '-',
      attendance,
      String(row.absent_days),
      String(row.leave_days)
    ];
    if (payments.length === 0) return [[...attendanceValues, 'No record', '-', '-']];
    return payments.map(payment => [
      ...attendanceValues,
      payment.status.charAt(0).toUpperCase() + payment.status.slice(1),
      formatCurrency(payment.amount),
      Number(payment.signature_received) ? 'Received' : 'Pending'
    ]);
  });

  if (attendancePaymentRows.length > 0) {
    y = drawTable(
      doc,
      startX,
      y,
      ['Kendra', 'Teacher', 'Present / Marked', 'Absent', 'Leave', 'Payment', 'Amount', 'Signature'],
      attendancePaymentRows,
      [80, 80, 80, 40, 35, 60, 60, 60]
    );
  } else {
    y = drawReportParagraph(doc, 'No teacher attendance or payment records were found.', y);
  }

  if (y + 40 > doc.page.height - 40) {
    doc.addPage();
    y = 50;
  }
  y += 20;
  drawHorizontalLine(doc, y, startX, startX + 495);
  doc.font('Helvetica')
    .fontSize(7)
    .fillColor('#999999')
    .text('This is a system-generated report from SRI MOURYA RURAL EDUCATION TRUST - Kalika Kendra Management System.',
      startX, y + 5, { width: 495, align: 'center' });
}

// -------------------------------------------------------
// Generate Trust Overview Report PDF
// -------------------------------------------------------
async function generateTrustOverviewReport(doc, month, year, monthStart, nextMonth) {
  const startX = doc.page.margins.left;
  let y = drawTrustHeader(doc, 'Trust Monthly Overview Report', month, year);

  // --- Trust Summary ---
  y = drawSectionHeading(doc, 'Trust Summary', y);

  const activeKendras = (await db.get(
    'SELECT COUNT(*)::int AS count FROM kalika_kendras WHERE is_active = 1'
  )).count;

  const totalStudents = (await db.get(
    'SELECT COUNT(*)::int AS count FROM students WHERE is_active = 1'
  )).count;

  const totalTeachers = (await db.get(
    "SELECT COUNT(DISTINCT teacher_name)::int AS count FROM kalika_kendras WHERE is_active = 1 AND teacher_name IS NOT NULL AND teacher_name != ''"
  )).count;

  y = drawKeyValue(doc, 'Active Kalika Kendras', String(activeKendras), y);
  y = drawKeyValue(doc, 'Total Active Students', String(totalStudents), y);
  y = drawKeyValue(doc, 'Total Teachers', String(totalTeachers), y);
  y += 10;

  // --- Kendra-wise Summary ---
  y = drawSectionHeading(doc, 'Kendra-wise Summary', y);

  const kendraSummary = await db.all(`
    SELECT
      k.id,
      k.name,
      k.gram,
      k.teacher_name,
      COUNT(DISTINCT s.id)::int AS student_count,
      COALESCE(ROUND(AVG(sp.test_score)::numeric, 1)::float8, 0) AS avg_score,
      COALESCE(ROUND((AVG(CASE WHEN sp.total_days > 0
        THEN (CAST(sp.attendance_days AS DOUBLE PRECISION) / sp.total_days) * 100
        ELSE 0 END))::numeric, 1)::float8, 0) AS avg_attendance_pct
    FROM kalika_kendras k
    LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
    LEFT JOIN student_performance sp
      ON sp.student_id = s.id AND sp.month = ? AND sp.year = ?
    WHERE k.is_active = 1
    GROUP BY k.id
    ORDER BY k.name
  `, [month, year]);

  if (kendraSummary.length > 0) {
    const headers = ['Kendra Name', 'Village', 'Teacher', 'Students', 'Avg Score', 'Attendance %'];
    const colWidths = [120, 80, 100, 60, 65, 70];

    const rows = kendraSummary.map(k => [
      k.name,
      k.gram,
      k.teacher_name || '-',
      String(k.student_count),
      k.avg_score > 0 ? String(k.avg_score) : '-',
      k.avg_attendance_pct > 0 ? (k.avg_attendance_pct + '%') : '-'
    ]);

    y = drawTable(doc, startX, y, headers, rows, colWidths);
  } else {
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#666666')
      .text('No active kendras found.', startX, y);
    y += 20;
  }

  // --- Meeting Summary ---
  y = drawSectionHeading(doc, 'Meetings This Month', y);

  const meetings = await db.all(`
    SELECT title, meeting_date, venue, summary
    FROM meetings
    WHERE meeting_date >= ? AND meeting_date < ?
    ORDER BY meeting_date
  `, [monthStart, nextMonth]);

  if (meetings.length > 0) {
    meetings.forEach((meeting, index) => {
      if (y + 60 > doc.page.height - 60) {
        doc.addPage();
        y = 50;
      }

      doc.font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#2c3e50')
        .text((index + 1) + '. ' + meeting.title, startX, y);
      y += 14;

      y = drawKeyValue(doc, '   Date', meeting.meeting_date, y);
      y = drawKeyValue(doc, '   Venue', meeting.venue || 'Not specified', y);

      if (meeting.summary) {
        doc.font('Helvetica')
          .fontSize(8)
          .fillColor('#555555')
          .text('   Summary: ' + meeting.summary, startX, y, { width: 480 });
        y = doc.y + 10;
      }
      y += 5;
    });
  } else {
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#666666')
      .text('No meetings recorded for this period.', startX, y);
    y += 20;
  }

  // --- Overall Expense Summary ---
  y = drawSectionHeading(doc, 'Overall Expense Summary', y);

  const expenseSummary = await db.all(`
    SELECT category, COALESCE(SUM(amount), 0) AS total, COUNT(*)::int AS count
    FROM expenses
    WHERE date >= ? AND date < ?
    GROUP BY category
    ORDER BY total DESC
  `, [monthStart, nextMonth]);

  if (expenseSummary.length > 0) {
    const expHeaders = ['Category', 'Number of Transactions', 'Total Amount'];
    const expColWidths = [170, 160, 165];

    const expRows = expenseSummary.map(e => [
      e.category.charAt(0).toUpperCase() + e.category.slice(1),
      String(e.count),
      formatCurrency(e.total)
    ]);

    y = drawTable(doc, startX, y, expHeaders, expRows, expColWidths);

    const grandTotal = expenseSummary.reduce((sum, e) => sum + e.total, 0);
    doc.font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#1a5276')
      .text('Grand Total: ' + formatCurrency(grandTotal), startX, y);
    y += 25;
  } else {
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#666666')
      .text('No expenses recorded for this period.', startX, y);
    y += 20;
  }

  // Footer
  drawHorizontalLine(doc, y, startX, startX + 495);
  doc.font('Helvetica')
    .fontSize(7)
    .fillColor('#999999')
    .text('This is a system-generated report from SRI MOURYA RURAL EDUCATION TRUST - Kalika Kendra Management System.',
      startX, y + 5, { width: 495, align: 'center' });
}

// -------------------------------------------------------
// -------------------------------------------------------
// 3. GET /monthly-data - Return monthly data as JSON
// -------------------------------------------------------
router.get('/monthly-data', async (req, res) => {
  try {
    const { month, year } = req.query;

    if (!month || !year) {
      return res.status(400).json({ error: 'Month and year are required' });
    }

    const monthNum = parseInt(month, 10);
    const yearNum = parseInt(year, 10);

    const monthPadded = String(monthNum).padStart(2, '0');
    const monthStart = yearNum + '-' + monthPadded + '-01';
    const nextMonth = monthNum === 12
      ? (yearNum + 1) + '-01-01'
      : yearNum + '-' + String(monthNum + 1).padStart(2, '0') + '-01';

    // Expenses by category
    const expenses_by_category = await db.all(`
      SELECT category, COALESCE(SUM(amount), 0) AS total
      FROM expenses
      WHERE date >= ? AND date < ?
      GROUP BY category
      ORDER BY total DESC
    `, [monthStart, nextMonth]);

    // Kendra performance
    const kendra_performance = await db.all(`
      SELECT
        k.name AS kendra_name,
        COALESCE(ROUND(AVG(sp.test_score)::numeric, 1)::float8, 0) AS avg_score,
        COUNT(DISTINCT s.id)::int AS student_count
      FROM kalika_kendras k
      LEFT JOIN students s ON s.kendra_id = k.id AND s.is_active = 1
      LEFT JOIN student_performance sp
        ON sp.student_id = s.id AND sp.month = ? AND sp.year = ?
      WHERE k.is_active = 1
      GROUP BY k.id
      ORDER BY k.name
    `, [monthNum, yearNum]);

    // Salary status
    const salaryData = await db.all(`
      SELECT status, COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS total
      FROM salary_payments
      WHERE month = ? AND year = ?
      GROUP BY status
    `, [monthNum, yearNum]);

    const salary_status = { paid: 0, pending: 0, total: 0 };
    salaryData.forEach(row => {
      if (row.status === 'paid') {
        salary_status.paid = row.total;
      } else if (row.status === 'pending') {
        salary_status.pending = row.total;
      }
      salary_status.total += row.total;
    });

    res.json({
      expenses_by_category: expenses_by_category,
      kendra_performance: kendra_performance,
      salary_status: salary_status
    });
  } catch (err) {
    console.error('Monthly data error:', err.message);
    res.status(500).json({ error: 'Failed to fetch monthly data' });
  }
});

// -------------------------------------------------------
// 4. GET /history - Previously generated report info
// -------------------------------------------------------
router.get('/history', async (req, res) => {
  try {
    const reports = await db.all(`
      SELECT
        mr.id,
        mr.month,
        mr.year,
        mr.report_type,
        mr.generated_by,
        mr.created_at,
        k.name AS kendra_name
      FROM monthly_reports mr
      LEFT JOIN kalika_kendras k ON mr.kendra_id = k.id
      ORDER BY mr.created_at DESC
      LIMIT 100
    `);

    // Enhance reports with month names
    const enhancedReports = reports.map(r => ({
      ...r,
      month_name: MONTH_NAMES[r.month] || r.month,
      report_type_display: r.report_type === 'monthly-summary'
        ? 'Monthly Summary'
        : r.report_type === 'trust'
          ? 'Trust Overview'
        : r.report_type === 'kendra'
          ? 'Kendra Report'
          : r.report_type === 'expense'
            ? 'Archived Report'
            : r.report_type
    }));

    // Available months with data
    const availableMonths = await db.all(`
      SELECT DISTINCT month, year
      FROM monthly_reports
      ORDER BY year DESC, month DESC
    `);

    const monthsWithData = availableMonths.map(m => ({
      month: m.month,
      year: m.year,
      label: MONTH_NAMES[m.month] + ' ' + m.year
    }));

    res.render('reports/history', {
      history: enhancedReports,
      reports: enhancedReports,
      monthsWithData: monthsWithData,
      title: 'Report History'
    });
  } catch (err) {
    console.error('Report history error:', err.message);
    req.flash('error', 'Could not load report history');
    res.redirect('/reports');
  }
});

// -------------------------------------------------------
// GET /taluk-wise - Comprehensive Monthly Report (Taluk-wise)
// -------------------------------------------------------
router.get('/taluk-wise', async (req, res) => {
  try {
    const now = new Date();
    const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);
    const year = parseInt(req.query.year, 10) || now.getFullYear();

    const monthPadded = String(month).padStart(2, '0');
    const monthStart = year + '-' + monthPadded + '-01';
    const nextMonth = month === 12
      ? (year + 1) + '-01-01'
      : year + '-' + String(month + 1).padStart(2, '0') + '-01';

    // 1. Active Kalika Kendras with salary data
    const kendras = await db.all(`
      SELECT k.id, k.name, k.gram, k.taluka, k.jilla, k.teacher_name,
             COALESCE(sp.amount, 0) AS salary_amount,
             COALESCE(sp.status, 'pending') AS salary_status,
             COALESCE(sp.signature_received, 0) AS signature_received
      FROM kalika_kendras k
      LEFT JOIN salary_payments sp ON sp.kendra_id = k.id AND sp.month = ? AND sp.year = ?
      WHERE k.is_active = 1
      ORDER BY k.taluka, k.gram
    `, [month, year]);

    // 2. Student counts per kendra
    const studentCounts = await db.all(`
      SELECT kendra_id, COUNT(*)::int AS count FROM students
      WHERE is_active = 1 GROUP BY kendra_id
    `);
    const studentMap = {};
    studentCounts.forEach(s => { studentMap[s.kendra_id] = s.count; });
    const totalStudents = studentCounts.reduce((s, c) => s + c.count, 0);

    // 3. Expenses per kendra
    const expensesByKendra = await db.all(`
      SELECT kendra_id, COALESCE(SUM(amount), 0) AS total
      FROM expenses WHERE kendra_id IS NOT NULL AND date >= ? AND date < ?
      GROUP BY kendra_id
    `, [monthStart, nextMonth]);
    const expenseMap = {};
    expensesByKendra.forEach(e => { expenseMap[e.kendra_id] = e.total; });

    // 4. Vouchers/receipts for the month
    const vouchers = await db.all(`
      SELECT e.*, k.name AS kendra_name FROM expenses e
      LEFT JOIN kalika_kendras k ON e.kendra_id = k.id
      WHERE e.date >= ? AND e.date < ?
      ORDER BY e.date
    `, [monthStart, nextMonth]);

    // Trust-level expenses
    const trustExpenses = await db.all(`
      SELECT description, amount FROM expenses
      WHERE kendra_id IS NULL AND date >= ? AND date < ?
    `, [monthStart, nextMonth]);

    // 5. Student performance / test results for the month
    const performance = await db.all(`
      SELECT sp.*, s.name AS student_name, s.class, k.name AS kendra_name, k.gram, k.taluka
      FROM student_performance sp
      JOIN students s ON sp.student_id = s.id
      JOIN kalika_kendras k ON sp.kendra_id = k.id
      WHERE sp.month = ? AND sp.year = ?
      ORDER BY k.taluka, k.name, s.name
    `, [month, year]);

    // Grade summary
    const gradeSummary = { A: 0, B: 0, C: 0, D: 0, F: 0 };
    performance.forEach(p => { if (p.grade && gradeSummary[p.grade] !== undefined) gradeSummary[p.grade]++; });

    // Topics covered (unique)
    const topicsSet = new Set();
    performance.forEach(p => { if (p.topics_covered) p.topics_covered.split(',').forEach(t => topicsSet.add(t.trim())); });

    // 6. Resource papers from meetings
    const resources = await db.all(`
      SELECT rp.*, m.title AS meeting_title, m.meeting_date
      FROM resource_papers rp
      LEFT JOIN meetings m ON rp.meeting_id = m.id
      WHERE (rp.distributed_date >= ? AND rp.distributed_date < ?)
         OR (m.meeting_date >= ? AND m.meeting_date < ?)
      ORDER BY rp.created_at DESC
    `, [monthStart, nextMonth, monthStart, nextMonth]);

    // 7. Monthly meetings with guests and speeches
    const meetings = await db.all(`
      SELECT * FROM meetings
      WHERE meeting_date >= ? AND meeting_date < ?
      ORDER BY meeting_date DESC
    `, [monthStart, nextMonth]);

    const meetingDetails = [];
    for (const m of meetings) {
      const speeches = await db.all('SELECT * FROM meeting_speeches WHERE meeting_id = ?', [m.id]);
      const photos = await db.all('SELECT * FROM meeting_photos WHERE meeting_id = ?', [m.id]);
      let guests = [];
      try { guests = m.guests ? JSON.parse(m.guests) : []; } catch(e) { guests = m.guests ? [m.guests] : []; }
      meetingDetails.push({ ...m, speeches, photos, guestList: guests });
    }

    // Group kendras by taluka
    const talukMap = {};
    let totalSalary = 0;
    let totalExpenses = 0;

    kendras.forEach(k => {
      if (!talukMap[k.taluka]) {
        talukMap[k.taluka] = { taluka: k.taluka, kendras: [], totalSalary: 0, totalExpenses: 0, totalAmount: 0, kendraCount: 0, studentCount: 0 };
      }
      const expTotal = expenseMap[k.id] || 0;
      const stuCount = studentMap[k.id] || 0;
      talukMap[k.taluka].kendras.push({
        id: k.id, name: k.name, gram: k.gram,
        teacher_name: k.teacher_name,
        salary_amount: k.salary_amount,
        salary_status: k.salary_status,
        signature_received: k.signature_received,
        expenses_total: expTotal,
        student_count: stuCount
      });
      talukMap[k.taluka].totalSalary += k.salary_amount;
      talukMap[k.taluka].totalExpenses += expTotal;
      talukMap[k.taluka].totalAmount += k.salary_amount + expTotal;
      talukMap[k.taluka].kendraCount++;
      talukMap[k.taluka].studentCount += stuCount;
      totalSalary += k.salary_amount;
      totalExpenses += expTotal;
    });

    const talukData = Object.values(talukMap).sort((a, b) => b.kendraCount - a.kendraCount);
    const trustExpenseTotal = trustExpenses.reduce((s, e) => s + e.amount, 0);

    res.render('reports/taluk-wise', {
      talukData,
      trustExpenses,
      trustExpenseTotal,
      filters: { month, year },
      grandTotal: totalSalary + totalExpenses + trustExpenseTotal,
      totalSalary,
      totalExpenses,
      totalKendras: kendras.length,
      totalStudents,
      monthName: MONTH_NAMES[month],
      // Monthly report items
      vouchers,
      performance,
      gradeSummary,
      topicsCovered: Array.from(topicsSet),
      resources,
      meetingDetails
    });
  } catch (err) {
    console.error('Taluk-wise report error:', err.message);
    req.flash('error', 'Could not load monthly report');
    res.redirect('/reports');
  }
});

// -------------------------------------------------------
// Generate Taluk-wise PDF Report
// -------------------------------------------------------
async function generateTalukWiseReport(doc, month, year, monthStart, nextMonth) {
  const startX = doc.page.margins.left;
  let y = drawTrustHeader(doc, 'Taluk-wise Expense Report', month, year);

  // Get all kendras with salary data
  const kendras = await db.all(`
    SELECT k.id, k.name, k.gram, k.taluka, k.teacher_name,
           COALESCE(sp.amount, 0) AS salary_amount,
           COALESCE(sp.status, 'pending') AS salary_status
    FROM kalika_kendras k
    LEFT JOIN salary_payments sp ON sp.kendra_id = k.id AND sp.month = ? AND sp.year = ?
    WHERE k.is_active = 1
    ORDER BY k.taluka, k.gram
  `, [month, year]);

  // Get expenses per kendra
  const expensesByKendra = await db.all(`
    SELECT kendra_id, COALESCE(SUM(amount), 0) AS total
    FROM expenses
    WHERE kendra_id IS NOT NULL AND date >= ? AND date < ?
    GROUP BY kendra_id
  `, [monthStart, nextMonth]);

  const expenseMap = {};
  expensesByKendra.forEach(e => { expenseMap[e.kendra_id] = e.total; });

  // Trust-level expenses
  const trustExpenses = await db.all(`
    SELECT description, amount FROM expenses
    WHERE kendra_id IS NULL AND date >= ? AND date < ?
  `, [monthStart, nextMonth]);

  // Group by taluka
  const talukMap = {};
  let grandSalary = 0;
  let grandExpenses = 0;

  kendras.forEach(k => {
    if (!talukMap[k.taluka]) talukMap[k.taluka] = [];
    const expTotal = expenseMap[k.id] || 0;
    talukMap[k.taluka].push({
      gram: k.gram, teacher: k.teacher_name, salary: k.salary_amount,
      status: k.salary_status, expenses: expTotal, total: k.salary_amount + expTotal
    });
    grandSalary += k.salary_amount;
    grandExpenses += expTotal;
  });

  // District summary
  y = drawSectionHeading(doc, 'District Summary - Yadgir', y);
  const summaryHeaders = ['Taluk', 'Kendras', 'Total Salary', 'Other Expenses', 'Taluk Total'];
  const summaryWidths = [120, 60, 100, 100, 115];
  const summaryRows = [];
  const sortedTaluks = Object.keys(talukMap).sort();

  sortedTaluks.forEach(taluk => {
    const items = talukMap[taluk];
    const tSalary = items.reduce((s, i) => s + i.salary, 0);
    const tExp = items.reduce((s, i) => s + i.expenses, 0);
    summaryRows.push([taluk, String(items.length), formatCurrency(tSalary), formatCurrency(tExp), formatCurrency(tSalary + tExp)]);
  });

  // Add trust expenses row
  const trustTotal = trustExpenses.reduce((s, e) => s + e.amount, 0);
  if (trustTotal > 0) {
    summaryRows.push(['Trust Level', '-', '-', formatCurrency(trustTotal), formatCurrency(trustTotal)]);
  }

  // Grand total row
  summaryRows.push(['GRAND TOTAL', String(kendras.length), formatCurrency(grandSalary), formatCurrency(grandExpenses + trustTotal), formatCurrency(grandSalary + grandExpenses + trustTotal)]);

  y = drawTable(doc, startX, y, summaryHeaders, summaryRows, summaryWidths);
  y += 10;

  // Per-taluk detail tables
  sortedTaluks.forEach(taluk => {
    const items = talukMap[taluk];

    // Check page break
    if (y + 80 > doc.page.height - 60) {
      doc.addPage();
      y = 50;
    }

    y = drawSectionHeading(doc, taluk + ' Taluk (' + items.length + ' Kendras)', y);

    const headers = ['Sl', 'Village', 'Teacher', 'Salary (Rs)', 'Status', 'Expenses', 'Total'];
    const colWidths = [30, 90, 90, 75, 60, 70, 80];
    const rows = items.map((item, idx) => [
      String(idx + 1),
      item.gram,
      item.teacher,
      formatCurrency(item.salary),
      item.status.charAt(0).toUpperCase() + item.status.slice(1),
      formatCurrency(item.expenses),
      formatCurrency(item.total)
    ]);

    // Add subtotal
    const tSalary = items.reduce((s, i) => s + i.salary, 0);
    const tExp = items.reduce((s, i) => s + i.expenses, 0);
    rows.push(['', '', 'SUBTOTAL', formatCurrency(tSalary), '', formatCurrency(tExp), formatCurrency(tSalary + tExp)]);

    y = drawTable(doc, startX, y, headers, rows, colWidths);
    y += 10;
  });

  // Trust-level expenses section
  if (trustExpenses.length > 0) {
    if (y + 80 > doc.page.height - 60) {
      doc.addPage();
      y = 50;
    }
    y = drawSectionHeading(doc, 'Trust Level Expenses', y);
    const teHeaders = ['Sl', 'Description', 'Amount (Rs)'];
    const teWidths = [40, 350, 105];
    const teRows = trustExpenses.map((e, i) => [String(i + 1), e.description, formatCurrency(e.amount)]);
    teRows.push(['', 'TOTAL', formatCurrency(trustTotal)]);
    y = drawTable(doc, startX, y, teHeaders, teRows, teWidths);
    y += 10;
  }

  // Grand total box
  if (y + 40 > doc.page.height - 60) {
    doc.addPage();
    y = 50;
  }
  const gt = grandSalary + grandExpenses + trustTotal;
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#1a5276')
    .text('GRAND TOTAL: ' + formatCurrency(gt), startX, y, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: 'right'
    });

  // Footer
  y += 30;
  doc.font('Helvetica').fontSize(7).fillColor('#999999')
    .text('This is a system-generated report. For queries contact Trust administration.', startX, y);
}

module.exports = router;

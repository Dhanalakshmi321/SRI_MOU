const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin, ensureTeacherOrAdmin } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// Upload directory
// ---------------------------------------------------------------------------
const kendraPhotosDir = path.join(__dirname, '..', 'public', 'uploads', 'kendra-photos');

if (!fs.existsSync(kendraPhotosDir)) {
  fs.mkdirSync(kendraPhotosDir, { recursive: true });
}

// ---------------------------------------------------------------------------
// Multer – kendra photos (up to 5 images)
// Naming: kendra-{id}-{date}-{timestamp}.{ext}
// ---------------------------------------------------------------------------
const kendraPhotoStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, kendraPhotosDir);
  },
  filename: function (req, file, cb) {
    var kendraId  = req.body.kendra_id || 'unknown';
    var photoDate = req.body.photo_date || new Date().toISOString().split('T')[0];
    var timestamp = Date.now();
    var ext       = path.extname(file.originalname).toLowerCase();
    cb(null, 'kendra-' + kendraId + '-' + photoDate + '-' + timestamp + ext);
  }
});

const uploadKendraPhotos = multer({
  storage: kendraPhotoStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB per file
  fileFilter: function (req, file, cb) {
    var allowed = /jpeg|jpg|png|gif|webp/;
    var extOk  = allowed.test(path.extname(file.originalname).toLowerCase());
    var mimeOk = allowed.test(file.mimetype);
    if (extOk && mimeOk) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (jpg, png, gif, webp) are allowed'));
    }
  }
}).array('photos', 5);

// ---------------------------------------------------------------------------
// All routes require authentication
// ---------------------------------------------------------------------------
router.use(ensureAuthenticated);

// ---------------------------------------------------------------------------
// 1. GET / – Gallery view with filters (?kendra_id, ?date, ?days)
// ---------------------------------------------------------------------------
router.get('/', function (req, res) {
  try {
    var kendraIdFilter = req.query.kendra_id;
    var dateFilter     = req.query.date;
    var daysFilter     = req.query.days;

    // Fetch all active kendras for the dropdown
    var kendras = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
    ).all();

    var query = `
      SELECT p.*, k.name AS kendra_name
      FROM kendra_photos p
      LEFT JOIN kalika_kendras k ON p.kendra_id = k.id
    `;
    var conditions = [];
    var params = [];

    if (kendraIdFilter) {
      conditions.push('p.kendra_id = ?');
      params.push(kendraIdFilter);
    }

    if (dateFilter) {
      conditions.push('p.photo_date = ?');
      params.push(dateFilter);
    } else {
      // Default: show last N days (default 30)
      var days = parseInt(daysFilter, 10) || 30;
      var cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      var cutoffStr = cutoff.toISOString().split('T')[0];
      conditions.push('p.photo_date >= ?');
      params.push(cutoffStr);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY p.photo_date DESC, p.created_at DESC';

    var stmt = db.prepare(query);
    var photos = stmt.all.apply(stmt, params);

    res.render('photos/gallery', {
      photos: photos,
      kendras: kendras,
      filters: {
        kendra_id: kendraIdFilter || '',
        date: dateFilter || '',
        days: daysFilter || '30'
      }
    });
  } catch (err) {
    console.error('Photo gallery error:', err.message);
    req.flash('error', 'Could not load photo gallery');
    res.redirect('/dashboard');
  }
});

// ---------------------------------------------------------------------------
// 2. GET /upload – Upload form (teacher or admin)
// ---------------------------------------------------------------------------
router.get('/upload', ensureTeacherOrAdmin, function (req, res) {
  try {
    var kendras;
    if (req.session.user.role === 'teacher') {
      // Teachers see only their assigned kendra
      kendras = db.prepare(
        'SELECT id, name FROM kalika_kendras WHERE id = ? AND is_active = 1'
      ).all(req.session.user.kendra_id);
    } else {
      // Admins see all kendras
      kendras = db.prepare(
        'SELECT id, name FROM kalika_kendras WHERE is_active = 1 ORDER BY name'
      ).all();
    }

    res.render('photos/upload', { kendras: kendras });
  } catch (err) {
    console.error('Photo upload form error:', err.message);
    req.flash('error', 'Could not load upload form');
    res.redirect('/photos');
  }
});

// ---------------------------------------------------------------------------
// 3. POST /upload – Upload kendra photos (up to 5 at once)
// ---------------------------------------------------------------------------
router.post('/upload', ensureTeacherOrAdmin, function (req, res) {
  uploadKendraPhotos(req, res, function (err) {
    if (err) {
      console.error('Kendra photo upload error:', err.message);
      req.flash('error', 'Photo upload failed: ' + err.message);
      return res.redirect('/photos/upload');
    }

    if (!req.files || req.files.length === 0) {
      req.flash('error', 'No photos selected for upload');
      return res.redirect('/photos/upload');
    }

    try {
      var kendraId   = req.body.kendra_id;
      var photoDate  = req.body.photo_date || new Date().toISOString().split('T')[0];
      var caption    = req.body.caption || null;
      var uploadedBy = req.session.user.full_name;

      var insertPhoto = db.prepare(`
        INSERT INTO kendra_photos (kendra_id, photo_path, caption, photo_date, uploaded_by)
        VALUES (?, ?, ?, ?, ?)
      `);

      var insertAll = db.transaction(function (files) {
        for (var i = 0; i < files.length; i++) {
          var photoPath = '/uploads/kendra-photos/' + files[i].filename;
          insertPhoto.run(kendraId, photoPath, caption, photoDate, uploadedBy);
        }
      });

      insertAll(req.files);

      req.flash('success', req.files.length + ' photo(s) uploaded successfully');
    } catch (dbErr) {
      console.error('Save kendra photos error:', dbErr.message);
      req.flash('error', 'Could not save photo records');
    }

    res.redirect('/photos');
  });
});

// ---------------------------------------------------------------------------
// 4. GET /kendra/:kendraId – Photos for a specific kendra (?month, ?year)
// ---------------------------------------------------------------------------
router.get('/kendra/:kendraId', function (req, res) {
  try {
    var kendra = db.prepare(
      'SELECT id, name FROM kalika_kendras WHERE id = ?'
    ).get(req.params.kendraId);

    if (!kendra) {
      req.flash('error', 'Kendra not found');
      return res.redirect('/photos');
    }

    var month = req.query.month;
    var year  = req.query.year;

    var query = 'SELECT * FROM kendra_photos WHERE kendra_id = ?';
    var params = [req.params.kendraId];

    if (month && year) {
      query += " AND strftime('%m', photo_date) = ? AND strftime('%Y', photo_date) = ?";
      params.push(String(month).padStart(2, '0'), String(year));
    } else if (year) {
      query += " AND strftime('%Y', photo_date) = ?";
      params.push(String(year));
    }

    query += ' ORDER BY photo_date DESC, created_at DESC';

    var stmt = db.prepare(query);
    var photos = stmt.all.apply(stmt, params);

    res.render('photos/kendra-photos', {
      kendra: kendra,
      photos: photos,
      filters: { month: month || '', year: year || '' }
    });
  } catch (err) {
    console.error('Kendra photos error:', err.message);
    req.flash('error', 'Could not load kendra photos');
    res.redirect('/photos');
  }
});

// ---------------------------------------------------------------------------
// 5. POST /:id/delete – Delete photo (admin or teacher who uploaded)
// ---------------------------------------------------------------------------
router.post('/:id/delete', function (req, res) {
  try {
    var photo = db.prepare('SELECT * FROM kendra_photos WHERE id = ?').get(req.params.id);

    if (!photo) {
      req.flash('error', 'Photo not found');
      return res.redirect('back');
    }

    // Permission check: admin can delete any; teacher can delete only their own uploads
    var isAdmin    = req.session.user.role === 'admin';
    var isUploader = photo.uploaded_by === req.session.user.full_name;

    if (!isAdmin && !isUploader) {
      req.flash('error', 'You do not have permission to delete this photo');
      return res.redirect('back');
    }

    // Remove file from disk
    var filePath = path.join(__dirname, '..', 'public', photo.photo_path);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    db.prepare('DELETE FROM kendra_photos WHERE id = ?').run(req.params.id);
    req.flash('success', 'Photo deleted successfully');
  } catch (err) {
    console.error('Delete kendra photo error:', err.message);
    req.flash('error', 'Could not delete photo');
  }

  res.redirect('back');
});

// ---------------------------------------------------------------------------
// 6. GET /backup-info – Info about photos older than 30 days
// ---------------------------------------------------------------------------
router.get('/backup-info', function (req, res) {
  try {
    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    var cutoffStr = cutoff.toISOString().split('T')[0];

    var oldPhotos = db.prepare(`
      SELECT p.*, k.name AS kendra_name
      FROM kendra_photos p
      LEFT JOIN kalika_kendras k ON p.kendra_id = k.id
      WHERE p.photo_date < ?
      ORDER BY p.photo_date ASC
    `).all(cutoffStr);

    // Group photos by kendra for display
    var grouped = {};
    for (var i = 0; i < oldPhotos.length; i++) {
      var kendraName = oldPhotos[i].kendra_name || 'Unknown Kendra';
      if (!grouped[kendraName]) {
        grouped[kendraName] = [];
      }
      grouped[kendraName].push(oldPhotos[i]);
    }

    res.render('photos/backup', {
      oldPhotos: oldPhotos,
      grouped: grouped,
      totalCount: oldPhotos.length
    });
  } catch (err) {
    console.error('Backup info error:', err.message);
    req.flash('error', 'Could not load backup information');
    res.redirect('/photos');
  }
});

module.exports = router;

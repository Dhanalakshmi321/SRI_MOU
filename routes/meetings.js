const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../database/setup');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// Upload directories
// ---------------------------------------------------------------------------
const meetingPhotosDir = path.join(__dirname, '..', 'public', 'uploads', 'meeting-photos');
const resourcesDir = path.join(__dirname, '..', 'public', 'uploads', 'resources');

if (!fs.existsSync(meetingPhotosDir)) {
  fs.mkdirSync(meetingPhotosDir, { recursive: true });
}
if (!fs.existsSync(resourcesDir)) {
  fs.mkdirSync(resourcesDir, { recursive: true });
}

// ---------------------------------------------------------------------------
// Multer – meeting photos (up to 10 images)
// ---------------------------------------------------------------------------
const photoStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, meetingPhotosDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'meeting-' + req.params.id + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const uploadPhotos = multer({
  storage: photoStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB per file
  fileFilter: function (req, file, cb) {
    const allowed = /jpeg|jpg|png|gif|webp/;
    const extOk = allowed.test(path.extname(file.originalname).toLowerCase());
    const mimeOk = allowed.test(file.mimetype);
    if (extOk && mimeOk) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (jpg, png, gif, webp) are allowed'));
    }
  }
}).array('photos', 10);

// ---------------------------------------------------------------------------
// Multer – resource papers (single PDF or image)
// ---------------------------------------------------------------------------
const resourceStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, resourcesDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'resource-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const uploadResource = multer({
  storage: resourceStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: function (req, file, cb) {
    const allowed = /jpeg|jpg|png|gif|webp|pdf/;
    const extOk = allowed.test(path.extname(file.originalname).toLowerCase());
    if (extOk) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and image files are allowed'));
    }
  }
}).single('file');

// ---------------------------------------------------------------------------
// All routes require authentication
// ---------------------------------------------------------------------------
router.use(ensureAuthenticated);

// ---------------------------------------------------------------------------
// 1. GET / – List all meetings ordered by date desc
// ---------------------------------------------------------------------------
router.get('/', function (req, res) {
  try {
    const meetings = db.prepare(`
      SELECT m.*,
        (SELECT COUNT(*) FROM meeting_photos  WHERE meeting_id = m.id) AS photo_count,
        (SELECT COUNT(*) FROM meeting_speeches WHERE meeting_id = m.id) AS speech_count
      FROM meetings m
      ORDER BY m.meeting_date DESC
    `).all();

    res.render('meetings/list', { meetings: meetings });
  } catch (err) {
    console.error('Meetings list error:', err.message);
    req.flash('error', 'Could not load meetings');
    res.redirect('/dashboard');
  }
});

// ---------------------------------------------------------------------------
// 2. GET /add – Add meeting form (admin only)
// ---------------------------------------------------------------------------
router.get('/add', ensureAdmin, function (req, res) {
  res.render('meetings/form', { mode: 'add', meeting: {} });
});

// ---------------------------------------------------------------------------
// Combined multer for add meeting form (photos + resource file)
var combinedUpload = multer({
  storage: multer.diskStorage({
    destination: function (req, file, cb) {
      if (file.fieldname === 'photos') cb(null, meetingPhotosDir);
      else if (file.fieldname === 'resource_file') cb(null, resourcesDir);
      else cb(null, meetingPhotosDir);
    },
    filename: function (req, file, cb) {
      var uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      var prefix = file.fieldname === 'resource_file' ? 'resource-' : 'meeting-new-';
      cb(null, prefix + uniqueSuffix + path.extname(file.originalname));
    }
  }),
  limits: { fileSize: 10 * 1024 * 1024 }
}).fields([
  { name: 'photos', maxCount: 10 },
  { name: 'resource_file', maxCount: 1 }
]);

// 3. POST /add – Create meeting with photos, speech, and resource
// ---------------------------------------------------------------------------
router.post('/add', ensureAdmin, function (req, res) {
  combinedUpload(req, res, function (err) {
    if (err) {
      console.error('Upload error:', err.message);
      req.flash('error', 'Upload error: ' + err.message);
      return res.redirect('/meetings/add');
    }

    var title        = req.body.title;
    var meeting_date = req.body.meeting_date;
    var venue        = req.body.venue;
    var agenda       = req.body.agenda;
    var summary      = req.body.summary;
    var guests       = req.body.guests;

    try {
      // Parse comma-separated guests into a JSON array
      var guestsJson = null;
      if (guests && guests.trim()) {
        var guestList = guests.split(',').map(function (g) { return g.trim(); }).filter(function (g) { return g; });
        guestsJson = JSON.stringify(guestList);
      }

      var result = db.prepare(
        'INSERT INTO meetings (title, meeting_date, venue, agenda, summary, guests) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(title, meeting_date, venue || null, agenda || null, summary || null, guestsJson);

      var meetingId = result.lastInsertRowid;

      // Save uploaded photos
      if (req.files && req.files.photos && req.files.photos.length > 0) {
        var photoCaption = req.body.photo_caption || '';
        var insertPhoto = db.prepare(
          'INSERT INTO meeting_photos (meeting_id, photo_path, caption, uploaded_at) VALUES (?, ?, ?, datetime(\'now\'))'
        );
        req.files.photos.forEach(function (file) {
          insertPhoto.run(meetingId, '/uploads/meeting-photos/' + file.filename, photoCaption);
        });
      }

      // Save speakers (supports multiple via arrays)
      var speakerNames = req.body['speaker_name[]'] || req.body.speaker_name;
      var speakerDesignations = req.body['speaker_designation[]'] || req.body.speaker_designation;
      var speakerTopics = req.body['speaker_topic[]'] || req.body.speaker_topic;
      var speechSummaries = req.body['speech_summary[]'] || req.body.speech_summary;

      // Normalize to arrays
      if (speakerNames && !Array.isArray(speakerNames)) speakerNames = [speakerNames];
      if (speakerDesignations && !Array.isArray(speakerDesignations)) speakerDesignations = [speakerDesignations];
      if (speakerTopics && !Array.isArray(speakerTopics)) speakerTopics = [speakerTopics];
      if (speechSummaries && !Array.isArray(speechSummaries)) speechSummaries = [speechSummaries];

      if (speakerNames && speakerNames.length > 0) {
        var insertSpeech = db.prepare(
          'INSERT INTO meeting_speeches (meeting_id, speaker_name, speaker_designation, topic, summary) VALUES (?, ?, ?, ?, ?)'
        );
        speakerNames.forEach(function(name, i) {
          if (name && name.trim()) {
            insertSpeech.run(
              meetingId,
              name.trim(),
              (speakerDesignations && speakerDesignations[i]) ? speakerDesignations[i] : null,
              (speakerTopics && speakerTopics[i]) ? speakerTopics[i] : null,
              (speechSummaries && speechSummaries[i]) ? speechSummaries[i] : null
            );
          }
        });
      }

      // Save resource paper if uploaded
      if (req.files && req.files.resource_file && req.files.resource_file.length > 0) {
        var resFile = req.files.resource_file[0];
        db.prepare(
          'INSERT INTO resource_papers (meeting_id, title, description, file_path, distributed_date) VALUES (?, ?, ?, ?, ?)'
        ).run(
          meetingId,
          req.body.resource_title || resFile.originalname,
          req.body.resource_description || null,
          '/uploads/resources/' + resFile.filename,
          meeting_date
        );
      }

      req.flash('success', 'Meeting created successfully with all attachments');
      res.redirect('/meetings/' + meetingId);
    } catch (err) {
      console.error('Create meeting error:', err.message);
      req.flash('error', 'Could not create meeting');
      res.redirect('/meetings/add');
    }
  });
});

// ---------------------------------------------------------------------------
// 4. GET /:id – View meeting with all details
// ---------------------------------------------------------------------------
router.get('/:id', function (req, res) {
  try {
    var meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(req.params.id);

    if (!meeting) {
      req.flash('error', 'Meeting not found');
      return res.redirect('/meetings');
    }

    var speeches = db.prepare(
      'SELECT * FROM meeting_speeches WHERE meeting_id = ? ORDER BY created_at'
    ).all(req.params.id);

    var photos = db.prepare(
      'SELECT * FROM meeting_photos WHERE meeting_id = ? ORDER BY uploaded_at'
    ).all(req.params.id);

    var resourcePapers = db.prepare(
      'SELECT * FROM resource_papers WHERE meeting_id = ? ORDER BY created_at'
    ).all(req.params.id);

    // Parse guests JSON
    var guests = [];
    if (meeting.guests) {
      try {
        guests = JSON.parse(meeting.guests);
      } catch (e) {
        guests = [];
      }
    }

    res.render('meetings/view', {
      meeting: meeting,
      speeches: speeches,
      photos: photos,
      resourcePapers: resourcePapers,
      guests: guests
    });
  } catch (err) {
    console.error('View meeting error:', err.message);
    req.flash('error', 'Could not load meeting details');
    res.redirect('/meetings');
  }
});

// ---------------------------------------------------------------------------
// 5. GET /:id/edit – Edit meeting form (admin only)
// ---------------------------------------------------------------------------
router.get('/:id/edit', ensureAdmin, function (req, res) {
  try {
    var meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(req.params.id);

    if (!meeting) {
      req.flash('error', 'Meeting not found');
      return res.redirect('/meetings');
    }

    // Convert guests JSON back to comma-separated string for the form
    var guestsStr = '';
    if (meeting.guests) {
      try {
        var guestArr = JSON.parse(meeting.guests);
        if (Array.isArray(guestArr)) {
          guestsStr = guestArr.map(function (g) {
            return typeof g === 'object' ? g.name : g;
          }).join(', ');
        }
      } catch (e) {
        guestsStr = '';
      }
    }
    meeting.guestsStr = guestsStr;

    res.render('meetings/form', { mode: 'edit', meeting: meeting });
  } catch (err) {
    console.error('Edit meeting form error:', err.message);
    req.flash('error', 'Could not load meeting for editing');
    res.redirect('/meetings');
  }
});

// ---------------------------------------------------------------------------
// 6. POST /:id/edit – Update meeting
// ---------------------------------------------------------------------------
router.post('/:id/edit', ensureAdmin, function (req, res) {
  var title        = req.body.title;
  var meeting_date = req.body.meeting_date;
  var venue        = req.body.venue;
  var agenda       = req.body.agenda;
  var summary      = req.body.summary;
  var guests       = req.body.guests;

  try {
    var guestsJson = null;
    if (guests && guests.trim()) {
      var guestList = guests.split(',').map(function (g) { return g.trim(); }).filter(function (g) { return g; });
      guestsJson = JSON.stringify(guestList);
    }

    db.prepare(`
      UPDATE meetings
      SET title = ?, meeting_date = ?, venue = ?, agenda = ?, summary = ?, guests = ?
      WHERE id = ?
    `).run(title, meeting_date, venue || null, agenda || null, summary || null, guestsJson, req.params.id);

    req.flash('success', 'Meeting updated successfully');
    res.redirect('/meetings/' + req.params.id);
  } catch (err) {
    console.error('Update meeting error:', err.message);
    req.flash('error', 'Could not update meeting');
    res.redirect('/meetings/' + req.params.id + '/edit');
  }
});

// ---------------------------------------------------------------------------
// 7. POST /:id/add-speech – Add speech record to meeting
// ---------------------------------------------------------------------------
router.post('/:id/add-speech', function (req, res) {
  var speaker_name        = req.body.speaker_name;
  var speaker_designation = req.body.speaker_designation;
  var topic               = req.body.topic;
  var summary             = req.body.summary;

  try {
    db.prepare(`
      INSERT INTO meeting_speeches (meeting_id, speaker_name, speaker_designation, topic, summary)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.params.id, speaker_name, speaker_designation || null, topic || null, summary || null);

    req.flash('success', 'Speech record added successfully');
  } catch (err) {
    console.error('Add speech error:', err.message);
    req.flash('error', 'Could not add speech record');
  }

  res.redirect('/meetings/' + req.params.id);
});

// ---------------------------------------------------------------------------
// 8. POST /:id/upload-photos – Upload multiple meeting photos (up to 10)
// ---------------------------------------------------------------------------
router.post('/:id/upload-photos', function (req, res) {
  uploadPhotos(req, res, function (err) {
    if (err) {
      console.error('Photo upload error:', err.message);
      req.flash('error', 'Photo upload failed: ' + err.message);
      return res.redirect('/meetings/' + req.params.id);
    }

    if (!req.files || req.files.length === 0) {
      req.flash('error', 'No photos selected for upload');
      return res.redirect('/meetings/' + req.params.id);
    }

    try {
      var insertPhoto = db.prepare(`
        INSERT INTO meeting_photos (meeting_id, photo_path, caption)
        VALUES (?, ?, ?)
      `);

      var insertAll = db.transaction(function (files) {
        for (var i = 0; i < files.length; i++) {
          var photoPath = '/uploads/meeting-photos/' + files[i].filename;
          insertPhoto.run(req.params.id, photoPath, req.body.caption || null);
        }
      });

      insertAll(req.files);

      req.flash('success', req.files.length + ' photo(s) uploaded successfully');
    } catch (dbErr) {
      console.error('Save photos error:', dbErr.message);
      req.flash('error', 'Could not save photo records');
    }

    res.redirect('/meetings/' + req.params.id);
  });
});

// ---------------------------------------------------------------------------
// 9. POST /:id/add-resource – Upload resource paper (PDF/image)
// ---------------------------------------------------------------------------
router.post('/:id/add-resource', function (req, res) {
  uploadResource(req, res, function (err) {
    if (err) {
      console.error('Resource upload error:', err.message);
      req.flash('error', 'Resource upload failed: ' + err.message);
      return res.redirect('/meetings/' + req.params.id);
    }

    try {
      var filePath = req.file ? '/uploads/resources/' + req.file.filename : null;

      db.prepare(`
        INSERT INTO resource_papers (meeting_id, title, description, file_path, distributed_date)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        req.params.id,
        req.body.title,
        req.body.description || null,
        filePath,
        req.body.distributed_date || null
      );

      req.flash('success', 'Resource paper added successfully');
    } catch (dbErr) {
      console.error('Save resource error:', dbErr.message);
      req.flash('error', 'Could not save resource paper');
    }

    res.redirect('/meetings/' + req.params.id);
  });
});

// ---------------------------------------------------------------------------
// 10. POST /speech/:speechId/delete – Delete speech (admin only)
// ---------------------------------------------------------------------------
router.post('/speech/:speechId/delete', ensureAdmin, function (req, res) {
  try {
    db.prepare('DELETE FROM meeting_speeches WHERE id = ?').run(req.params.speechId);
    req.flash('success', 'Speech record deleted');
  } catch (err) {
    console.error('Delete speech error:', err.message);
    req.flash('error', 'Could not delete speech record');
  }

  res.redirect('back');
});

// ---------------------------------------------------------------------------
// 11. POST /photo/:photoId/delete – Delete photo and file (admin only)
// ---------------------------------------------------------------------------
router.post('/photo/:photoId/delete', ensureAdmin, function (req, res) {
  try {
    var photo = db.prepare('SELECT * FROM meeting_photos WHERE id = ?').get(req.params.photoId);

    if (photo) {
      // Remove file from disk
      var filePath = path.join(__dirname, '..', 'public', photo.photo_path);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      db.prepare('DELETE FROM meeting_photos WHERE id = ?').run(req.params.photoId);
      req.flash('success', 'Photo deleted');
    } else {
      req.flash('error', 'Photo not found');
    }
  } catch (err) {
    console.error('Delete photo error:', err.message);
    req.flash('error', 'Could not delete photo');
  }

  res.redirect('back');
});

module.exports = router;

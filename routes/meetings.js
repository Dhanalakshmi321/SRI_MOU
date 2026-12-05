const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const db = require('../database/db');
const { uploadFile, deleteFromStorage, objectPathFromUrl } = require('../lib/storage');
const { ensureAuthenticated, ensureAdmin } = require('../middleware/auth');

const MEETING_PHOTO_BUCKET = 'meeting-photos';
const RESOURCE_BUCKET = 'resources';

// ---------------------------------------------------------------------------
// Multer – meeting photos (up to 10 images), kept in memory then sent to Storage
// ---------------------------------------------------------------------------
const uploadPhotos = multer({
  storage: multer.memoryStorage(),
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
const uploadResource = multer({
  storage: multer.memoryStorage(),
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
router.get('/', async function (req, res) {
  try {
    const meetings = await db.all(`
      SELECT m.*,
        (SELECT COUNT(*)::int FROM meeting_photos  WHERE meeting_id = m.id) AS photo_count,
        (SELECT COUNT(*)::int FROM meeting_speeches WHERE meeting_id = m.id) AS speech_count
      FROM meetings m
      ORDER BY m.meeting_date DESC
    `);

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
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
}).fields([
  { name: 'photos', maxCount: 10 },
  { name: 'resource_file', maxCount: 1 }
]);

// 3. POST /add – Create meeting with photos, speech, and resource
// ---------------------------------------------------------------------------
router.post('/add', ensureAdmin, function (req, res) {
  combinedUpload(req, res, async function (err) {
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

      var meetingRow = await db.get(
        'INSERT INTO meetings (title, meeting_date, venue, agenda, summary, guests) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
        [title, meeting_date, venue || null, agenda || null, summary || null, guestsJson]
      );

      var meetingId = meetingRow.id;

      // Save uploaded photos
      if (req.files && req.files.photos && req.files.photos.length > 0) {
        var photoCaption = req.body.photo_caption || '';
        for (const file of req.files.photos) {
          const photoUrl = await uploadFile(MEETING_PHOTO_BUCKET, 'meeting', file);
          await db.run(
            'INSERT INTO meeting_photos (meeting_id, photo_path, caption, uploaded_at) VALUES (?, ?, ?, to_char(now() AT TIME ZONE \'UTC\', \'YYYY-MM-DD HH24:MI:SS\'))',
            [meetingId, photoUrl, photoCaption]
          );
        }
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
        for (var i = 0; i < speakerNames.length; i++) {
          var name = speakerNames[i];
          if (name && name.trim()) {
            await db.run(
              'INSERT INTO meeting_speeches (meeting_id, speaker_name, speaker_designation, topic, summary) VALUES (?, ?, ?, ?, ?)',
              [
                meetingId,
                name.trim(),
                (speakerDesignations && speakerDesignations[i]) ? speakerDesignations[i] : null,
                (speakerTopics && speakerTopics[i]) ? speakerTopics[i] : null,
                (speechSummaries && speechSummaries[i]) ? speechSummaries[i] : null
              ]
            );
          }
        }
      }

      // Save resource paper if uploaded
      if (req.files && req.files.resource_file && req.files.resource_file.length > 0) {
        var resFile = req.files.resource_file[0];
        var resourceUrl = await uploadFile(RESOURCE_BUCKET, 'resource', resFile);
        await db.run(
          'INSERT INTO resource_papers (meeting_id, title, description, file_path, distributed_date) VALUES (?, ?, ?, ?, ?)',
          [
            meetingId,
            req.body.resource_title || resFile.originalname,
            req.body.resource_description || null,
            resourceUrl,
            meeting_date
          ]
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
router.get('/:id', async function (req, res) {
  try {
    var meeting = await db.get('SELECT * FROM meetings WHERE id = ?', [req.params.id]);

    if (!meeting) {
      req.flash('error', 'Meeting not found');
      return res.redirect('/meetings');
    }

    var speeches = await db.all(
      'SELECT * FROM meeting_speeches WHERE meeting_id = ? ORDER BY created_at',
      [req.params.id]
    );

    var photos = await db.all(
      'SELECT * FROM meeting_photos WHERE meeting_id = ? ORDER BY uploaded_at',
      [req.params.id]
    );

    var resourcePapers = await db.all(
      'SELECT * FROM resource_papers WHERE meeting_id = ? ORDER BY created_at',
      [req.params.id]
    );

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
      resources: resourcePapers,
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
router.get('/:id/edit', ensureAdmin, async function (req, res) {
  try {
    var meeting = await db.get('SELECT * FROM meetings WHERE id = ?', [req.params.id]);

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
router.post('/:id/edit', ensureAdmin, async function (req, res) {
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

    await db.run(`
      UPDATE meetings
      SET title = ?, meeting_date = ?, venue = ?, agenda = ?, summary = ?, guests = ?
      WHERE id = ?
    `, [title, meeting_date, venue || null, agenda || null, summary || null, guestsJson, req.params.id]);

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
router.post('/:id/add-speech', async function (req, res) {
  var speaker_name        = req.body.speaker_name;
  var speaker_designation = req.body.speaker_designation;
  var topic               = req.body.topic;
  var summary             = req.body.summary;

  try {
    await db.run(`
      INSERT INTO meeting_speeches (meeting_id, speaker_name, speaker_designation, topic, summary)
      VALUES (?, ?, ?, ?, ?)
    `, [req.params.id, speaker_name, speaker_designation || null, topic || null, summary || null]);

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
  uploadPhotos(req, res, async function (err) {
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
      await db.transaction(async function (tx) {
        for (var i = 0; i < req.files.length; i++) {
          var photoUrl = await uploadFile(MEETING_PHOTO_BUCKET, 'meeting', req.files[i]);
          await tx.run(`
            INSERT INTO meeting_photos (meeting_id, photo_path, caption)
            VALUES (?, ?, ?)
          `, [req.params.id, photoUrl, req.body.caption || null]);
        }
      });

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
  uploadResource(req, res, async function (err) {
    if (err) {
      console.error('Resource upload error:', err.message);
      req.flash('error', 'Resource upload failed: ' + err.message);
      return res.redirect('/meetings/' + req.params.id);
    }

    try {
      var filePath = req.file ? await uploadFile(RESOURCE_BUCKET, 'resource', req.file) : null;

      await db.run(`
        INSERT INTO resource_papers (meeting_id, title, description, file_path, distributed_date)
        VALUES (?, ?, ?, ?, ?)
      `, [
        req.params.id,
        req.body.title,
        req.body.description || null,
        filePath,
        req.body.distributed_date || null
      ]);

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
router.post('/speech/:speechId/delete', ensureAdmin, async function (req, res) {
  try {
    await db.run('DELETE FROM meeting_speeches WHERE id = ?', [req.params.speechId]);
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
router.post('/photo/:photoId/delete', ensureAdmin, async function (req, res) {
  try {
    var photo = await db.get('SELECT * FROM meeting_photos WHERE id = ?', [req.params.photoId]);

    if (photo) {
      // Remove file from Supabase Storage (legacy local-path rows are skipped)
      var objectPath = objectPathFromUrl(MEETING_PHOTO_BUCKET, photo.photo_path);
      if (objectPath) {
        await deleteFromStorage(MEETING_PHOTO_BUCKET, objectPath);
      }

      await db.run('DELETE FROM meeting_photos WHERE id = ?', [req.params.photoId]);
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

require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

function publicUrlFor(bucket, objectPath) {
  return supabase.storage.from(bucket).getPublicUrl(objectPath).data.publicUrl;
}

async function uploadToStorage(bucket, objectPath, buffer, contentType) {
  const { error } = await supabase.storage
    .from(bucket)
    .upload(objectPath, buffer, { contentType, upsert: false });
  if (error) throw new Error('Storage upload failed: ' + error.message);
  return publicUrlFor(bucket, objectPath);
}

// Stores a multer memory-storage file under a random, unguessable name
async function uploadFile(bucket, prefix, file) {
  const name = prefix + '-' + Date.now() + '-' + crypto.randomBytes(6).toString('hex') +
    path.extname(file.originalname).toLowerCase();
  return uploadToStorage(bucket, name, file.buffer, file.mimetype);
}

async function deleteFromStorage(bucket, objectPath) {
  const { error } = await supabase.storage.from(bucket).remove([objectPath]);
  if (error) throw new Error('Storage delete failed: ' + error.message);
}

// Reads the object key back out of a URL produced by publicUrlFor
function objectPathFromUrl(bucket, url) {
  const marker = '/object/public/' + bucket + '/';
  const idx = url ? url.indexOf(marker) : -1;
  return idx === -1 ? null : decodeURIComponent(url.slice(idx + marker.length));
}

module.exports = {
  supabase,
  publicUrlFor,
  uploadToStorage,
  uploadFile,
  deleteFromStorage,
  objectPathFromUrl
};

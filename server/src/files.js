const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const { ApiError } = require('./util');

const dir = path.resolve(__dirname, '..', process.env.NODE_ENV === 'test' ? 'uploads-test' : 'uploads');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const MAGIC = Buffer.from('PGV1');

// Files live on disk, or in an S3-compatible bucket when S3_BUCKET is set. Either way they are encrypted first.
let client;
function s3() {
  const { S3Client } = require('@aws-sdk/client-s3');
  client ??= new S3Client({
    region: process.env.S3_REGION || 'ap-south-1',
    ...(process.env.S3_ENDPOINT && { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true }),
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return client;
}
const at = (name) => ({ Bucket: process.env.S3_BUCKET, Key: path.basename(name) });

async function put(name, data) {
  if (process.env.S3_BUCKET) return s3().send(new (require('@aws-sdk/client-s3').PutObjectCommand)({ ...at(name), Body: data }));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), data);
}
async function get(name) {
  if (process.env.S3_BUCKET) {
    try {
      const r = await s3().send(new (require('@aws-sdk/client-s3').GetObjectCommand)(at(name)));
      return Buffer.from(await r.Body.transformToByteArray());
    } catch (e) {
      if (e.name !== 'NoSuchKey') throw e; // not in the bucket: it may be an older file still on disk
    }
  }
  try { return await fs.readFile(path.join(dir, path.basename(name))); }
  catch { throw new ApiError(404, 'No file is attached to this record'); }
}

function key() {
  const k = process.env.FILE_KEY || '';
  if (!/^[0-9a-f]{64}$/i.test(k)) throw new Error('FILE_KEY must be 64 hex characters (see server/.env.example)');
  return Buffer.from(k, 'hex');
}

// Decide the type from the file's bytes, not from its name or the browser's claim.
function sniff(b) {
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return ['png', 'image/png'];
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return ['jpg', 'image/jpeg'];
  if (b.subarray(0, 5).toString() === '%PDF-') return ['pdf', 'application/pdf'];
  throw new ApiError(400, 'Upload a PNG, JPG or PDF file');
}

// On disk: "PGV1" + 12-byte IV + 16-byte tag + AES-256-GCM ciphertext.
async function save(file, message = 'Attach your payment screenshot') {
  if (!file) throw new ApiError(400, message);
  const [ext, mime] = sniff(file.buffer);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(file.buffer), c.final()]);
  const name = `${crypto.randomUUID()}.${ext}`;
  await put(name, Buffer.concat([MAGIC, iv, c.getAuthTag(), body]));
  return { file: name, mime };
}

async function read(name) {
  const raw = await get(name);
  if (!raw.subarray(0, 4).equals(MAGIC)) return raw; // uploaded before encryption was added
  const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(4, 16));
  d.setAuthTag(raw.subarray(16, 32));
  return Buffer.concat([d.update(raw.subarray(32)), d.final()]);
}

async function send(res, record) {
  if (!record.file) throw new ApiError(404, 'No file is attached to this record');
  const data = await read(record.file);
  res.type(record.mime).send(data);
}
async function remove(name) {
  if (!name) return;
  if (process.env.S3_BUCKET) await s3().send(new (require('@aws-sdk/client-s3').DeleteObjectCommand)(at(name))).catch((e) => console.error('S3 delete failed:', e.message));
  await fs.unlink(path.join(dir, path.basename(name))).catch(() => {});
}

module.exports = { upload, save, read, send, remove, dir };

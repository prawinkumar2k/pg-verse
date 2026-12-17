require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { ZodError } = require('zod');
const { MulterError } = require('multer');
const { db } = require('./db');
const { ApiError } = require('./util');

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
// blob: is needed for previewing payment screenshots, which are fetched with the access token.
app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'blob:'], connectSrc: ["'self'", 'blob:'] } } }));
app.use(express.json());
app.use(cookieParser());
app.get('/api/health', async (req, res) => { await db.$queryRaw`SELECT 1`; res.json({ ok: true }); });
app.use('/api/v1/auth', require('./routes/auth'));
app.use('/api/v1/public', require('./routes/public'));
app.use('/api/v1/support', require('./routes/support'));
app.use('/api/v1/owner', require('./routes/owner'));
app.use('/api/v1/money', require('./routes/money'));
app.use('/api/v1/ops', require('./routes/ops'));
app.use('/api/v1/messages', require('./routes/messages'));
app.use('/api/v1/tenant', require('./routes/tenant'));
app.use('/api/v1/admin', require('./routes/admin'));
app.use('/api/v1/dealpost', require('./routes/dealpost'));
app.use('/api/v1/platform', require('./routes/platform'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// The Windows installer, once it has been built into downloads/.
app.use('/downloads', express.static(path.resolve(__dirname, '../../downloads'), { index: false }), (req, res) => res.status(404).json({ error: 'Not found' }));

// In production the API also serves the built React app.
const dist = path.resolve(__dirname, '../../client/dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/.*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
  if (err instanceof MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File must be under 5 MB' : 'Upload failed' });
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error(err);
  if (!err.status || err.status >= 500) require('./alerts').alertAdmins(`${req.method} ${req.baseUrl}${req.route?.path || ''}`, err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});
module.exports = app;

// Saves the database and the uploaded files to backups/<timestamp>/.
// The files are encrypted: keep a copy of FILE_KEY from server/.env somewhere else.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const env = fs.readFileSync(path.join(root, 'server/.env'), 'utf8');
const url = new URL(process.env.DATABASE_URL || env.match(/^DATABASE_URL="?([^"\r\n]+)/m)[1]);
const win = 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysqldump.exe';
const bin = process.env.MYSQLDUMP_PATH || (fs.existsSync(win) ? win : 'mysqldump');
// --auto is the daily run: named apart from manual backups, and only the newest 14 are kept.
const auto = process.argv.includes('--auto');
const out = path.join(root, 'backups', (auto ? 'auto-' : '') + new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(out, { recursive: true });
execFileSync(bin, [
  '-h', url.hostname, '-P', url.port || '3306', '-u', decodeURIComponent(url.username),
  '--single-transaction', '--no-tablespaces', '--result-file=' + path.join(out, 'database.sql'), url.pathname.slice(1),
], { stdio: 'inherit', env: { ...process.env, MYSQL_PWD: decodeURIComponent(url.password) } });
const uploads = path.join(root, 'server/uploads');
if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(out, 'uploads'), { recursive: true });
if (auto) {
  const old = fs.readdirSync(path.join(root, 'backups')).filter((n) => /^auto-\d{4}-/.test(n)).sort().reverse().slice(14);
  for (const n of old) fs.rmSync(path.join(root, 'backups', n), { recursive: true, force: true });
}
console.log('Backup saved to ' + out);

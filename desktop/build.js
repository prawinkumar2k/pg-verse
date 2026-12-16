// Builds the Windows installer and puts it where the website serves it from.
//   npm run build -- https://pg.yourdomain.com
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const given = process.argv[2];
const file = path.join(__dirname, 'config.json');
if (given) {
  const u = new URL(given);
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('The live address must start with https://');
  fs.writeFileSync(file, JSON.stringify({ url: u.origin }, null, 2) + '\n');
}
const { url } = JSON.parse(fs.readFileSync(file, 'utf8'));
console.log(`Building PGVERSE for Windows, pointing at ${url}`);
execSync('npx electron-builder --win --publish never', { cwd: __dirname, stdio: 'inherit' });

const out = path.resolve(__dirname, '../downloads');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'release', 'PGVERSE-Setup.exe'), path.join(out, 'PGVERSE-Setup.exe'));
console.log(`\nInstaller ready: ${path.join(out, 'PGVERSE-Setup.exe')}`);
if (new URL(url).hostname === 'localhost') console.log('NOTE: this build only works on this computer. Rebuild with your live address before giving it to anyone.');

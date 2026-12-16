// Builds the Android app and puts the APK where the website serves it from.
//   npm run build -- https://pg.yourdomain.com
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const file = path.join(__dirname, 'app.json');
if (process.argv[2]) {
  const u = new URL(process.argv[2]);
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('The live address must start with https://');
  fs.writeFileSync(file, JSON.stringify({ url: u.origin }, null, 2) + '\n');
}
const { url } = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(path.join(__dirname, 'www', 'index.html'), '<!DOCTYPE html><meta http-equiv="refresh" content="0;url=' + new URL('/app', url).href + '">');
console.log('Building PGVERSE for Android, pointing at ' + url);
const run = (cmd, cwd = __dirname) => execSync(cmd, { cwd, stdio: 'inherit' });
run('npx cap sync android');
const android = path.join(__dirname, 'android');
// Signed release build when the signing key exists (see make-key.js), otherwise a debug build for testing.
const signed = fs.existsSync(path.join(require('os').homedir(), '.pgverse-signing', 'signing.properties'));
const kind = signed ? 'release' : 'debug';
const task = signed ? 'assembleRelease' : 'assembleDebug';
run('"' + path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew') + '" ' + task, android);

const out = path.resolve(__dirname, '../downloads');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(android, `app/build/outputs/apk/${kind}/app-${kind}.apk`), path.join(out, 'PGVERSE.apk'));
console.log('\n' + (signed ? 'Signed release' : 'Debug') + ' APK ready: ' + path.join(out, 'PGVERSE.apk'));
if (new URL(url).hostname === 'localhost') console.log('NOTE: this build talks to localhost. To try it on a phone over USB: adb reverse tcp:5173 tcp:5173');

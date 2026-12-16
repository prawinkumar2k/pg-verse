// Creates the key that signs the Android app. Run once. The key stays outside the project, in ~/.pgverse-signing/
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const dir = path.join(os.homedir(), '.pgverse-signing');
if (fs.existsSync(dir)) { console.log('A signing key folder already exists, leaving it alone: ' + dir); process.exit(); }
fs.mkdirSync(dir);
const password = crypto.randomBytes(24).toString('base64url');
const keytool = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'keytool') : 'keytool';
execFileSync(keytool, ['-genkeypair', '-keystore', path.join(dir, 'pgverse.p12'), '-storetype', 'PKCS12', '-alias', 'pgverse',
  '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=PGVERSE, O=Deal Post Private Limited, C=IN',
  '-storepass:env', 'PGVERSE_KEY_PASS'], { stdio: 'inherit', env: { ...process.env, PGVERSE_KEY_PASS: password } });
fs.writeFileSync(path.join(dir, 'signing.properties'), 'storeFile=pgverse.p12\nkeyAlias=pgverse\npassword=' + password + '\n', { mode: 0o600 });
console.log('Signing key created in ' + dir + '\nCopy this whole folder somewhere safe.');

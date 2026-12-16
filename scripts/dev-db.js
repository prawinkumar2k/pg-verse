// Runs a private MySQL just for this project on 127.0.0.1:3307.
// Data lives outside OneDrive. Your system MySQL is not touched.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const os = require('os');

const PORT = 3307;
const base = path.join(process.env.LOCALAPPDATA || os.homedir(), 'pgverse-dev-mysql');
const datadir = path.join(base, 'data');
const winDefault = 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysqld.exe';
const mysqld = process.env.MYSQLD_PATH || (fs.existsSync(winDefault) ? winDefault : 'mysqld');

const sock = net.connect(PORT, '127.0.0.1');
sock.once('connect', () => {
  sock.destroy();
  console.log(`MySQL already running on ${PORT}`);
  setInterval(() => {}, 1 << 30);
});
sock.once('error', () => {
  const init = path.join(base, 'init.sql');
  if (!fs.existsSync(datadir)) {
    fs.mkdirSync(base, { recursive: true });
    console.log('First run: creating dev database files...');
    const r = spawnSync(mysqld, ['--no-defaults', '--initialize-insecure', `--datadir=${datadir}`], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);
  }
  fs.writeFileSync(init, 'CREATE DATABASE IF NOT EXISTS pgverse;\nCREATE DATABASE IF NOT EXISTS pgverse_test;\n');
  const child = spawn(mysqld, [
    '--no-defaults', '--console', `--datadir=${datadir}`, `--port=${PORT}`,
    '--bind-address=127.0.0.1', '--mysqlx=OFF', '--skip-log-bin', `--init-file=${init}`,
    '--log-error-verbosity=1',
  ], { stdio: 'inherit' });
  child.on('exit', (c) => process.exit(c || 0));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill());
});

// The Android app loads the PGVERSE website. Its address is kept in app.json.
const { url } = require('./app.json');

module.exports = {
  appId: 'com.dealpost.pgverse',
  appName: 'PGVERSE',
  webDir: 'www',
  server: {
    url: new URL('/app', url).href,
    cleartext: url.startsWith('http://'),
    errorPath: 'offline.html',
  },
};

// The Android app loads the PGVERSE website. Its address is kept in app.json.
const fs = require('fs');
const path = require('path');
const { url } = require('./app.json');
// Tells the website that this build can receive Firebase push.
const firebase = fs.existsSync(path.join(__dirname, 'android/app/google-services.json'));

module.exports = {
  appId: 'com.dealpost.pgverse',
  appName: 'PGVERSE',
  webDir: 'www',
  // Android 15 draws apps under the status and navigation bars unless told otherwise.
  android: { adjustMarginsForEdgeToEdge: 'auto' },
  ...(firebase && { appendUserAgent: 'PGVERSE-FCM' }),
  // Show a push as a normal notification even while the app is open.
  plugins: { PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] } },
  server: {
    url: new URL('/app', url).href,
    cleartext: url.startsWith('http://'),
    errorPath: 'offline.html',
  },
};

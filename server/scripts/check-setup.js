// npm run check : says whether email and Android push are ready, and sends one test email to yourself.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { mailer } = require('../src/notify');
const fcm = require('../src/fcm');

async function main() {
  const m = mailer();
  if (!m) console.log('Email:  not set up. Put your Gmail address after GMAIL_USER= in server/.env');
  else {
    try {
      await m.transport.verify();
      const to = process.env.GMAIL_USER;
      if (to) await m.transport.sendMail({ from: m.from, to, subject: 'PGVERSE test email', text: 'Email from PGVERSE is working.' });
      console.log('Email:  OK' + (to ? ', a test email was sent to ' + to : ''));
    } catch (e) {
      console.log('Email:  FAILED, ' + (e.code === 'EAUTH' ? 'Google refused the login. Check that GMAIL_USER is the account the app password was made in' : e.message));
    }
  }
  if (!process.env.FCM_SERVICE_ACCOUNT) console.log('Push:   FCM_SERVICE_ACCOUNT is not set');
  else if (!fcm.enabled()) console.log('Push:   key file not found. Save the Firebase private key as secrets/fcm.json');
  else {
    try { await fcm.accessToken(); console.log('Push:   OK, Firebase accepted the key'); }
    catch (e) { console.log('Push:   FAILED, ' + e.message); }
  }
  process.exit();
}
main();

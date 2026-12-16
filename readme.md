# PGVERSE

Multi-owner PG & hostel management SaaS. React + Vite + Tailwind + Motion on the front, Express + Prisma + MySQL 8 on the back. No payment gateway: tenants pay by UPI, upload proof, and the owner or accountant approves it.

## Run it

Needs Node 20+ and MySQL 8 installed locally. The dev database is a separate MySQL instance on port 3307, stored in `%LOCALAPPDATA%\pgverse-dev-mysql`. Your system MySQL is not touched. If `mysqld` is not in the default 8.4 folder, set `MYSQLD_PATH`.

Every day:

```sh
npm run dev          # database + API (4000) + web (5173)
```

Open http://localhost:5173

First time on a new machine:

```sh
npm install
copy server\.env.example server\.env   # then set JWT_SECRET and FILE_KEY
npm run db           # terminal 1, leave running
npm run setup        # terminal 2: tables + demo data
```

Tests (database must be running): `npm test`

## Demo logins

Password for all: `demo1234` (development seed only). The login page has one-click buttons for them.

| Role | Email | Sees |
| --- | --- | --- |
| PG Owner | owner@pgverse.test | Everything for their PGs, staff logins, plan & support |
| Manager | manager@pgverse.test | Beds, tenants, messages, complaints, requests, enquiries, operations, WiFi |
| Warden | warden@pgverse.test | Beds, tenant logins, messages, complaints, requests, notices, WiFi |
| Accountant | accountant@pgverse.test | Rent, payment approvals, refunds, reports, expenses, payroll |
| Receptionist | reception@pgverse.test | Check-ins, enquiries, visitors, ID proofs |
| Guard | guard@pgverse.test | Visitor log |
| Kitchen | kitchen@pgverse.test | Menu, meal counts, inventory |
| Housekeeping | housekeeping@pgverse.test | Assigned complaints, laundry, inventory |
| Maintenance | maintenance@pgverse.test | Assigned complaints, maintenance jobs, utilities |
| Tenant | tenant@pgverse.test | Rent, receipts, WiFi, messages, complaints, food, documents |
| Deal Post | dealpost@pgverse.test | Clients, leads, subscription billing, revenue share |
| Super Admin | admin@pgverse.test | Owner approval, support tickets, audit log |

A guardian login is created by a tenant from **My documents**. The public listing is at `/pgs`.

## Layout

```
client/   React app
server/   Express API under /api/v1, Prisma schema, migrations, tests
scripts/  dev database launcher, backup
deploy/   Nginx config, env template for Docker
```

Migrations `0002_money_guards` and `0004_booking_guard` contain hand-written SQL (unique keys for one open tenant per bed, one live UTR, one active hold per bed). Keep them when you change the schema.

## What is in it

- Properties, floors, rooms and beds (add, edit, change rent), live bed map, check-in, bed transfer, check-out with final settlement
- Monthly, weekly and daily stays (daily and weekly are billed in advance, with no late fee)
- Rent invoices (automatic, first month pro-rated), late fees, electricity split, other charges, credit notes
- UPI QR + screenshot + UTR, cash and bank payments, approval, receipts, deposits, refunds
- WiFi password shown to a tenant who has paid rent and has no rent bill past its due date
- Messages between a tenant and their owner / manager / warden
- Complaints with photos, tenant requests, notice board, notifications
- Food menu and meal skips, laundry, inventory, maintenance, utilities, visitors, attendance, payroll, expenses
- Monthly reports with Excel export
- Public PG search, enquiries, online booking requests (accepting one holds the bed for 24 hours)
- Room-change requests: approving one moves the tenant to the chosen bed
- Push notifications to phones and desktops (rent due, payment approved, messages, complaints, booking requests), plus a Remind button in the dues list
- Installable from the website at `/download` on Android, iPhone, Windows and Mac; phone layout with a bottom tab bar
- Draft privacy policy and terms at `/privacy` and `/terms`
- ID proof upload with consent, agreement PDF, optional guardian access
- 14 roles, per-property staff access, two-step login with recovery codes, password reset (by email, or by the owner for staff and tenants and by the platform admin for owners), encrypted uploads, audit log
- Owner subscriptions (read-only when lapsed), Deal Post billing and monthly statement, support tickets

## Deploy

On a Linux server with Docker and Nginx:

```sh
cp deploy/env.example .env      # fill in every value
docker compose up -d --build
docker compose exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='a-long-password' app npm run create-admin
docker compose exec -e ADMIN_EMAIL=dealpost@example.com -e ADMIN_PASSWORD='a-long-password' -e ADMIN_ROLE=dealpost_admin app npm run create-admin
```

Then put `deploy/nginx.conf` in front of it and enable HTTPS. In production, owners and platform admins are asked to set up two-step login on first sign-in.

The Docker files have not been run yet; test them on the server before launch.

## Desktop and Android apps

Both are shells around the website, so a change to the website reaches them without a new build. Build them again only when the address changes. The files go to `downloads/`, and `/download` shows a button for whichever exists.

```sh
cd desktop && npm install && npm run build -- https://pg.yourdomain.com   # downloads/PGVERSE-Setup.exe
cd mobile  && npm install && npm run build -- https://pg.yourdomain.com   # downloads/PGVERSE.apk (needs JDK 21 and Android SDK 35)
```

- Without an address they point at http://localhost:5173, for trying on this computer (for the phone over USB: `adb reverse tcp:5173 tcp:5173`)
- Windows (Electron): stays in the system tray and shows notifications from there. The installer is not code-signed, so Windows shows a SmartScreen warning
- Android (Capacitor): files and receipts open in the Android share sheet
- The APK is signed with the key in `~/.pgverse-signing/` (created once by `node mobile/make-key.js`). **Keep a copy of that folder somewhere safe**: an update signed with a different key will not install over the app. Without the folder, the build is a debug APK

### Android notifications with the app closed

Until this is set up, the Android app shows notifications only while it is running.

1. Create a free project at https://console.firebase.google.com and add an Android app with package name `com.dealpost.pgverse`
2. Download `google-services.json` into `mobile/android/app/` and build the APK again
3. In Project settings > Service accounts, generate a private key, save it as `secrets/fcm.json` (never commit it), and set `FCM_SERVICE_ACCOUNT` to its path (`server/.env`), or to `/app/secrets/fcm.json` for Docker
4. Restart the server

## Email

For Gmail, set `GMAIL_USER` (the address) and `GMAIL_APP_PASSWORD` in `server/.env`. Any other provider works through `SMTP_URL`. Addresses ending in `.test`, such as the demo accounts, are never mailed.

`npm run check` tells you whether email and Android push are set up correctly, and sends a test email to `GMAIL_USER`.

## Language

The language button (top of the app, and on the login page) switches between English and Tamil. Translations are in `client/src/i18n.js`. The login page, all menus and the whole tenant app are translated; the inside of staff screens is in English.

## Backups

A backup is taken automatically once a day and the last 14 are kept: by the app itself in development (`backups/auto-*`, while it is running), and by the `backup` service in Docker (`deploy/backup.sh`). These are on the same machine as the data, so copy them somewhere else too.

## Monitoring

When a request fails with a server error, a scheduled job fails, or the daily backup fails, super admins get an app notification (and an email if SMTP is set), at most once every 15 minutes. A server that is completely down cannot report itself: point an uptime monitor such as UptimeRobot at `https://<your domain>/api/health`.

## Manual backup

`npm run backup` saves the database and the uploaded files on disk to `backups/<time>/`. Files stored in S3 are not included; use bucket versioning for those. Restore with `mysql <database> < database.sql` and copy `uploads` back to `server/uploads`.

`FILE_KEY` in `server/.env` decrypts uploaded screenshots and ID proofs. It is not in the backup. Keep a copy elsewhere: without it those files cannot be opened.

## Before launch

- Emails are queued and only sent once `SMTP_URL` is set
- Installing the app and push notifications need the site on HTTPS (localhost is the only exception). The push keys are created automatically and kept in the database. On iPhone, notifications work only after the app is added to the home screen (iOS 16.4+)
- S3 storage (`S3_*` in the env file) has not been tried against a real bucket
- Fill in the company details in the privacy policy and terms, and have a lawyer read them and the tenant agreement

## Not included

- SMS and WhatsApp messages
- Play Store / App Store apps
- Scheduled jobs run inside the API process, with a lock in the database so two instances do not run the same job; there is no separate queue

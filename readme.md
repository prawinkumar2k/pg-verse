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

- Properties, floors, rooms, live bed map, check-in, bed transfer, check-out with final settlement
- Rent invoices (automatic, first month pro-rated), late fees, electricity split, other charges, credit notes
- UPI QR + screenshot + UTR, cash and bank payments, approval, receipts, deposits, refunds
- WiFi password shown to a tenant only after their latest rent bill is paid
- Messages between a tenant and their owner / manager / warden
- Complaints with photos, tenant requests, notice board, notifications
- Food menu and meal skips, laundry, inventory, maintenance, utilities, visitors, attendance, payroll, expenses
- Monthly reports with Excel export
- Public PG search, enquiries, 24-hour online bed holds
- ID proof upload with consent, agreement PDF, optional guardian access
- 14 roles, per-property staff access, two-step login, password reset, encrypted uploads, audit log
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

## Backups

`npm run backup` saves the database and uploaded files to `backups/<time>/`. Restore with `mysql <database> < database.sql` and copy `uploads` back to `server/uploads`.

`FILE_KEY` in `server/.env` decrypts uploaded screenshots and ID proofs. It is not in the backup. Keep a copy elsewhere: without it those files cannot be opened.

## Not included

- SMS / WhatsApp messages (needs a provider such as MSG91)
- Emails are queued but only sent once `SMTP_URL` is set
- Uploads are stored on the server disk, not S3
- Rent cycles are monthly only (no daily or weekly stays)
- Scheduled jobs run inside the API process; run a single instance, or move them to a queue before scaling out

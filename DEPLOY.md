# PGVERSE: go-live checklist

Do these in order. Anything marked **you** needs your own account, money or decision.

## 1. Get a server and a domain (you)

- A small Linux VPS is enough to start: 2 vCPU, 4 GB RAM, 40 GB disk, Ubuntu 24.04 (Hetzner, DigitalOcean, AWS Lightsail, etc.).
- Buy a domain, e.g. `pg.yourdomain.com`, and add an **A record** pointing to the server's IP.
- Open ports 22, 80, 443 only. Do not open 3306 or 4000.

## 2. Install Docker and Nginx on the server

```bash
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out and in once
```

## 3. Get the code

```bash
git clone https://github.com/prawinkumar2k/pgverse.git
cd pgverse
```

The repo is private, so use a GitHub personal access token or deploy key when asked to sign in.

## 4. Fill in the settings

```bash
cp deploy/env.example .env
nano .env
```

| Name | What to put |
|------|-------------|
| `DB_PASSWORD` | long random password |
| `JWT_SECRET` | long random string |
| `FILE_KEY` | 64 hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `APP_URL` | `https://pg.yourdomain.com` (used in reset-password links) |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | the sending Gmail and its app password |
| `FCM_SERVICE_ACCOUNT` | `/app/secrets/fcm.json` |

**Back up `FILE_KEY` somewhere safe.** If it is lost, uploaded ID proofs and payment screenshots can never be opened again.

Copy `secrets/fcm.json` to the server's `secrets/` folder with `scp`. Do not commit it.

## 5. Put the installers in place

The website's download page serves files from `downloads/`. Build them against your real domain (on your Windows PC), then copy to the server's `downloads/` folder:

```bash
cd desktop && npm install && npm run build -- https://pg.yourdomain.com
cd ../mobile && npm install && npm run build -- https://pg.yourdomain.com
```

Do this after step 7 if you want, since the website works without them.

## 6. Start it

```bash
docker compose up -d --build
docker compose logs -f app        # wait for "PGVERSE API on ...", then Ctrl+C
```

Create the two platform logins (use long passwords, not the demo ones):

```bash
docker compose exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='long-password' app npm run create-admin
docker compose exec -e ADMIN_EMAIL=dealpost@example.com -e ADMIN_PASSWORD='long-password' -e ADMIN_ROLE=dealpost_admin app npm run create-admin
```

Do not run the demo seed on the live server.

## 7. HTTPS

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/pgverse
sudo nano /etc/nginx/sites-available/pgverse     # set server_name to your domain
sudo ln -s /etc/nginx/sites-available/pgverse /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d pg.yourdomain.com
```

Open `https://pg.yourdomain.com/api/health`. It should answer OK.

## 8. After it is live

- [ ] Sign in as super admin, set up two-step login when asked.
- [ ] Add your first PG from the PGs tab.
- [ ] Send a test password-reset email to confirm Gmail works from the server.
- [ ] Install the APK on a real phone and confirm a push notification arrives.
- [ ] Add `https://pg.yourdomain.com/api/health` to an uptime monitor (UptimeRobot).
- [ ] Copy `backups/` off the server regularly. Daily backups stay on the same machine otherwise.
- [ ] Restore test: restore one backup into a spare database once, so you know it works.

## 9. Before you take real customers (you)

- Fill the placeholders in `client/src/pages/Legal.jsx`: grievance officer name, email, address, refund and cancellation policy, subscription price, jurisdiction, data retention. Needs a lawyer or at least your real facts.
- Back up the Android signing key folder `C:\Users\prawi\.pgverse-signing` somewhere other than this PC.
- Move `server/.env` and `secrets/` out of OneDrive, or accept that they sync to the cloud.

## Updating later

```bash
git pull && docker compose up -d --build
```

The website, Windows app and Android app all load the site from the server, so UI changes need no new installer.

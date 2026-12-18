# Stereo — Anonymous 1-to-1 Random Text Chat

Stereo is a full-stack, mobile-first random text chat web application built with React, TypeScript, Tailwind CSS, Express, and Socket.IO.

## Folder Structure

```text
├── public/                 # PWA icons (192x192, 512x512, maskable, apple-touch-icon, SVG)
├── server/
│   ├── geo.ts              # CF-IPCountry + free IP geolocation with caching
│   ├── matching.ts         # In-memory queue (12s interest relaxation) + rate limiters
│   ├── moderation.ts       # Server-side link, phone/email & EN/BN/Banglish word filters
│   ├── storage.ts          # Atomic JSON persistence for bans, reports, word list, admin hash
│   └── types.ts            # Shared server TypeScript types
├── src/
│   ├── components/
│   │   ├── AdminPanel.tsx  # /admin dashboard (stats, reports, bans, word list)
│   │   ├── BrandMark.tsx   # Stereo logo + country-flag-icons SVG renderer
│   │   ├── ChatScreen.tsx  # 100dvh mobile chat UI, swipe-to-reply, typing, seen receipts
│   │   ├── EntryScreen.tsx # Gender, chat preference, interests (max 5), 18+ checkbox
│   │   ├── OfflineIndicator.tsx
│   │   ├── PWAInstallButton.tsx
│   │   ├── RulesView.tsx   # /rules community guidelines and 18+ notice
│   │   └── WaitingScreen.tsx
│   ├── hooks/
│   │   └── usePWAInstall.ts
│   ├── lib/
│   │   └── identity.ts     # Persistent deviceId (bans), tabId (matching), theme helpers
│   ├── App.tsx             # Socket.IO client state & routing
│   ├── index.css           # Tailwind v4 + compositor-only animations
│   └── types.ts            # Shared client TypeScript types
├── server.ts               # Express + Socket.IO + Vite dev/prod server
├── vite.config.ts          # Vite + VitePWA manifest & service worker config
├── .env.example            # Environment variable template
└── package.json
```

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your `ADMIN_PASSWORD`:
   ```bash
   cp .env.example .env
   ```
3. Start the full-stack development server (port 3000):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in two browser tabs to test real-time 1-to-1 matching and chat. Open `http://localhost:3000/admin` for the moderation dashboard.

---

## Deploy the Frontend on Vercel

The Vercel frontend needs a separate persistent Node.js server for matchmaking and Socket.IO. Deploy this repository's server on a host that supports long-lived WebSocket connections, then set `VITE_SERVER_URL` in the Vercel project's environment variables to that server's origin. On the backend, set `CORS_ORIGIN` to the Vercel site origin. Redeploy the Vercel frontend after setting the variable.

Vercel's static Vite deployment alone does not run `server.ts`, so the chat queue and Socket.IO endpoint must be provided by the separate server.

---

## Deploy on a VPS (Node.js + PM2 + Nginx + Cloudflare)

### 1. Prepare Server & Build
Install Node.js 22+ on Ubuntu/Debian, clone the repo, and build the frontend:
```bash
npm ci
cp .env.example .env
# Edit .env: set NODE_ENV=production, PORT=3000, ADMIN_PASSWORD=<strong-secret>, SESSION_SECRET=<random-hex>
npm run build
```

### 2. Run with PM2
Create `ecosystem.config.cjs` (or run directly):
```javascript
module.exports = {
  apps: [
    {
      name: 'stereo-chat',
      script: 'server.ts',
      interpreter: 'node',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
      instances: 1, // Keep 1 instance while queue is in-memory; scale with Redis adapter later
      autorestart: true,
      max_memory_restart: '512M',
    },
  ],
};
```
Start and persist across reboots:
```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

### 3. Configure Nginx (WebSockets + Proxy Headers)
Create `/etc/nginx/sites-available/stereo`:
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        # Required for Socket.IO WebSocket upgrades
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Preserve real client IP and Cloudflare country header
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header CF-Connecting-IP $http_cf_connecting_ip;
        proxy_set_header CF-IPCountry $http_cf_ipcountry;

        proxy_read_timeout 86400;
    }
}
```
Enable and reload Nginx:
```bash
sudo ln -s /etc/nginx/sites-available/stereo /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### 4. Configure Cloudflare
- Enable **Proxied (orange cloud)** DNS A record pointing to your VPS IP.
- Under **SSL/TLS**, set mode to **Full (strict)** (with Certbot or Cloudflare Origin CA certificate on Nginx).
- Under **Network**, ensure **WebSockets** is enabled (enabled by default on Cloudflare) and **IP Geolocation** is enabled so `CF-IPCountry` is sent on every request.

# Hidden WUBian

An original, anonymous, text-only 1-to-1 campus chat web application built for university students (18+). Runs 100% on free tiers (**Vercel** frontend + **Render Free** Express/Socket.IO backend + **MongoDB Atlas M0**).

## Architecture Overview

- **Frontend (Vercel — `https://hiddenwubian.vercel.app`):** React + Vite + Tailwind CSS (`client/`), glass UI (iPhone Control Center aesthetic), prerendered static SEO HTML for `/`, `/about`, `/rules`, and `/privacy`.
- **Backend (Render Free Web Service):** Node.js + Express + Socket.IO (`server/`).
- **Database (MongoDB Atlas M0 Free Cluster):** Mongoose with a single shared connection pool (`maxPoolSize: 10`, `minPoolSize: 1`).
- **First-Party Cookies & Direct WebSockets:**
  - `/api/*` requests are proxied through `client/vercel.json` rewrites to Render so `hw_anon_id` and `hw_admin_session` stay **first-party `HttpOnly` cookies** on `hiddenwubian.vercel.app`.
  - Socket.IO connects directly to Render using a short-lived (60s) HMAC-SHA256 token fetched from `/api/gate/socket-token`.
  - CORS on Express and Socket.IO is locked to `CLIENT_ORIGIN` (`https://hiddenwubian.vercel.app`).
- **Free-Tier Optimizations:**
  - Live queues, active chats, replies, reactions, and recent 20-message buffers live in server memory only.
  - Compact daily/weekly/monthly aggregate stats (`DailyStats`, `PeriodStats`) instead of raw event logs.
  - Automatic 30-day MongoDB TTL expiration on `ReportEvidence`.
  - Graceful **"Waking up server"** UI and automatic reconnect during Render cold starts.

## Key Features

- **Campus Gate (No Accounts/Email/OTP):** Dynamic campus question (bcrypt hashed answer only), 18+ confirmation, rate-limited attempts, signed `HttpOnly` anonymous cookie.
- **1-to-1 Text Chat:** Random matching + up to 3 optional interests (15-second fallback to random), swipe-to-reply with clickable quote jump, long-press/hover Messenger reactions (`❤️ 😂 😮 😢 😡 👍`), typing indicator, Next/End, 30-second reconnect grace period, spam/length limits.
- **Safety & Moderation:** Server-side Bangla, English & Banglish profanity/evasion filter with escalating temporary restrictions, one-tap Block (ends chat, deletes friendship, never rematches), Report (saves last 20 in-memory messages for 30 days).
- **Earned Friends:** Add Friend unlocks only after both users send 10+ real text messages in the same chat; private `friend:<friendshipId>` rooms with live online presence, invite accept/decline/timeout, and zero stored chat history.
- **Hidden Admin Panel (`/archive` & `/archive/dashboard`):** Unlinked anywhere on the public site; single admin (`ADMIN_EMAIL` + bcrypt `ADMIN_PASSWORD_HASH`), `HttpOnly SameSite=Strict` cookie, 5-failure lockout, CSRF token protection, real-time metrics, Daily/Weekly/Monthly traffic analytics charts, report evidence viewer, user ban/unban, campus gate editor, maintenance mode, homepage announcement, moderation word list editor, and audit log.
- **SEO:** Prerendered static HTML (`/`, `/about`, `/rules`, `/privacy`), unique `<title>` / meta descriptions / canonical URLs, WebSite JSON-LD, original OG/Twitter share card (`og-image.png`), favicon, web manifest, `sitemap.xml`, `robots.txt` (without mentioning `/archive`), and `noindex, nofollow` + `X-Robots-Tag` on `/chat`, `/friends`, `/gate`, and `/archive*`.

## Local Development Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set:
   - `MONGODB_URI` (MongoDB Atlas M0 connection string)
   - `COOKIE_SECRET` (32+ random characters)
   - `ADMIN_EMAIL` (your admin email)
   - `ADMIN_PASSWORD_HASH` (generate locally with `npm run hash-password`)
3. Build frontend (including static HTML prerendering) and run all automated tests:
   ```bash
   npm run build
   npm test
   ```
4. Run locally:
   - Production-like single server: `npm start` → open `http://localhost:3000`
   - Dev servers with hot reload: `npm run dev` → open `http://localhost:5173`

## Deployment (100% Free Tier)

### 1. Push Code to GitHub
Create a private or public GitHub repository and push this project (`.env` is already in `.gitignore` and must never be committed).

### 2. Deploy Backend on Render (Free Web Service)
1. Go to https://render.com → **New +** → **Web Service** (or **Blueprint** using `render.yaml`) and connect your GitHub repo.
2. Settings:
   - **Plan:** Free
   - **Region:** Singapore (closest to Bangladesh)
   - **Build Command:** `npm install --workspace=server`
   - **Start Command:** `npm --workspace=server run start`
   - **Health Check Path:** `/api/health`
3. Add Environment Variables on Render:
   - `NODE_ENV` = `production`
   - `CLIENT_ORIGIN` = `https://hiddenwubian.vercel.app`
   - `MONGODB_URI` = your Atlas M0 URI
   - `COOKIE_SECRET` = a new 64-char random hex string
   - `DEFAULT_CAMPUS_QUESTION` = your campus question
   - `DEFAULT_CAMPUS_ANSWER` = your campus answer
   - `ADMIN_EMAIL` = your admin email
   - `ADMIN_PASSWORD_HASH` = bcrypt hash from `npm run hash-password`
4. Copy the live Render URL (e.g., `https://hidden-wubian-api.onrender.com`) and verify `https://<your-render-url>/api/health` returns `"ok": true`.

### 3. Deploy Frontend on Vercel (`hiddenwubian`)
1. If your Render URL differs from `https://hidden-wubian-api.onrender.com`, update the `/api/:path*` destination in `client/vercel.json` and push to GitHub.
2. Go to https://vercel.com → **Add New Project** → import your GitHub repo.
3. Settings:
   - **Project Name:** `hiddenwubian` (gives `https://hiddenwubian.vercel.app`)
   - **Root Directory:** `client`
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Add Vercel Environment Variable:
   - `VITE_SOCKET_URL` = `https://<your-render-url>.onrender.com`
5. Click **Deploy**!

### 4. Google Search Console
1. Visit https://search.google.com/search-console → **Add property** → **URL prefix** → `https://hiddenwubian.vercel.app`.
2. Verify using the **HTML tag** method (add the verification `<meta>` tag to `client/index.html`, push, and redeploy).
3. Submit sitemap URL: `https://hiddenwubian.vercel.app/sitemap.xml`.
4. Use **URL Inspection** on `/`, `/about`, `/rules`, and `/privacy` to request indexing.

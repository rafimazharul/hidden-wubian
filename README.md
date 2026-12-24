# Hidden WUBian

An anonymous 1-to-1 campus chat web app built for students of World University of Bangladesh (WUB). No accounts, no email, no phone numbers, and no stored chat logs.

Live site: https://hiddenwubian.vercel.app

## Features

- **Campus Gate:** 2 quick campus questions (bcrypt-hashed answers) with rate limiting and Cloudflare Turnstile bot protection.
- **Anonymous 1-to-1 Chat:** Match randomly or pick up to 5 departments/interests (falls back to random after 15s).
- **Modern Chat UX:** Swipe-to-reply with quote jump, message editing, emoji reactions, seen receipts, typing wave indicator, and a 30s reconnect grace period.
- **Optional Push-to-Talk Voice:** Peer-to-peer WebRTC walkie-talkie audio with fresh consent per chat, 1 speaker at a time (60s turn limit), and zero audio recording.
- **Earned Friends:** Unlocks after both users send 5 messages each in the same chat. Includes one-time private nicknames, live online status, private friend rooms, and opt-in on-device chat history (IndexedDB).
- **Moderation & Safety:** Bangla, English, and Banglish profanity filter with temporary cooldowns, one-tap Block, Report (saves last 20 text messages for 30 days), and max 3 unaccepted voice/friend requests.
- **Admin Dashboard:** Single-admin login with bcrypt, CSRF protection, lockout after 5 failed attempts, total/daily/weekly/monthly chat & visitor stats, report evidence viewer, user feedback inbox, ban/unban/unrestrict controls, and live moderation word list editing.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS (deployed on Vercel) |
| Backend | Node.js, Express, Socket.IO (deployed on Render) |
| Database | MongoDB Atlas (M0 free tier) with Mongoose |
| Voice | WebRTC P2P + free STUN + Metered TURN relay |
| Bot Protection | Cloudflare Turnstile |

## Project Structure

```text
hidden_wubian/
├── client/          # React + Vite frontend, prerender script, Vercel config
├── server/          # Express API, Socket.IO server, Mongoose models, tests
├── render.yaml      # Render web service blueprint
├── .env.example     # Environment variable template
└── package.json     # npm workspaces root
```

## Run Locally

1. Clone the repo and install dependencies:
   ```bash
   git clone https://github.com/rafimazharul/hidden-wubian.git
   cd hidden-wubian
   npm install
   ```

2. Create a `.env` file from `.env.example` and fill in your values:
   ```bash
   cp .env.example .env
   ```
   Generate an admin password hash locally:
   ```bash
   npm run hash-password
   ```

3. Start the dev servers (API on `:3000`, frontend on `:5173`):
   ```bash
   npm run dev
   ```

4. Build for production and run tests:
   ```bash
   npm run build
   npm test
   ```

## Environment Variables

### Backend (`.env` / Render)

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB Atlas connection string |
| `COOKIE_SECRET` | Yes | Random 32+ char secret for signing cookies & socket tokens |
| `CLIENT_ORIGIN` | Yes | Allowed frontend origin (e.g. `https://hiddenwubian.vercel.app`) |
| `ADMIN_EMAIL` | Yes | Admin login email |
| `ADMIN_PASSWORD_HASH` | Yes | Bcrypt hash generated via `npm run hash-password` |
| `METERED_DOMAIN` | Optional | Metered.ca domain for cross-network voice TURN |
| `METERED_API_KEY` | Optional | Metered.ca API key for ephemeral TURN credentials |
| `TURNSTILE_SECRET_KEY` | Optional | Cloudflare Turnstile secret key |

### Frontend (Vercel)

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_SOCKET_URL` | Yes | Live backend URL (e.g. `https://hidden-wubian-api.onrender.com`) |
| `VITE_TURNSTILE_SITE_KEY` | Optional | Public Cloudflare Turnstile site key |

## Deployment

- **Backend (Render):** Connect the repo using `render.yaml` (`npm install --workspace=server` / `npm --workspace=server run start`), set the backend env vars, and verify `/api/health`.
- **Frontend (Vercel):** Set Root Directory to `client`, build command to `npm run build`, output directory to `dist`, and add the frontend env vars. API calls under `/api/*` are proxied via `client/vercel.json` so cookies remain first-party.

## Author

Built by [@rafimazharul](https://github.com/rafimazharul)

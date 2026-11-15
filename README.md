# CAC Possibility Assembly Nation Website

Welcome to the digital home of CAC Possibility Assembly Nation!

This is a fully responsive church website with its own content management system. I built it from the ground up so the church staff can run their whole online presence (sermons, events, birthdays, photos and audio messages) without touching any code, while visitors get a fast, welcoming experience on any device.

- **Website:** https://cacpossibilityassembly.vercel.app
- **API:** https://church-website-api.vercel.app/api

---

## Contents

1. [What it does](#what-it-does)
2. [The big picture](#the-big-picture)
3. [Repository layout](#repository-layout)
4. [The frontend](#the-frontend)
5. [The backend](#the-backend)
6. [How the two tie together](#how-the-two-tie-together)
7. [External services and libraries](#external-services-and-libraries)
8. [Configuration](#configuration)
9. [Running it locally](#running-it-locally)
10. [Deploying](#deploying)
11. [Automation, testing and backups](#automation-testing-and-backups)
12. [Design notes](#design-notes)

---

## What it does

**For visitors**

| Page | What's there |
|---|---|
| **Home** (`/`) | A hero slideshow of upcoming events, service times, a mini calendar, the latest sermons, and a birthday celebration (with confetti) on a member's birthday. |
| **About** (`/about`) | The church's story and details. |
| **Events** (`/events`) | Upcoming events with dates, times and flyers. Events can run over several days, and they drop off automatically once they have passed. |
| **Watch Live** (`/stream`) | The church's YouTube live stream, embedded. |
| **Sermons** (`/sermons`, `/sermons/:id`) | Written sermons with the speaker's name and photo. Below them, **audio messages** from the church's Telegram channel play straight on the page, however long the recording. |
| **Gallery** (`/gallery`) | Photos pulled automatically from the church's Telegram media channel, grouped by month and day, with a full-screen viewer. |
| **Connect** (`/connect`) | A contact form that goes straight to the church's inbox, plus contact details and social links. |
| **Give** (overlay) | The church's bank details, with copy buttons. |

**For admins** (`/admin`, behind a password)

- **Sermons Manager:** publish written sermons (title, speaker, photo, date, text with simple formatting), with a live preview.
- **Sermon transcription:** pick any Telegram audio message and have it turned into draft text **for free** on GitHub's servers. The admin reviews the draft, adds the speaker's name and photo, and publishes it as a text sermon.
- **Event Manager:** add one-day or multi-day events with optional flyers.
- **Birthday Manager:** add members' birthdays with a photo and wishes. They appear on the home page on the day and are deleted (with the photo) afterwards.
- **Change password.**

---

## The big picture

The project is a **monorepo with two independently deployed apps** plus one background job:

```mermaid
flowchart LR
    V([Visitor / Admin<br/>browser])

    subgraph Vercel
        FE["<b>Frontend</b><br/>React SPA<br/>church-website-web"]
        API["<b>Backend</b><br/>Express API<br/>(one serverless function)<br/>church-website-api"]
        BLOB[(Vercel Blob<br/>uploaded images)]
    end

    DB[(Turso<br/>libSQL database)]
    TGP["Telegram public preview<br/>t.me/s/…"]
    TGM["Telegram MTProto<br/>(as a bot)"]
    GH["GitHub Actions<br/>Whisper transcription"]
    GM["Gmail SMTP"]
    YT["YouTube embed"]

    V -- "loads pages" --> FE
    V -- "JSON + audio over HTTPS" --> API
    V -- "direct image uploads" --> BLOB
    V -. "live stream iframe" .-> YT
    API --> DB
    API --> BLOB
    API -- "gallery photos,<br/>audio list" --> TGP
    API -- "audio files<br/>(byte ranges)" --> TGM
    API -- "contact form,<br/>daily alerts" --> GM
    API -- "starts job" --> GH
    GH -- "downloads audio,<br/>reports text" --> API
```

- The **frontend** is a static single-page app. It holds no secrets and talks to the backend only through its public HTTPS API.
- The **backend** owns all data and all credentials: the database, file storage, Telegram, email and GitHub.
- The **transcription job** runs on GitHub Actions because it needs far more computing time than a Vercel function allows. It talks to the backend over the same public API, authenticated by a shared secret.

---

## Repository layout

```
Church-Website/
├── frontend/                 React + Vite single-page app (Vercel project: church-website-web)
│   ├── src/
│   │   ├── pages/            One component per route (Landing, Sermons, Gallery, Dashboard, …)
│   │   ├── components/       Shared UI (Hero, SermonCard, AudioMessages, ImageLightbox, …)
│   │   │   └── admin/        Dashboard panels (SermonManager, TranscribePanel, EventManager, …)
│   │   ├── lib/              API client, auth, uploads, date/event/sermon helpers
│   │   ├── config/site.js    The church's details: address, service times, socials, giving
│   │   └── index.css         Tailwind v4 theme (colours, golden-ratio type scale, animations)
│   ├── e2e/                  Playwright end-to-end and accessibility tests
│   └── vercel.json           SPA rewrite, caching and security headers (CSP)
├── backend/                  Express API (Vercel project: church-website-api)
│   ├── api/index.js          Vercel entry point: exports the Express app
│   ├── server/
│   │   ├── app.js            All routes and middleware
│   │   ├── auth.js           Admin accounts, password hashing, signed session tokens
│   │   ├── db.js             libSQL client (Turso in production, a SQLite file locally)
│   │   ├── schema.sql        Tables, created automatically on start
│   │   ├── uploads.js        Image upload rules, local disk or Vercel Blob
│   │   ├── telegram.js       Telegram channels: gallery scraping and audio streaming
│   │   ├── transcriptions.js Transcription jobs and the GitHub Actions hand-off
│   │   └── rateLimit.js      Database-backed per-IP rate limiting
│   ├── scripts/              Migrate, set the admin password, back up, restore
│   └── vercel.json           Routes everything to the one function, plus the daily cron
├── transcriber/              Python script run by GitHub Actions (faster-whisper)
├── .github/workflows/        CI checks, transcription job, backups
└── package.json              Root scripts: run both apps, lint, deploy
```

---

## The frontend

**Stack:** React 19, Vite, React Router 7, Tailwind CSS 4, lucide-react icons, the Nunito variable font.

### How a page loads

1. Vercel serves `index.html` for every path (`vercel.json` rewrites `/(.*)` to it), so React Router handles all routing in the browser.
2. `AppLayout.jsx` defines the routes. Every page except the home page is **lazy-loaded**, so visitors only download the code for the page they open. A loading screen covers the first paint.
3. Pages fetch their data from the API with `lib/api.js`, which prefixes every path with `VITE_API_URL`. That variable is baked in at build time, and the build refuses to run without it in production (a check in `vite.config.js`), because a missing API URL would otherwise ship a broken site.
4. Static church details (address, service times, giving account, social links, YouTube channel) live in `src/config/site.js`, so they can be changed in one place.

### Where each page's content comes from

| Page | Source |
|---|---|
| Home, Events | `GET /api/events`, `GET /api/sermons`, `GET /api/birthdays` |
| Sermons | `GET /api/sermons` (written) and `GET /api/telegram/audio` (audio list). Each `<audio>` player streams from `GET /api/telegram/audio/:id/stream`. |
| Sermon page | `GET /api/sermons/:id`. The text is rendered as React elements, never as HTML, so nothing typed into a sermon can inject markup. |
| Gallery | `GET /api/telegram/gallery`, paged with `?before=` |
| Watch Live | YouTube's `embed/live_stream?channel=…` iframe |
| Connect | `POST /api/contact` |

### The admin dashboard

- **Signing in:** `POST /api/auth/login` returns a signed token, which is stored in `localStorage` and sent as `Authorization: Bearer …` on every admin request. A `401` clears it and sends the admin back to the login page. `RequireAuth.jsx` guards the `/admin` route.
- **Uploading images** (`lib/uploads.js`): the API's `GET /api/config` says which mode to use.
  - **Production (`direct`):** a Vercel function can only accept a 4.5 MB request, so the browser uploads the image **straight to Vercel Blob** with `@vercel/blob/client`, then sends only the resulting URL to the API.
  - **Local (`server`):** the image goes to the API as normal form data and is saved to disk.
- **Transcription panel** (`components/admin/TranscribePanel.jsx`): lists the Telegram recordings, starts a job with `POST /api/transcriptions`, and checks the job list every 30 seconds while one is running. When a draft is ready, **Load into form** copies its title, date and text into the sermon form.

### Security headers

`frontend/vercel.json` sends a Content-Security-Policy that only allows scripts from the site itself, images and audio over HTTPS, and frames from YouTube. Hashed build assets are cached for a year.

---

## The backend

**Stack:** Node.js, Express 5, libSQL (Turso), Vercel Blob, multer, Nodemailer, GramJS (`telegram`).

### One function, every route

`backend/vercel.json` rewrites **every** path to `api/index.js`, which exports the Express app. The same app runs locally with `node server/server.js`, so dev and production behave identically.

On a cold start the app creates any missing tables from `schema.sql`, runs small migrations, and creates the first admin account from `ADMIN_PASSWORD` if none exists. If that fails (say, the database is briefly unreachable), the error is reported by `/api/health` and retried on the next request instead of taking the API down.

### Routes

| Area | Routes | Access |
|---|---|---|
| Health | `GET /api/health` · `GET /api/health/details` | public · admin |
| Config | `GET /api/config` (upload mode and limits, auth mode) | public |
| Auth | `POST /api/auth/login` · `GET /api/auth/session` · `POST /api/auth/password` | public (rate limited) · admin · admin |
| Uploads | `POST /api/uploads/grant` · `POST /api/blob-upload` | admin · grant holders |
| Sermons | `GET /api/sermons` · `GET /api/sermons/:id` · `POST` · `DELETE /:id` | public · public · admin · admin |
| Events | `GET /api/events` · `POST` · `DELETE /:id` | public · admin · admin |
| Birthdays | `GET /api/birthdays` · `POST` · `DELETE /:id` | public · admin · admin |
| Telegram | `GET /api/telegram/gallery` · `GET /api/telegram/audio` · `GET /api/telegram/audio/:id/stream` | public |
| Transcription | `GET /api/transcriptions` · `GET /:id` · `POST` · `DELETE /:id` | admin |
| | `POST /api/transcriptions/:id/report` | GitHub job (shared secret) |
| Contact | `POST /api/contact` | public (rate limited) |
| Maintenance | `GET /api/maintenance/monitor` | Vercel Cron (`CRON_SECRET`) |

The older `/api/gallery` routes (admin photo uploads) are still in place but no longer used: the gallery now comes from Telegram.

### Data

The database is **SQLite-compatible libSQL**: Turso in production, a local `server/database.sqlite` file in development, with no code differences. Tables (see `schema.sql`):

| Table | Holds |
|---|---|
| `sermons` | Title, speaker, speaker photo URL, body text, date |
| `events` | Title, description, start date, optional end date, time, flyer URL |
| `birthdays` | Name, wishes, photo URL, date |
| `transcriptions` | Transcription jobs: recording, status, progress, draft text, GitHub run link |
| `admins` | The admin account: scrypt password hash, salt, password version |
| `rate_limits` | Per-IP request counters for sign-in, password changes and the contact form |
| `telegram_sessions` | The pool of Telegram bot login sessions, each leased by one request at a time |
| `app_meta` | One-off flags |
| `gallery` | Legacy uploaded photos (no longer shown) |

Content that expires cleans up after itself: past birthdays are deleted along with their photos, and past events disappear from the public pages.

### Admin authentication (`auth.js`)

- The password is stored as a **scrypt** hash with a random salt, never in plain text. `ADMIN_PASSWORD` is only used once, to create the account on an empty database. After that the admin changes it from the dashboard.
- Signing in returns a token signed with **HMAC-SHA256** using `AUTH_SECRET`, valid for **12 hours**. It carries the account's password version, so changing the password instantly logs out every old session.
- Sign-in and password changes are limited to **10 attempts per 15 minutes per IP**. The counters live in the database, because each serverless instance has its own memory.
- Uploads to Vercel Blob use a separate short-lived, **single-category upload grant** rather than the session token.

### Images (`uploads.js`)

JPEG, PNG, WebP, GIF and AVIF up to **8 MB**. In production they go to **Vercel Blob**; locally to `backend/public/uploads/`. Deleting a sermon, event or birthday also deletes its image.

### Telegram (`telegram.js`)

Two public channels feed the site:

| Channel | Used for | How |
|---|---|---|
| `PossibilityAssemblyMedia` | Gallery | Telegram's public web preview, `https://t.me/s/<channel>`, includes direct image links. The API reads those pages, parses the photos, and caches each page for 10 minutes. No credentials are needed. |
| `PossibilityAssemblyNation` | Audio messages | The web preview lists audio posts but does not include the files, so the API also connects to Telegram over **MTProto** (the protocol Telegram's own apps use) **as a bot**, using GramJS. |

Why MTProto rather than the usual Bot API: the Bot API can only download files up to **20 MB**, and sermons are often 50–100 MB. MTProto has no such limit.

**How audio streaming works:** the browser's `<audio>` element asks for byte ranges (`Range: bytes=…`). The API answers each with a `206 Partial Content` of **at most 2 MB**, fetched from Telegram in 512 KB pieces, and the browser asks for the next range as it plays. So a 100 MB recording starts playing in a second or two, skipping ahead jumps straight there, and no single request comes anywhere near Vercel's limits.

Telegram cancels a login session the moment it is used from two connections at once, and Vercel runs several copies of the API in parallel. So the bot's sessions live in a small pool (`telegram_sessions`): each request leases one nobody else is using, connects, does its work, disconnects and hands it back. A new session (one bot login) is only created when every existing one is busy, which keeps logins rare enough to avoid Telegram's rate limits. If Telegram ever cancels a session anyway, it is thrown away and the request retried on another.

### Sermon transcription (`transcriptions.js` + `transcriber/`)

Whisper (OpenAI's open-source speech-recognition model) needs far more computing time than a Vercel function allows, so the work is handed to **GitHub Actions**, which is free and effectively unlimited for public repositories.

1. The admin picks a recording and presses **Transcribe**. The API stores a `queued` job and calls GitHub's API to start the **Transcribe sermon audio** workflow (`.github/workflows/transcribe.yml`) with the job and recording ids.
2. On a GitHub runner, `transcriber/transcribe.py` downloads the recording through the API's streaming endpoint and runs **faster-whisper** with the **large-v3-turbo** model on the CPU:
   - language detection **per segment**, because sermons mix English and Yoruba;
   - voice-activity detection, so silence and music are skipped rather than turned into made-up text;
   - text grouped into paragraphs of about a minute.
3. About once a minute the job reports its progress, and at the end the finished text, to `POST /api/transcriptions/:id/report`. Each report carries a shared secret, which the API checks in constant time. Finished jobs can't be overwritten by a late report.
4. The dashboard shows the job as **Ready**. **Load into form** fills in the sermon form; the admin corrects the text, adds the speaker's name and photo, and publishes as normal.

A 66-minute sermon takes about **16 minutes** on GitHub's runners. The transcript is never printed in the job's log, because the repository's logs are public.

### Contact form

`POST /api/contact` validates the fields, silently drops bots that fill in a hidden **honeypot** field, allows **5 messages per hour per IP**, and sends the message through **Gmail SMTP** (Nodemailer, with a Gmail App Password) with the visitor's address as *Reply-To*. Until the email settings exist it answers `503`, and the visitor is told to email the church directly, so no message is ever silently lost.

### Daily health check

Vercel Cron calls `GET /api/maintenance/monitor` at 08:00 UTC every day. It checks that the database is reachable, that Turso and Vercel Blob storage are below 85% of their plan limits, and that the admin account is set up properly, then emails any problems to the church inbox.

---

## How the two tie together

The frontend and backend are separate Vercel projects on **different domains**, so they communicate only over HTTPS:

- The frontend knows the backend through **`VITE_API_URL`**, set when it is built.
- The backend only accepts browser requests from the origins listed in **`ALLOWED_ORIGIN`** (CORS). Admin requests carry a **Bearer token** rather than cookies, so no cross-site cookie setup is needed.
- All secrets stay on the backend. The frontend bundle contains nothing private.

### A visitor opens the Sermons page

```mermaid
sequenceDiagram
    participant B as Browser
    participant F as Frontend (Vercel)
    participant A as API (Vercel)
    participant D as Turso
    participant T as Telegram
    B->>F: GET /sermons
    F-->>B: index.html + JS for the page
    B->>A: GET /api/sermons
    A->>D: SELECT sermons
    A-->>B: written sermons
    B->>A: GET /api/telegram/audio
    A->>T: t.me/s/PossibilityAssemblyNation (cached 10 min)
    A->>T: MTProto: titles, durations, sizes
    A-->>B: audio list
    Note over B: Visitor presses Play
    B->>A: GET …/audio/672/stream (Range: bytes=0-)
    A->>T: upload.getFile, 512 KB at a time
    A-->>B: 206 Partial Content (2 MB)
    B->>A: next range, as playback continues
```

### An admin publishes a sermon with a photo

```mermaid
sequenceDiagram
    participant B as Admin's browser
    participant A as API
    participant S as Vercel Blob
    participant D as Turso
    B->>A: POST /api/auth/login (password)
    A-->>B: signed 12-hour token
    B->>A: POST /api/uploads/grant (Bearer token)
    A-->>B: short-lived grant for "sermons"
    B->>S: upload photo (client token issued via /api/blob-upload)
    S-->>B: public photo URL
    B->>A: POST /api/sermons (title, speaker, text, photo URL)
    A->>D: INSERT sermon
    A-->>B: saved, and live on /sermons
```

### An admin transcribes a recording

```mermaid
sequenceDiagram
    participant B as Admin's browser
    participant A as API
    participant G as GitHub Actions
    participant T as Telegram
    B->>A: POST /api/transcriptions {audioId}
    A->>G: start transcribe.yml (job_id, audio_id)
    A-->>B: job queued (the admin can close the page)
    G->>A: report: running
    G->>A: GET …/audio/:id/stream, range by range
    A->>T: fetch the file
    Note over G: faster-whisper large-v3-turbo
    G->>A: report: running, 40%… (about every minute)
    G->>A: report: done + text
    B->>A: GET /api/transcriptions (every 30 s while open)
    B->>A: GET /api/transcriptions/:id
    A-->>B: draft text, then Load into form
```

---

## External services and libraries

### Services

| Service | What it's used for | Configured with | Cost |
|---|---|---|---|
| **Vercel** | Hosts both apps. Also runs the daily cron. | Two projects: `church-website-web`, `church-website-api` | Hobby (free) |
| **Turso** | Production database (libSQL / SQLite) | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Free plan |
| **Vercel Blob** | Uploaded images: speaker photos, event flyers, birthday photos | `BLOB_READ_WRITE_TOKEN` | Hobby allowance |
| **Telegram** | Gallery photos (public preview) and sermon audio (MTProto bot) | `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN` | Free |
| **GitHub Actions** | Sermon transcription, CI checks, optional backups | `GITHUB_DISPATCH_TOKEN`, `TRANSCRIBE_CALLBACK_SECRET` | Free for public repos |
| **Hugging Face** | Hosts the Whisper model the transcription job downloads (cached between runs) | — | Free |
| **Gmail** | Sends contact-form messages and maintenance alerts | `EMAIL_USER`, `EMAIL_PASS` (App Password), `EMAIL_RECEIVER` | Free |
| **YouTube** | Live stream, embedded on Watch Live | `site.youtube` in `config/site.js` | Free |
| **WhatsApp** | Members' group link on the Connect page | `site.socials` | Free |

### Main libraries

| Library | Where | Purpose |
|---|---|---|
| `react`, `react-dom` 19 | frontend | UI |
| `react-router-dom` 7 | frontend | Routing |
| `tailwindcss` 4 + `@tailwindcss/vite` | frontend | Styling and theme |
| `vite` + `@vitejs/plugin-react` | frontend | Dev server and build |
| `lucide-react` | frontend | Icons |
| `@fontsource-variable/nunito` | frontend | Self-hosted font |
| `@vercel/blob` | both | Direct browser uploads and server-side storage |
| `@playwright/test`, `@axe-core/playwright` | frontend (dev) | End-to-end and accessibility tests |
| `express` 5, `cors` | backend | HTTP API |
| `@libsql/client` | backend | Turso / SQLite database |
| `multer` | backend | Form-data image uploads (local mode) |
| `nodemailer` | backend | Gmail SMTP |
| `telegram` (GramJS), `big-integer` | backend | Telegram MTProto client |
| `dotenv` | backend | Local `.env` loading |
| `faster-whisper`, `av` (PyAV) | transcriber | Whisper speech recognition and audio decoding |

---

## Configuration

Copy the examples and fill them in. Real `.env` files are gitignored, and **`backend/.env.example` explains each setting in detail**, including where to get every key.

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env` locally; Vercel → church-website-api → Environment Variables in production)

| Variable | Needed for | Required in production |
|---|---|---|
| `ALLOWED_ORIGIN` | CORS: the frontend's exact origin(s), comma-separated | Yes |
| `AUTH_SECRET` | Signing admin sessions | Strongly recommended |
| `ADMIN_PASSWORD` | Creating the first admin account (used once) | First deploy only |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Database | Yes |
| `BLOB_READ_WRITE_TOKEN` | Image storage | Yes |
| `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_RECEIVER` | Contact form and alerts | For email |
| `CRON_SECRET` | Authenticating Vercel's daily cron call | For the health check |
| `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN` | Playing sermon audio on the site | For audio playback |
| `GITHUB_DISPATCH_TOKEN`, `TRANSCRIBE_CALLBACK_SECRET` | Sermon transcription | For transcription |

Optional: `TELEGRAM_AUDIO_CHANNEL`, `TELEGRAM_GALLERY_CHANNEL`, `GITHUB_REPOSITORY_SLUG`, `GITHUB_DISPATCH_REF`, `BLOB_STORAGE_LIMIT_BYTES`, `TURSO_STORAGE_LIMIT_BYTES`.

Features degrade gracefully when their settings are missing: without the Telegram keys, audio items link to Telegram instead of playing; without email settings, the contact form tells visitors to email directly; without the GitHub settings, the transcription panel says it isn't set up.

### Frontend (`frontend/.env`; Vercel → church-website-web)

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | The backend's URL including `/api`, e.g. `https://church-website-api.vercel.app/api`. Required for production builds. |
| `VITE_ASSET_URL` | Optional base URL for media, if it's served from somewhere other than the API |

### GitHub repository (Settings → Secrets and variables → Actions)

| Name | Type | Purpose |
|---|---|---|
| `TRANSCRIBE_CALLBACK_SECRET` | Secret | Must match the backend's value of the same name |
| `TRANSCRIBE_API_BASE` | Variable (optional) | Overrides the API URL the transcription job reports to |
| `ENABLE_AUTOMATED_BACKUPS` | Variable | Turns on the daily backup workflow; see the warning below |

---

## Running it locally

Requires Node.js 20 or newer.

```bash
npm run setup     # installs both apps' dependencies
npm run dev       # runs the API on :5000 and the website on :5173 together
```

Locally the API uses a SQLite file (`backend/server/database.sqlite`) and saves uploads to disk, so `ALLOWED_ORIGIN=http://localhost:5173` is all it needs to start. Set `ADMIN_PASSWORD` to choose the first admin password; otherwise a development default is used. Add the Telegram keys to try audio playback.

To try the transcription script on its own (needs Python 3.10+ and `pip install -r transcriber/requirements.txt`):

```bash
python transcriber/transcribe.py --local path/to/recording.mp3
```

---

## Deploying

Both Vercel projects are deployed **from the command line**: they are not connected to GitHub, so pushing to `main` does **not** update the live site. From the repository root, with the Vercel CLI signed in:

```bash
npm run deploy:backend
```

```bash
npm run deploy:frontend
```

Deploy the backend first when a change touches both, so the new pages never call routes that don't exist yet. Each project's **Root Directory** setting (`backend`, `frontend`) tells Vercel which folder to build, and `.vercelignore` keeps local `.env` files and databases out of the upload.

The transcription workflow is different: GitHub always runs the version on `main`, so changes to `transcriber/` or `.github/workflows/transcribe.yml` take effect as soon as they're pushed.

---

## Automation, testing and backups

| Workflow | Runs | Does |
|---|---|---|
| `quality.yml` | On every push and pull request | Builds the frontend and runs the Playwright end-to-end and accessibility tests; syntax-checks the backend |
| `transcribe.yml` | When an admin presses **Transcribe** | Sermon transcription, as described above |
| `backups.yml` | Daily at 07:30 UTC, if enabled | Exports the database and media into a downloadable artifact |

> **Warning about backups:** this repository is **public**, and GitHub lets any signed-in user download a public repository's workflow artifacts. The backup contains the whole database, including the admin password hash. Keep `ENABLE_AUTOMATED_BACKUPS` switched off while the repository is public, and back up from your own computer instead with `npm --prefix backend run db:backup` (it writes to `backend/backups/`, which is gitignored). `npm --prefix backend run db:restore` puts a backup back.

---

## Design notes

- **Golden-ratio typography:** the type scale and spacing step up by the golden ratio, φ ≈ 1.618 (16 px, 26 px, 42 px, 68 px; spacing of 1, 1.618 and 2.618 rem), defined as theme tokens in `index.css`.
- **Mobile first:** every section, from the hero slideshow to the service schedule, stacks for phones and spreads out on larger screens.
- **Lightweight motion:** transitions and animations are plain CSS, and they switch off for visitors whose device asks for reduced motion.
- **Accessible:** keyboard-friendly controls, visible focus rings, alt text and ARIA labels, checked automatically with axe in the test suite.

---

*Built with passion and purpose.*

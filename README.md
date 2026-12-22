# Seiri — Local-First Multi-Platform Playlist Studio

A **100% local-only TypeScript** playlist management studio where your **local canonical library is the source of truth** and both **Spotify** and **YouTube / YouTube Music** sync bidirectionally using **strictly official APIs & SDKs**.

- **Spotify**: Official [`@spotify/web-api-ts-sdk`](https://github.com/spotify/spotify-web-api-ts-sdk) (Authorization Code + PKCE in browser, with 2026 Web API compatibility adapter)
- **YouTube & YouTube Music**: Official [`@googleapis/youtube`](https://www.npmjs.com/package/@googleapis/youtube) (YouTube Data API v3) + [`google-auth-library`](https://www.npmjs.com/package/google-auth-library) (OAuth 2.0 in `apps/api`)
- **Zero unofficial scrapers or cloud databases**: Everything persists locally on disk under `apps/api/.data/` (gitignored).

---

## Features

- **Local Source of Truth (`apps/api/.data/`)**:
  - Edit playlists instantly (create, rename, reorder with drag-and-drop, sort & save local order, deduplicate, clone, transfer tracks between playlists, add Spotify catalog tracks or manual offline tracks, export CSV/JSON).
  - Global canonical track identity index (`tracks.json`) caches `spotifyUri` / `isrc` ↔ `youtubeVideoId` bindings across all playlists so known tracks never consume duplicate quota.
- **Bidirectional Sync (Spotify ↔ Local ↔ YouTube)**:
  - **Import & Cross-Link**: Import playlists from Spotify or YouTube into Local, or link an existing YouTube playlist to an existing Local playlist to cross-match tracks in memory with **0 YouTube search quota**.
  - **3-Way Diff Preview (Local Wins Default)**: Clearly distinguishes local edits, remote edits, and conflicts before modifying any playlist.
  - **Official YouTube Quota Guard & Resumable Checkpoints**: Tracks both YouTube Data API v3 buckets (`100` official `search.list` calls/day and `10,000` general units/day, resetting midnight PT), prioritizes official auto-generated YouTube Music `"Provided to YouTube by"` / `"- Topic"` tracks, supports opt-in order syncing (`50 units/move`), and saves resumable checkpoints if a large playlist exceeds daily quota.
  - **Per-Track Link Inspector**: Click any track's `SP` / `YT` pills to view or manually pin a Spotify track or YouTube URL (verified via 1-unit `videos.list`, 0 search quota).

---

## Workspace Layout

- `apps/web` (`@seiri/web`) — React + Vite + Tailwind frontend (`https://127.0.0.1:5173`, proxies `/api` to `apps/api`)
- `apps/api` (`@seiri/api`) — Local TypeScript Node.js server (`http://127.0.0.1:3001`) hosting the canonical local store, Google OAuth, official YouTube Data API v3 client, matcher, and sync engine
- `packages/shared` (`@seiri/shared`) — Shared canonical library, Spotify, YouTube, and 3-way sync domain types

---

## Quick Start

### 1. Configure Spotify (Optional — PKCE in Browser)

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) → **Create app** → enable **Web API**.
2. Add Redirect URI:
   ```text
   https://127.0.0.1:5173/callback
   ```
3. Paste your 32-char **Client ID** in Seiri's **Connect Spotify** modal (or set `VITE_SPOTIFY_CLIENT_ID` in `apps/web/.env`).

### 2. Configure YouTube / Google Cloud (Optional — Official Data API v3)

1. In [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com), create/select a project and enable **YouTube Data API v3**.
2. Configure the **OAuth consent screen** (add your Google email as a Test User if in Testing mode).
3. Create an **OAuth 2.0 Client ID** (**Web application**) with Authorized Redirect URI:
   ```text
   https://127.0.0.1:5173/api/youtube/auth/callback
   ```
4. Copy `apps/api/.env.example` to `apps/api/.env` and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

### 3. Run Locally

```bash
pnpm install
pnpm dev
```

Open **https://127.0.0.1:5173/** in your browser (accept the auto-generated local self-signed TLS certificate once).

### Scripts

- `pnpm dev` — Build `@seiri/shared` and start `@seiri/api` (`3001`) + `@seiri/web` (`5173`) together
- `pnpm test` — Run all Vitest suites across `@seiri/api` and `@seiri/web`
- `pnpm typecheck` — Typecheck all workspace packages
- `pnpm build` — Build all workspace packages in topological order

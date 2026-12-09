# Seiri — Local Spotify Playlist Studio

A **100% local-only TypeScript** web app for curating and managing your Spotify playlists directly from your browser using the official [`@spotify/web-api-ts-sdk`](https://github.com/spotify/spotify-web-api-ts-sdk).

No backend server, no database, and no Client Secret required — authentication runs directly between your browser and Spotify via **Authorization Code with PKCE**.

## Features

- **Official Spotify TypeScript SDK (`@spotify/web-api-ts-sdk`)** with PKCE OAuth (`SpotifyApi.withUserAuthorization`)
- **2026 Spotify Web API Compatibility Layer** injected via `SdkOptions.fetch`:
  - Transparently adapts `@spotify/web-api-ts-sdk@1.2.0` calls to Spotify's February 2026 Web API updates (`POST /v1/me/playlists`, `/v1/playlists/{id}/items`, `DELETE /v1/playlists/{id}/items` with `{ items: [...] }`, `/v1/me/library`, and `GET /v1/search` with `limit <= 10`)
  - Normalizes both 2026 (`playlist.items`, `entry.item`) and legacy (`playlist.tracks`, `entry.track`) payloads seamlessly
- **Full Playlist Lifecycle**: create playlists, edit details (name, description, Public/Private, Collaborative), upload custom JPEG cover art (auto-cropped & compressed under Spotify's 256 KB limit), clone playlists, and delete/unfollow playlists
- **Power Track Management**:
  - Paginated loading of full playlists with progress bar
  - Search Spotify catalog (2026 paginated 10-item batches) or paste track/episode URLs & URIs in bulk
  - Drag-and-drop & Up/Down track reordering via Spotify snapshot-aware range moves
  - Sort by Title, Artist, Album, Duration, or Date Added and **Save Order to Spotify**
  - **Deduplicate** by exact Spotify URI or normalized Title + Artist (preserving earliest copy & order)
  - Multi-select (including `Shift+Click` range select) to **Copy/Move** tracks across playlists or bulk remove
  - **Export** playlists locally to CSV or JSON
- **Interactive Preview Mode**: explore every playlist management feature with sample data before connecting a Spotify Client ID

## Workspace Layout

This repository is a **pnpm workspace**:

- `apps/web` (`@seiri/web`) — React + Vite + Tailwind frontend (bound to `https://127.0.0.1:5173`, proxies `/api` to `apps/api`)
- `apps/api` (`@seiri/api`) — Minimal TypeScript Node.js backend (`http://127.0.0.1:3001`, exposes `GET /api/health`)
- `packages/shared` (`@seiri/shared`) — Shared Spotify/playlist domain types, `SpotifyApiError`, and API response types

## Quick Start

### 1. Configure a Spotify App (30 seconds)

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Select **Web API**.
3. Under **Redirect URIs**, add:
   ```text
   https://127.0.0.1:5173/callback
   ```
   > **Important:** Spotify prohibits `localhost` in OAuth redirect URIs. Always use the IPv4 loopback literal `127.0.0.1`.
4. Copy your **Client ID** from the app settings.

*(Optional)* Save it in `apps/web/.env` (or just paste it directly into the app UI):
```bash
cp apps/web/.env.example apps/web/.env
# Set VITE_SPOTIFY_CLIENT_ID=<your-32-char-client-id>
```

*(Optional)* Configure backend environment overrides in `apps/api/.env`:
```bash
cp apps/api/.env.example apps/api/.env
```

### 2. Run Locally

```bash
pnpm install
pnpm dev
```

Open **https://127.0.0.1:5173** in your browser (accept the auto-generated local self-signed TLS certificate once in your browser), paste your Client ID (if not set in `apps/web/.env`), and click **Connect with Spotify**.

### Scripts

- `pnpm dev` — Build `@seiri/shared` and start all workspace packages in watch/dev mode (`apps/web`, `apps/api`, `packages/shared`)
- `pnpm dev:web` — Start only the Vite frontend dev server (`https://127.0.0.1:5173`)
- `pnpm dev:api` — Start only the TypeScript API server (`http://127.0.0.1:3001`)
- `pnpm test` — Run Vitest suites across all workspace packages
- `pnpm typecheck` — Run TypeScript type checking across all workspace packages
- `pnpm build` — Build all workspace packages in topological order (`@seiri/shared` → `@seiri/web`, `@seiri/api`)

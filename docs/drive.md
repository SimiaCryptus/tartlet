# Google Drive Integration & Setup Guide

The Tartlet playground (`apps/playground`) can open, create, and autosave `.tartlet` sketches and save/open `.json` albums directly in Google Drive whenever it is served over HTTPS or localhost (including as an installed PWA). Under `file://`, Drive features remain inert.

Tartlet uses its own dedicated Google Cloud project and OAuth app (separate from Rotor and other Cognotik tools).

---

## Architecture

The integration lives under `apps/playground/src/drive/` and is configured at build time by `apps/playground/vite.config.ts`:

| Module                                | Responsibility                                                                                                                                                                                                                                                                                 |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/playground/src/drive/config.ts` | Reads build-time defines (`__GOOGLE_CLIENT_ID__`, `__GOOGLE_API_KEY__`, `__GOOGLE_APP_ID__`), declares `SCOPES` (`drive.file`), `SKETCH_MIME` (`application/vnd.tartlet+text`), `SKETCH_EXT` (`.tartlet`), `ALBUM_MIME` (`application/vnd.tartlet.album+json`), and checks `driveAvailable()`. |
| `apps/playground/src/drive/auth.ts`   | Dynamically loads Google Identity Services (`accounts.google.com/gsi/client`), runs the OAuth 2.0 popup token client (`initTokenClient`), keeps the access token in memory only, and revokes it on sign-out.                                                                                   |
| `apps/playground/src/drive/api.ts`    | Minimal Drive v3 REST client using `fetch` (no `gapi` Drive client): `getMeta`, `download`, `createFile` (`multipart/related`), and `updateFile` (`uploadType=media`), all with `supportsAllDrives=true`.                                                                                      |
| `apps/playground/src/drive/picker.ts` | Dynamically loads `apis.google.com/js/api.js` + `google.picker`, presents **My Drive** and **Shared Drives** views (both with folder navigation enabled), and returns the picked file ID.                                                                                                      |
| `apps/playground/src/drive/index.ts`  | Orchestrates Drive launch parameters (`?state=`), opening sketches & albums, creating files, debounced autosave (2.5s), `headRevisionId` conflict checks, read-only copies, unlinking, and the `#drive-banner` / `#drive-status` UI.                                                           |

UI entry points:

- **Topbar Drive menu (`#drive-menu`)**: exposes _Open from Google Drive…_, _Save sketch to Google Drive_, _New sketch in Google Drive_, _Save library album to Drive_, _Unlink Drive file_, and _Sign out of Google Drive_ when `driveAvailable()` is true.
- **Drive banner (`#drive-banner`)**: prompts for a user gesture before opening Google's OAuth popup (required by browser popup blockers) and surfaces errors with **Retry** and dismiss (`×`) buttons.
- **Editor status bar (`#drive-status`)**: displays the linked Drive filename and sync state (`saved to Drive`, `unsaved changes`, `saving to Drive…`, `sign-in needed`, `read-only`, or error).
- **My Library panel (`#lib-drive-save`, `#lib-drive-open`)**: save the personal library as a `.json` album in Drive or open an album JSON from Drive via the Picker.

---

## Setup Guide (Separate Google Cloud App)

Create a dedicated Google Cloud project for Tartlet to obtain three public build-time values:

| Environment Variable |       Required?       | Purpose                                                                               |
| :------------------- | :-------------------: | :------------------------------------------------------------------------------------ |
| `GOOGLE_CLIENT_ID`   | **Yes** (for sign-in) | OAuth 2.0 Web Client ID for Google Identity Services.                                 |
| `GOOGLE_API_KEY`     | Optional (for Picker) | Browser API key for _Open from Google Drive…_ (Google Picker).                        |
| `GOOGLE_APP_ID`      | Optional (for Picker) | Numeric Google Cloud **Project Number** (grants `drive.file` access to picked files). |

> **Note:** If `GOOGLE_API_KEY` or `GOOGLE_APP_ID` is omitted, the in-app Picker is disabled, but Drive's _Open with ▸ Tartlet_ and _New ▸ More ▸ Tartlet_ still work.

### 1. Create a Google Cloud Project

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g. `Tartlet`).
2. On the **Dashboard / Project Info** card, copy the numeric **Project number** (all digits, e.g. `123456789012`). This is your **`GOOGLE_APP_ID`**.

### 2. Enable Required APIs

Go to **APIs & Services ▸ Library** and enable:

1. **Google Drive API** (required for reading, creating, and saving sketches/albums, plus Drive UI Integration).
2. **Google Picker API** (required for _Open from Google Drive…_ inside Tartlet).

### 3. Configure the OAuth Consent Screen

Go to **Google Auth Platform ▸ Branding / Audience / Data Access** (or **APIs & Services ▸ OAuth consent screen**):

1. Choose **External** (or **Internal** for a Google Workspace organization).
2. Fill in the app name (`Tartlet`), user support email, developer contact email, and links:
   - **Application home page**: `https://tartlet.cognotik.com/`
   - **Privacy policy**: `https://tartlet.cognotik.com/privacy.html`
   - **Terms of service**: `https://tartlet.cognotik.com/terms.html`
   - **App logo**: upload a 128×128 PNG rendered from `logo.svg` (or `apps/playground/public/icon-192.png`).
3. Under **Data Access / Scopes**, add:
   - `https://www.googleapis.com/auth/drive.file`
     _(Non-sensitive scope; does not require a restricted-scope security assessment.)_
4. While the app is in **Testing** mode, add your Google account(s) under **Test users**. Publish the app when ready for public users.

### 4. Create an OAuth 2.0 Client ID (`GOOGLE_CLIENT_ID`)

Go to **APIs & Services ▸ Credentials ▸ + Create Credentials ▸ OAuth client ID**:

1. Application type: **Web application**.
2. Name: `Tartlet Web Client`.
3. Under **Authorized JavaScript origins**, add every origin where the playground is served (no trailing slashes):
   - Production: `https://tartlet.cognotik.com`
   - Local Vite dev: `http://localhost:5173`
   - Local Vite preview: `http://localhost:4173`
4. Leave **Authorized redirect URIs** empty (GIS uses the popup Token Model, not redirect callbacks).
5. Click **Create** and copy the **Client ID** (`xxxx.apps.googleusercontent.com`) as **`GOOGLE_CLIENT_ID`**.

### 5. Create an API Key for Google Picker (`GOOGLE_API_KEY`)

Go to **APIs & Services ▸ Credentials ▸ + Create Credentials ▸ API key**:

1. Copy the generated key as **`GOOGLE_API_KEY`**.
2. Click **Edit API key** and restrict it:
   - **Application restrictions**: _Websites (HTTP referrers)_ — allow `https://tartlet.cognotik.com/*`, `http://localhost:5173/*`, and `http://localhost:4173/*`.
   - **API restrictions**: _Restrict key_ — select **Google Picker API** (and **Google Drive API** if desired).

### 6. Configure Google Drive UI Integration (Optional — "Open with" & "New")

To appear in Google Drive's **Open with ▸ Tartlet** and **New ▸ More ▸ Tartlet** menus:

1. Go to **APIs & Services ▸ Enabled APIs & services ▸ Google Drive API ▸ Drive UI Integration** tab.
2. Fill in:
   - **Application Name**: `Tartlet`
   - **Open URL**: `https://tartlet.cognotik.com/`
   - **Default MIME Types**: `application/vnd.tartlet+text`, `application/vnd.tartlet.album+json`
   - **Secondary MIME Types**: `text/plain`, `application/json`
   - **Default File Extensions**: `tartlet`
   - **Secondary File Extensions**: `json`
   - **Creating files**: check _Allow users to create new documents using this application_ and set **New URL** to `https://tartlet.cognotik.com/`.
   - **Application Icons**: upload PNG icons rendered from `logo.svg`.
3. Save the configuration.

### 7. Configure `.env.defaults` / `.env` & Deploy

Configuration is loaded in priority order: `process.env` > `.env` (gitignored) > `.env.defaults` (committed public defaults for `tartlet.cognotik.com`).

Once your Google Cloud app is created, populate `.env.defaults` (or a local `.env` for testing):

```dotenv
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_API_KEY=your-picker-api-key
GOOGLE_APP_ID=123456789012
```

Build and preview locally:

```bash
pnpm run build
pnpm --filter playground preview
```

Deploy to production (`deploy.sh` automatically sources `.env.defaults` and `.env`):

```bash
./deploy.sh
```

# MAILBOX

> Read this document in [Português (Brasil) 🇧🇷](README.pt-BR.md)

Web application for managing external contacts, teams (Google Workspace Groups), CSV import/export with diff preview, encrypted Google Workspace configuration, automated SQLite backups, and rate-limited queue synchronization with Google Workspace.

---

## Tech Stack

- **Backend:** Node.js 22+, Express, TypeScript, Zod, Multer, `googleapis`, and native local SQLite (`node:sqlite`)
- **Frontend:** Astro 6, TypeScript, Tailwind CSS
- **Google Integration:** Domain Shared Contacts API (GData 3.0 / Atom XML) + Admin SDK Directory API (Groups & Members) via Service Account with Domain-Wide Delegation
- **CI/CD:** GitHub Actions (typecheck, 24 unit/integration tests, and production builds on Node 22 & 24)

---

## Key Features

- **Workspace-first Contacts CRUD:** Creating, updating, and deleting contacts validates and updates Google Workspace first (with compensating rollback on failure) before persisting to SQLite. All contacts and teams in MAILBOX are active by design (offboarding = deletion).
- **Divergence Reconciliation:** If a contact is deleted or changed externally in Google Admin Console, MAILBOX detects the mismatch and opens a reconciliation modal to either resync it to Workspace or remove the local record.
- **Teams & Group Transfer:** Teams map to Google Workspace **Groups** (not Contacts labels). Includes:
  - **Team-to-team transfer** on the Teams screen: moves all contacts sequentially from the old group to the new group with a live per-contact progress modal, audit logs, and an optional double-confirmed automatic deletion of the old team.
  - **Safe team deletion:** checks and lists both local MAILBOX contacts and Google Workspace group members before confirming. Deletes **only the group** (never the contacts/members; local contacts are moved to `SEM-EQUIPE`).
- **CSV Import & Export (Diff Preview):**
  - Unified 4-column format (`codigo,nome,email,equipe`) supporting `,` and `;` (Excel PT-BR) delimiters.
  - Pre-import **Diff Preview** showing added, updated, unchanged, and removed rows plus new teams before applying.
  - Two explicit modes: **Merge** (add new + update existing, keep untouched contacts) and **Replace** (replace the local list). Updates local SQLite only, keeping Workspace sync an explicit step.
- **Directory Import with Diff Preview:** Pulls external shared contacts from Google Workspace into a Diff preview modal (**Merge** by default or **Mirror**) with per-contact checkboxes before modifying local SQLite. Own-domain emails are ignored automatically.
- **Sequential Sync Queue & Rate-Limit Protection:** Bulk syncs and transfers run one item at a time in a server-side queue with configurable pacing (`WORKSPACE_SYNC_DELAY_MS`, default `1000ms`), automatic exponential backoff retries on Google `429`/`503` responses, and a live progress modal.
- **Encrypted Settings UI (`/settings`):** Configure Google Workspace credentials directly from the web interface (including drag-and-drop upload of the Google Cloud Service Account `.json` file), live connection testing for both Google APIs, and sync queue delay — with the private key encrypted at rest using **AES-256-GCM** and protected by admin password confirmation. Falls back to `.env` automatically if not saved in SQLite.
- **SQLite Backups & Safe Restore:** Consistent snapshots via `VACUUM INTO` (on-demand download + automatic daily server backups keeping the last 14 days). Restoring validates SQLite integrity and MAILBOX tables, creates an automatic pre-restore safety backup, and reloads the database with zero downtime.
- **90-Day Automatic Log Retention:** Sync logs and CSV import logs are automatically pruned after 90 days.

---

## Requirements

- **Node.js 22+** (built-in `node:sqlite`)
- **npm**
- Access to Google Cloud Console & Google Workspace Admin Console
- Open local/network ports on the host machine:
  - `3333` — Backend API
  - `4321` — Frontend web UI

---

## Installation & Setup

### 1. Clone the repository

```bash
git clone https://github.com/Mathz36/mailbox.git
cd mailbox
```

### 2. Install dependencies

```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. Configure the backend (`backend/.env`)

Copy the example file:

```bash
# Linux / macOS
cp backend/.env.example backend/.env

# Windows PowerShell
Copy-Item backend/.env.example backend/.env
```

Example `backend/.env`:

```env
PORT=3333
HOST=0.0.0.0

AUTH_USERNAME=admin
AUTH_PASSWORD=StrongPassword123!
AUTH_SESSION_SECRET=replace-with-a-strong-random-secret
# Optional: set to false when running production over LAN HTTP (without HTTPS)
AUTH_COOKIE_SECURE=false

# Delay (in ms) between items in the Google Workspace sync/transfer queue
WORKSPACE_SYNC_DELAY_MS=1000

# Optional fallback (you can also configure these directly in the Settings UI)
GOOGLE_WORKSPACE_DOMAIN=dominio.com.br
GOOGLE_WORKSPACE_ADMIN_EMAIL=admin@dominio.com.br
GOOGLE_WORKSPACE_SERVICE_ACCOUNT_EMAIL=
GOOGLE_WORKSPACE_PRIVATE_KEY=
GOOGLE_WORKSPACE_PRIVATE_KEY_BASE64=
```

> **Security note:** `AUTH_SESSION_SECRET` signs session cookies (`mailbox_session`) and derives the AES-256-GCM key used to encrypt the Google Service Account private key stored in SQLite. Use a strong, stable secret and keep it consistent if restoring a backup on another server.

### 4. Configure the frontend (`frontend/.env`) — Optional

By default, the frontend automatically connects to `http://<current-hostname>:3333/api`, which works seamlessly on both `localhost` and LAN IPs.

If your backend runs on a different host or port, create `frontend/.env`:

```env
PUBLIC_API_URL=http://YOUR_SERVER_IP:3333/api
```

---

## Running in Development

Terminal 1 (Backend):

```bash
cd backend
npm run dev
```

Terminal 2 (Frontend):

```bash
cd frontend
npm run dev -- --port 4321
```

Default URLs:
- **Web App:** `http://localhost:4321/login`
- **API Health:** `http://localhost:3333/api/health`
- **Swagger / OpenAPI UI:** `http://localhost:3333/api/docs`
- **OpenAPI Spec:** `http://localhost:3333/api/docs/openapi.yaml`

To access from another device on the same LAN, open ports `3333` and `4321` in your firewall and use `http://<SERVER_IP>:4321/login`.

---

## Google Workspace Configuration

MAILBOX uses two Google Workspace APIs via a **Service Account** with **Domain-Wide Delegation**:

1. Create a **Service Account** in Google Cloud Console and download its **JSON key**.
2. Enable **Domain Shared Contacts API** and **Admin SDK API** in the Google Cloud project.
3. In Google Workspace Admin Console (*Security → Access and data control → API controls → Domain-wide delegation*), authorize the Service Account's **Client ID** with these 3 scopes:

```txt
https://www.google.com/m8/feeds
https://www.googleapis.com/auth/admin.directory.group
https://www.googleapis.com/auth/admin.directory.group.member
```

4. Open **Settings (`/settings`)** in MAILBOX, upload the Service Account `.json` file, enter your domain and Super Admin email, save (confirming your MAILBOX admin password), and click **Test real connection**.

> According to Google's documentation, newly created Domain Shared Contacts can take up to 24 hours to appear in Gmail autocomplete and Google Contacts.

---

## Local Database (SQLite) & Backups

- Database file: `backend/src/database/mailbox.db` (ignored by Git; created automatically in WAL mode with foreign keys enabled).
- **Automatic legacy JSON migration:** if old `.json` files exist in `backend/src/database/`, they are migrated automatically into SQLite on first startup.
- **Automated daily backups:** saved to `backend/src/database/backups/` (ignored by Git), keeping the latest **14 days** automatically.
- **Manual download & restore:** available directly under **Settings (`/settings`)** using `VACUUM INTO` and protected by admin password confirmation. Restoring always generates an automatic `pre-restore` safety snapshot first.

---

## CSV Format (Import & Export)

Both import and export use the exact same **4-column** format (`,` or `;` delimiters accepted):

```csv
codigo,nome,email,equipe
101,João Silva,joao.silva@dominio.com.br,Comercial
102,Maria Souza,maria.souza@dominio.com.br,Financeiro
103,Carlos Santos,carlos.santos@dominio.com.br,Operações
```

- **Upgrading from an older version:** if you exported a CSV from an earlier version that contained a `status` column, remove that column before importing.
- **Free-format codes:** the `codigo` column accepts numbers, words, prefixes, or hashes (`101`, `CLI-04`, etc.) and appears in Google Workspace as `CODIGO - Name`.
- **Merge vs Replace:** preview the exact diff before confirming. If any line has validation errors, nothing is changed.
- After importing CSV, go to **Synchronization (`/sync`)** to push groups and contacts to Google Workspace.

---

## Deploying with Docker & Easypanel

MAILBOX ships with a multi-stage [`Dockerfile`](Dockerfile) that bundles both the Express API and the static Astro frontend into **one single container** on port **`3333`** (zero CORS issues, single URL).

### Deploy on Easypanel

1. Create a new **App** service in Easypanel.
2. In **Source**, connect this GitHub repository (`Mathz36/mailbox`), branch `main`, build method **Dockerfile** (`Dockerfile` at repo root).
3. In **Domains / Port**, expose port **`3333`** (healthcheck path: `/api/health`).
4. In **Mounts (Volumes)**, add a persistent volume mounted at **`/data`** so `mailbox.db` and `/data/backups/` survive every redeploy.
5. In **Environment**, set at minimum:
   ```env
   AUTH_USERNAME=admin
   AUTH_PASSWORD=YourStrongPassword123!
   AUTH_SESSION_SECRET=your-long-random-secret-at-least-32-chars
   # Set to true when using HTTPS domain in Easypanel, or false for plain HTTP on LAN
   AUTH_COOKIE_SECURE=true
   WORKSPACE_SYNC_DELAY_MS=1000
   ```
6. Deploy, open your URL, sign in, and configure your Google Workspace Service Account directly in **Settings (`/settings`)**.

### Run with Docker Compose

For standalone local Docker Compose, copy `backend/.env.example` to `.env` in the repository root, uncomment `env_file` in [`docker-compose.yml`](docker-compose.yml), and run:

```bash
cp backend/.env.example .env
docker compose up -d --build
```

> When using an Easypanel **Compose** service, keep `env_file` commented out and manage all `AUTH_*` variables directly in Easypanel's **Environment** tab so nothing in `docker-compose.yml` overrides your panel settings.

Access at `http://localhost:3333/login` (data persisted in the `mailbox_data` Docker volume at `/data`).

---

## Testing, Typecheck & Build

Backend:

```bash
cd backend
npm run typecheck
npm test
npm run build
```

Frontend:

```bash
cd frontend
npm run typecheck
npm run build
```

GitHub Actions automatically runs all checks above on every push and pull request (`.github/workflows/ci.yml`).

---

## License

This project is licensed under the [MIT License](LICENSE).

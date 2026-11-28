<div align="center">
  <img src="frontend/src/assets/logo.png" alt="GSoC Buddy Logo" width="300" />
  <h1>GSoC Buddy</h1>
  <p>Find beginner-friendly open-source issues, localize the exact source files to edit, and explore 11 years of Google Summer of Code mentoring organizations — with zero login required.</p>
  <p>
    <a href="https://github.com/ShrijalDubey/GSoC_Buddy/actions/workflows/ci.yml">
      <img src="https://github.com/ShrijalDubey/GSoC_Buddy/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI - GSoC Buddy" />
    </a>
  </p>
</div>

## Evaluation & Demo

- **Live Demo:** Public hosting setup ready (see [Deployment Guide](#deployment-guide)); add your deployed URL once live.
- **Difficulty Classifier (`gold_issues_dataset.json`, 50 issues):** **96.0% accuracy (48/50)** with **0** hard issues misclassified as easy.
- **BM25 Issue-to-File Mapper (`gold_mappings_dataset.json`, 30 labeled + 2 negative issues):** **93.3% Hit@1 (28/30)**, **93.3% Hit@3 (28/30)**, **0.933 MRR**, and **100% negative rejection (2/2)** on vague/spam issues (unlike a naive path-token baseline which emits false positives on unactionable issues).

---

## What It Does

- **GSoC Organization Explorer:** Browse 519 mentoring organizations across 11 editions (2016–2026), filter by tech stack or category, and inspect past accepted project deliverables.
- **Full Open-Issue Ingestion & Auto-Sync:** Fetches all open issues from any public GitHub repository (filtering out pull requests), keeps cached repos fresh in the background, and surfaces real maintainer responsiveness (`merge_rate`, `median_first_response_hours`).
- **Issue-to-File Localization (BM25 + Import Graph):** Maps open issues to the source files most likely to fix them using AST/import centrality and BM25 lexical matching.
- **Difficulty & First-PR Confidence Scoring:** Scores every issue (`easy` / `medium` / `hard`) and ranks first-PR suitability using difficulty, file localization confidence, body quality, labels, reactions, and staleness.
- **Optional AI Explanations:** Generates plain-English issue triage and whole-repo architecture briefings when `GROQ_API_KEY` is configured (and hides AI buttons cleanly when omitted).
- **Account-Free Personalization & Claims:** Save your name, skill profile, claimed issues, repo history, and UI preferences locally in your browser with JSON backup export/import.

---

## Tech Stack

- **Backend:** Python 3.10+, FastAPI, Uvicorn (`--workers 1`), SQLAlchemy, Alembic, PostgreSQL 15+ (SQLite supported for tests), `rank-bm25`, `requests`
- **Frontend:** React 19, Vite 8, `lucide-react`, browser `localStorage`

---

## Architecture Overview

```text
GitHub REST API
   │
   ▼
[1. Ingestion] ──► Fetches repo tree, key source files, open issues, and PR/comment health metrics
   │
   ▼
[2. File Graph] ──► Parses imports across Python/JS/TS/Go to compute file centrality
   │
   ▼
[3. BM25 Mapper] ─► Matches each open issue to candidate source files + matched terms
   │
   ▼
[4. Scoring] ─────► Computes difficulty, staleness, and first-PR confidence atomically
   │
   ▼
[5. React UI] ────► Displays overview, filtered issues, health audit, and browser-stored profile/claims
```

### Project Structure

```text
├── backend/
│   ├── clients/          # GitHub REST client & Groq LLM client
│   ├── data/             # Bundled GSoC organizations dataset (2016–2026)
│   ├── migrations/       # Alembic schema migrations
│   ├── routers/          # FastAPI routes (repos, issues, gsoc, export)
│   ├── security/         # Per-IP rate limiter, security headers, URL validation, sanitization
│   ├── services/         # Ingestion, graph builder, BM25 mapper, difficulty, signals, scoring
│   ├── tests/            # Pytest suite + gold evaluation fixtures
│   ├── config.py         # Pydantic settings
│   ├── db.py             # SQLAlchemy models & connection helper
│   └── main.py           # FastAPI app, middleware, exception handlers
├── frontend/
│   ├── src/
│   │   ├── components/   # Layout, left panel tabs, modals, overview & GSoC views
│   │   ├── hooks/        # Repo loading/sync hook & panel resizer
│   │   ├── pages/        # LandingPage & AppPage
│   │   ├── styles/       # CSS stylesheets (light/dark themes)
│   │   ├── tests/        # Node test suite
│   │   └── utils/        # API client, centralized localStorage module, formatters
│   ├── package.json
│   └── vite.config.js
├── .env.example
├── docker-compose.yml    # Local PostgreSQL service
├── Dockerfile            # Single-worker backend container
├── requirements.txt      # Runtime Python dependencies
└── requirements-dev.txt  # Runtime + test Python dependencies
```

---

## Prerequisites

- **Python** `3.10+` (tested on 3.12 / 3.14)
- **Node.js** `18+` or `20+` and `npm`
- **Docker** (recommended for local PostgreSQL) or a local **PostgreSQL 15+** instance

---

## Local Setup (Step by Step)

### 1. Clone and enter the repository

```bash
git clone https://github.com/ShrijalDubey/GSoC_Buddy.git
cd GSoC_Buddy
```

### 2. Create a Python virtual environment & install dependencies

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
```

**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
```

### 3. Configure environment variables

**macOS / Linux:**
```bash
cp .env.example .env
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

Edit `.env` if you want to add `GITHUB_TOKEN` or `GROQ_API_KEY` (both are optional to boot).

### 4. Start PostgreSQL and run migrations

```bash
docker compose up -d
alembic upgrade head
```

### 5. Start the backend (single worker)

```bash
uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000 --workers 1
```

Verify it is running at `http://127.0.0.1:8000/health`.

### 6. Install and start the frontend (in a second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://127.0.0.1:5173`** in your browser.

---

## Environment Variables

| Variable | Required | Description | Example |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (or `sqlite:///:memory:` in tests) | `postgresql://postgres:postgres@localhost:5432/gsoc_buddy` |
| `GITHUB_TOKEN` | Recommended | GitHub Personal Access Token for server-side ingestion | `ghp_xxxxxxxxxxxx` |
| `GROQ_API_KEY` | Optional | Groq API key for AI issue/repo explanations | `gsk_xxxxxxxxxxxx` |
| `GROQ_MODEL` | Optional | Primary Groq model ID | `openai/gpt-oss-120b` |
| `GROQ_FALLBACK_MODEL` | Optional | Fallback Groq model ID | `openai/gpt-oss-20b` |
| `FRONTEND_URL` | Optional | Target for backend `/` redirect | `http://localhost:5173` |
| `ALLOWED_ORIGINS` | Optional | Allowed CORS origins (JSON list or comma-separated) | `["https://your-app.vercel.app"]` |
| `VITE_API_BASE` | Frontend prod | Backend API base URL for Vite build (defaults to `/api` dev proxy) | `https://your-api.onrender.com` |
| `RATE_LIMIT_GENERAL` | Optional | Max general requests/min per IP | `120` |
| `RATE_LIMIT_INGEST` | Optional | Max repo load/sync requests/min per IP | `6` |
| `RATE_LIMIT_EXPLAIN` | Optional | Max AI explain requests/min per IP | `10` |
| `MAX_REPO_FILES` | Optional | Max analyzable code files per ingested repo | `2000` |
| `MAX_REPO_TOTAL_FILES` | Optional | Max total kept files per ingested repo | `5000` |
| `MAX_ISSUES_PER_REPO` | Optional | Safety cap on ingested open issues | `3000` |
| `SYNC_INTERVAL_MINUTES` | Optional | Auto-sync interval when reopening cached repos | `360` |
| `MAX_CONCURRENT_INGESTIONS` | Optional | Max simultaneous background ingestions | `3` |
| `FORCE_REFRESH_COOLDOWN_SECONDS` | Optional | Cooldown between force-refreshes per repo | `300` |
| `TRUSTED_PROXY_IPS` | Optional | Reverse-proxy IPs allowed to supply `X-Forwarded-For` | `10.0.0.1` |

### Getting Tokens & Behavior Without Them

- **`GITHUB_TOKEN`**: Create a read-only Fine-Grained or Classic Personal Access Token (`public_repo` scope) in GitHub Developer Settings. Without it, GitHub restricts unauthenticated API calls to 60 requests/hour, so loading repos with many files/issues will hit rate limits quickly.
- **`GROQ_API_KEY`**: Create a free API key in the Groq Console. Without it, the app boots normally and automatically hides **"Explain with AI"** and **"Explain this repo"** buttons.

---

## Running Tests & Production Build

**Backend tests (uses in-memory SQLite by default if `DATABASE_URL` is unset or set to `sqlite:///:memory:`):**
```bash
python -m pytest backend/tests/ -q
```

**Frontend tests & production build:**
```bash
cd frontend
npm test
npm run build
```

---

## How Browser Data Is Stored

GSoC Buddy has **no user accounts or server-side user tables**. All personal data stays strictly in your browser's `localStorage` under versioned keys (`gsoc_buddy:v1:*`):

- `gsoc_buddy:v1:name` — optional display name (trimmed, max 50 chars)
- `gsoc_buddy:v1:profile` — languages, topics, domains, file patterns, experience, goals
- `gsoc_buddy:v1:claims` — local snapshots of claimed issues
- `gsoc_buddy:v1:preferences` — dark mode, sort, difficulty filter, active view
- `gsoc_buddy:v1:history` — recently loaded repositories

In **Contributor Profile**, you can **Export Backup (JSON)**, **Import Backup**, or **Clear my data** at any time.

---

## Deployment Guide

### Backend (Render / Fly.io / Railway)

1. Provision a managed **PostgreSQL** database and copy its `DATABASE_URL`.
2. Deploy the root `Dockerfile` (which runs `alembic upgrade head` and starts `uvicorn` with **`--workers 1`**).
3. Set environment variables: `DATABASE_URL`, `GITHUB_TOKEN`, `ALLOWED_ORIGINS` (your deployed frontend URL), `FRONTEND_URL`, and optionally `GROQ_API_KEY`.

### Frontend (Vercel / Netlify)

1. Set the root directory to `frontend`.
2. Build command: `npm run build` · Output directory: `dist`.
3. Set `VITE_API_BASE` to your deployed backend URL (e.g. `https://gsoc-buddy-api.onrender.com`).

> **Important:** Keep the backend at `--workers 1` and a single instance. Horizontal scaling (multiple replicas or multiple workers) breaks the in-memory per-IP rate limiter, concurrency cap, and background sync locks.

---

## Limitations & Design Decisions

- **In-memory rate limiting & sync status (single-instance only):** Chosen for simplicity (no Redis dependency), which requires a single backend worker (`--workers 1`). Horizontal scaling across multiple replicas/workers breaks per-IP rate limits, concurrency caps, and sync locks, and counters reset on server restart.
- **Free-tier cold starts:** On free hosting tiers, the first request after idle sleep can take ~30 seconds; the UI surfaces a friendly notice during slow loads.
- **Heuristic scoring:** Difficulty labels, BM25 file mappings, and first-PR confidence scores are heuristics meant to guide exploration, not replace reading the issue thread.

> **Account-based version:** The original version with GitHub OAuth login and PostgreSQL user/claims tables is preserved on the [`with-auth`](../../tree/with-auth) branch.

---

## Troubleshooting

- **Database connection failed:** Make sure Docker Postgres is running (`docker compose ps`) and `DATABASE_URL` in `.env` matches `postgres:postgres@localhost:5432/gsoc_buddy`.
- **GitHub API rate limit exceeded (`429`):** Add a valid `GITHUB_TOKEN` to `.env` and restart the backend.
- **Port `8000` or `5173` already in use:** Stop the conflicting process or pass `--port 8001` to `uvicorn` / `--port 5174` to `npm run dev`.

---

## Contributing & License

Contributions and bug reports are welcome via issues and pull requests. Licensed under the MIT License.

# GSoC Buddy

**GSoC Buddy** helps Google Summer of Code applicants and first-time open-source contributors find beginner-friendly issues, understand unfamiliar repositories, and locate the source files most likely to need changes.

## What It Does

- **GSoC Organization Browser**: Browse 519 mentoring organizations across 11 GSoC editions (2016–2026) with tech stack, category, and year filters.
- **Issue Difficulty & First-PR Scoring**: Ranks open issues by difficulty (`easy`, `medium`, `hard`) and first-PR confidence using labels, description signals, mapped file complexity, and maintainer responsiveness.
- **BM25 Issue-to-File Mapping**: Matches issue titles, descriptions, and stack traces to the most likely source files in the repository.
- **AI Repo & Issue Explanations**: Uses Groq to generate plain-English repository overviews ("Explain this repo") and issue triage summaries.
- **Repository Health & Guidelines**: Checks for `README`, `CONTRIBUTING`, and `LICENSE`, estimates maintainer response time/merge rate, and extracts a contributor checklist.
- **Claims & Exports**: Sign in with GitHub OAuth to claim issues, save your skill profile, and export your repository context or shortlist as JSON, HTML, or Markdown.

## Tech Stack

- **Backend**: Python 3.10+, FastAPI, SQLAlchemy, Alembic, PostgreSQL (or SQLite for local tests), `rank-bm25`, `httpx`
- **Frontend**: React 19, Vite, `lucide-react`

## Running Locally

### 1. Environment Variables

Copy `.env.example` to `.env` and fill in what you need:

```bash
cp .env.example .env
```

Key variables:
- `APP_ENV`: `development` (allows dev mock login and fallback JWT secret) or `production`
- `DATABASE_URL`: PostgreSQL connection string (e.g. `postgresql://postgres:postgres@localhost:5432/gsoc_buddy`)
- `JWT_SECRET`: Secret used to sign session cookies (32+ characters outside development)
- `ENCRYPTION_KEY`: Fernet key for encrypting stored GitHub OAuth tokens
- `GITHUB_TOKEN` *(optional)*: Personal access token to raise GitHub API rate limits
- `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` *(optional)*: For GitHub OAuth login
- `GROQ_API_KEY` *(optional)*: For AI repo and issue explanations

### 2. Backend

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate

pip install -r requirements.txt
alembic upgrade head
uvicorn backend.main:app --reload --port 8000
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

The frontend dev server runs at `http://localhost:5173` and proxies `/api` requests to `http://127.0.0.1:8000`.

## Running Tests

### Backend

```bash
python -m pytest backend/tests/ -v
```

### Frontend

```bash
cd frontend
npm test
npm run build
```

# GSoC Buddy 🎯

[![CI - GSoC Buddy](https://github.com/ShrijalDubey/gsoc-buddy/actions/workflows/ci.yml/badge.svg)](https://github.com/ShrijalDubey/gsoc-buddy/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-blue.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-1.0.0-009688.svg)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)

> **Live Demo:** [https://gsoc-buddy.vercel.app](https://gsoc-buddy.vercel.app) *(or run locally in under 60 seconds)*

**GSoC Buddy** is an open-source companion platform designed for Google Summer of Code applicants and new open-source contributors. It eliminates the orientation wall by ingesting target GSoC repositories, ranking issues by difficulty with transparent reasons, and using **BM25 keyword retrieval** to point contributors directly to the exact 3–5 source files most likely to need changes to fix an issue.

*Engineered as a clean portfolio project targeting GSoC: modular FastAPI backend, React + Vite UI, CI test suite, and measured retrieval benchmarks.*

---

## ⚡ Core Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                   React 19 + Vite Frontend                  │
│   (Interactive Graph, Slim Org Browser, Claims Tracker)    │
└──────────────────────────────┬──────────────────────────────┘
                               │ JSON REST API
┌──────────────────────────────▼──────────────────────────────┐
│                    FastAPI Modular Backend                  │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌─────────────┐  │
│  │   Auth    │ │   User    │ │   Repos   │ │   Issues    │  │
│  │ (OAuth/   │ │ (Profiles/│ │  (Graph/  │ │ (Score v2/  │  │
│  │  Session) │ │  History) │ │  Health)  │ │  BM25 Map) │  │
│  └───────────┘ └───────────┘ └───────────┘ └─────────────┘  │
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
┌──────────────▼─────────────┐ ┌──────────────▼───────────────┐
│     PostgreSQL Database    │ │          GitHub API          │
│  (Alembic-managed schema)  │ │ (Rate-limit aware, cached)   │
└────────────────────────────┘ └──────────────────────────────┘
```

---

## 🔍 How Issue-to-File Mapping Works

When a new contributor encounters an issue like *"Connection timeout in retry handler when max_backoff is exceeded"*, they usually spend hours grepping or guessing where to start.

**GSoC Buddy** uses an inverted BM25 index over the repository's file tree and symbol catalog:

1. **Tokenization & Normalization:** Issue titles and descriptions are tokenized, extracting code blocks, symbol identifiers (`CamelCase` and `snake_case`), and stack trace file paths.
2. **Path Weighting:** Source files in core directories receive priority over vendored code or documentation fixtures (`lockfiles`, test snapshots, and vendor bundles are automatically pruned).
3. **BM25 Retrieval & Reranking:** Candidate files are scored using Okapi BM25 against the extracted term frequencies and code hierarchy.
4. **Transparent Reasons:** Each mapped candidate is tagged with an explainable reason (e.g., *"Path matches 'retry', symbol mentioned in error message"*).

---

## 📊 Benchmark Results

Evaluated on the curated gold benchmark set (`backend/tests/fixtures/gold_mappings_dataset.json`):

| Mapper Algorithm | Hit@1 | Hit@3 | Hit@5 | MRR (Mean Reciprocal Rank) |
|---|:---:|:---:|:---:|:---:|
| **BM25 / Keyword Retrieval** | **93.3%** | **93.3%** | **93.3%** | **0.933** |
| **Hybrid (BM25 + Heuristics)** | **93.3%** | **93.3%** | **93.3%** | **0.933** |

*Test set construction:* 30 real-world open source issues labeled with the ground-truth files modified in their resolving pull requests across diverse languages (Python, TypeScript, Go).

---

## 🌟 Key Features

- **🎯 F9 Beginner Issue Finder:** Automatically discovers the top 5 high-confidence beginner issues in any repository by filtering out assigned/claimed issues, PR-linked issues, bots, and stale threads.
- **🏛️ Org Browse & Recommendation:** Slim-payload browser across 10 years of GSoC accepted organizations (2016–2026), with tag overlap recommendations based on your skill profile.
- **📈 Repository Health & Responsiveness:** Audits guidelines (README, CONTRIBUTING, LICENSE) and computes median maintainer response time and merge rates.
- **📋 Claim Tracker & Export:** Mark issues as claimed, record workflow feedback, and export your shortlist directly to Markdown or JSON for your GSoC proposal.
- **🛡️ Secure by Default:** Bounded in-memory IP rate limiter, environment-isolated dev mock login, signed session cookies, and authenticated writes.

---

## 🚀 Quickstart & Setup

### Prerequisites
- Python 3.10+
- Node.js 18+ & npm
- PostgreSQL 15+ (or Docker)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/ShrijalDubey/gsoc-buddy.git
cd gsoc-buddy
cp .env.example .env
```

Edit `.env` to configure your settings (safe defaults are provided for local development):
```env
APP_ENV=development
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gsoc_buddy
JWT_SECRET=jwt_fallback_secret_key_123
```

### 2. Start PostgreSQL via Docker (Optional)
```bash
docker compose up -d
```

### 3. Backend Setup
```bash
# Create virtual environment
python -m venv .venv
# On Windows:
.venv\Scripts\activate
# On Linux/macOS:
# source .venv/bin/activate

# Install pinned dependencies
pip install -r requirements.txt

# Run database migrations
alembic upgrade head

# Start FastAPI server
uvicorn backend.main:app --reload --port 8000
```
Backend API interactive docs will be live at `http://127.0.0.1:8000/docs`.

### 4. Frontend Setup
```bash
cd frontend
npm ci
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## 🧪 Testing & Verification

Run the full backend test suite:
```bash
python -m pytest backend/tests/ -v
```

Verify frontend production build:
```bash
cd frontend
npm run build
```

---

## 🧹 Engineering Discipline

As part of the v2 codebase restructuring:
- **Modularized** monolithic 1,600+ line `main.py` into dedicated `APIRouter` modules (`auth`, `user`, `repos`, `issues`, `gsoc`, `export`).
- **Removed ~30 MB** of duplicate JSON datasets and uncompressed assets; frontend bundle downloads dropped under 300 KB.
- **Unified single migration system** via Alembic, eliminating raw startup schema mutations.
- **Security hardening:** S1–S5 regression tests for rate limit eviction, header spoofing protection, and authenticated write endpoints.

---

## ⚖️ Limitations & Roadmap

- **GitHub Rate Limits:** Unauthenticated GitHub API calls are limited to 60 req/hr. Setting a personal `GITHUB_TOKEN` in `.env` raises this to 5,000 req/hr.
- **Monorepos:** Large monorepos with >20,000 files currently cap index depth at `MAX_REPO_FILES=2000`.
- **Roadmap:**
  - Semantic embeddings with vector similarity search for cross-lingual issue mapping.
  - One-click GitHub PR draft generation from suggested branch names.

---

## 📄 License

MIT © [Shrijal Dubey](https://github.com/ShrijalDubey)

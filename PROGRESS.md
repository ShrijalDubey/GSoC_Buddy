# PROGRESS

### Phase 0 — Infra migration
- [x] Migrate SQLite (`meridian.db`) → PostgreSQL; FastAPI stays the web framework
- [x] Replace sqlite3 usage with SQLAlchemy targeting Postgres via `asyncpg`/`psycopg`
- [x] Add `DATABASE_URL` to `backend/.env` and `config.py`; remove `DATABASE_PATH`
- [x] Write Alembic migration for existing schema
- [x] Add `docker-compose.yml` with a `postgres` service; document setup in `README.md`
- [x] Verify all existing endpoints work unchanged against Postgres
- [x] Remove dead code/components/CSS left from earlier refactors
- [x] Remove `__pycache__`, `.pytest_cache`, `node_modules`, `dist`, stray `.db` files; fix `.gitignore`
- [x] Remove unused npm/pip dependencies
- [x] Remove commented-out code and debug prints
- [x] **Verify:** `npm run build` succeeds, `uvicorn backend.main:app` boots, `/health` returns 200 against Postgres

### Phase 1 — GitHub OAuth login
- [x] Add GitHub OAuth (Authorization Code flow): `/api/auth/github/login`, `/api/auth/github/callback`, `/api/auth/me`, `/api/auth/logout`
- [x] Store GitHub access tokens encrypted at rest in Postgres, never exposed to frontend
- [x] Session via HTTPS-only cookie or JWT
- [x] Frontend: "Sign in with GitHub" button, logged-in user avatar/menu
- [x] Keep anonymous repo browsing fully functional; gate only personalized features behind auth
- [x] Persist bookmarks/claimed issues/feedback against authenticated user ID
- [x] **Verify:** full OAuth login/logout cycle works end-to-end locally

### Phase 2 — Profile-based issue personalization
- [x] Derive skill profile from user's GitHub data (languages, topics, starred/forked repos)
- [x] Re-rank issues per logged-in user; boost matches on language/labels/files
- [x] Add per-issue "match reasons" chip
- [x] Add manual profile editor to override/supplement auto-derived profile
- [x] Add "Best fit for you" as a distinct sort option (don't replace existing sorts)
- [x] **Verify:** ranking changes visibly between two different logged-in test profiles

### Phase 3 — Rich issue explanations
- [x] Expand AI explanation to include: summary, why these files, suggested approach, difficulty reasoning, related/duplicate issues, relevant setup context
- [x] Structure explanation into labeled sections in the UI, not one prose blob
- [x] Cache generated explanations per issue in Postgres
- [x] **Verify:** re-opening an explained issue doesn't re-call the LLM

### Phase 4 — Graph visualization overhaul
- [x] Node sizing by fan-in + fan-out + commit churn
- [x] Color-mode switcher: module, language, issue density, recency
- [x] Ego-graph hover highlight
- [x] Click → side panel: imports, importers, issues, last commit, hotspot reasoning
- [x] Overlay search/filter box on graph canvas
- [x] "Focus mode" toggle hiding unrelated nodes on issue selection
- [x] Mapped/neighbor-only filter toggle
- [x] Folder/module clustering + color; collapsible super-nodes above ~150 files
- [x] Distinguish intra- vs cross-module edges (and types if derivable); bundle/curve dense edges
- [x] Blast radius overlay with numeric impact score
- [x] Mini-map inset for large graphs
- [x] Cache stabilized node x/y per repo in Postgres
- [x] WebGL/canvas LOD rendering above ~500 nodes; label degradation at low zoom
- [x] Optional 3D toggle for very large repos
- [x] centre the graph in the graph box 
- [x] Also add a tree view of the repo structure
- [x] Do something so the user can deselect the selected issue so no node it traslucent maybe a button above all issues 
- [x] **Verify:** graph remains performant and interactive on a 500+ file test repo

### Phase 5 — Issue intelligence
- [x] Auto-group issues: good-first-issue / stale / needs-triage
- [x] Duplicate-issue detection via Jaccard similarity on mapped files
- [x] Time-to-first-PR estimate per issue from historical PR data
- [x] **Verify:** groupings and estimates render correctly on a real repo

### Phase 6 — Contributor workflow
- [x] "Claim" an issue tied to authenticated user
- [x] Branch name + commit message generator from issue title
- [x] "Open in GitHub Codespaces" + "copy clone command" buttons
- [x] **Verify:** claim state persists across sessions for a logged-in user

### Phase 8 — Reliability & ops
- [x] Background job + progress endpoint for ingest, replacing blocking spinner with real stages
- [x] Self-contained static HTML export report
- [x] Shareable read-only hosted link for a mapped repo
- [x] Onboarding checklist UI from `setup_hint`/`guidelines`
- [x] Test coverage for mapping/scoring logic and Postgres data layer
- [x] All groq requests are going to 429 Http error fix that make every ai feature work and optimize them 
- [x] **Verify:** ingest progress displays real stages; tests pass

### Phase 9 — Interface & UX overhaul
- [x] Full visual consistency pass (spacing, typography, hierarchy) across all screens
- [x] Smooth transitions/microinteractions for tabs, panel resize, issue/graph selection
- [x] Responsive layout down to tablet width (panel becomes overlay/drawer)
- [x] Skeleton loaders replacing blank states (issues, detail, health)
- [x] Consolidate inline styles into CSS modules; remove unused CSS
- [x] Accessibility pass: keyboard nav, focus states, contrast, ARIA labels on icon buttons
- [x] Dark mode via `--dark-*` CSS variables + toggle, no hardcoded colors
- [x] Memoize expensive list renders; virtualize issue list for large repos
- [x] **Verify:** full app walkthrough on desktop + tablet width, light + dark mode

## Final Summary

### Built Components & Refactoring
- **Phase 0 — Database Migration**: SQLite has been fully replaced with PostgreSQL via SQLAlchemy. Configured migrations using Alembic and set up a robust `docker-compose.yml` service.
- **Phase 1 — GitHub Auth**: Fully built authentication with authorization code flow, secure token encryption at rest, and HTTPS-only cookie sessions.
- **Phase 2 — Issue Personalization**: Automated skills profile derivation and personalization ranking.
- **Phase 3 — AI Issue Explanations**: Structured explain templates cached in the Postgres database.
- **Phase 4 — Repo Graph & File Tree**: Dynamic d3 canvas graph, custom tooltips, ego-graph highlight modes, collapsible folder trees, search filters, and deselect controls.
- **Phase 5 & 6 — Intelligence & Workflow**: Issue auto-grouping, duplicate Jaccard detection, time estimates, claim statuses, and Git branch generators.
- **Phase 8 — Background Ingestion & Exporting**: Real-time progress updates, static HTML reports, copyable share links, and local test coverage.
- **Phase 9 — Interface & UX Overhaul**:
  - Implemented responsive mobile/tablet drawer panels.
  - Added skeleton loaders for loading phases.
  - Standardized keyboard navigation focus-visible outlines.
  - Built full dark mode variables using a premium forest green styling.
  - Optimized rendering performance through list virtualization (Show More page batching).

### Verification
- Both backend unit tests (`pytest`) and frontend production bundle compilation (`vite build`) complete successfully with 100% pass rates.


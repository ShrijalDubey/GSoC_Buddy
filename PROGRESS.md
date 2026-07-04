# PROGRESS

### Phase 0 — Infra migration
- [x] Migrate SQLite (`meridian.db`) → PostgreSQL; FastAPI stays the web framework
- [x] Replace sqlite3 usage with SQLAlchemy targeting Postgres via `asyncpg`/`psycopg`
- [x] Add `DATABASE_URL` to `backend/.env` and `config.py`; remove `DATABASE_PATH`
- [x] Write Alembic migration for existing schema
- [x] Add `docker-compose.yml` with a `postgres` service; document setup in `README.md`
- [ ] Verify all existing endpoints work unchanged against Postgres
- [ ] Remove dead code/components/CSS left from earlier refactors
- [ ] Remove `__pycache__`, `.pytest_cache`, `node_modules`, `dist`, stray `.db` files; fix `.gitignore`
- [ ] Remove unused npm/pip dependencies
- [ ] Remove commented-out code and debug prints
- [ ] **Verify:** `npm run build` succeeds, `uvicorn backend.main:app` boots, `/health` returns 200 against Postgres

### Phase 1 — GitHub OAuth login
- [ ] Add GitHub OAuth (Authorization Code flow): `/api/auth/github/login`, `/api/auth/github/callback`, `/api/auth/me`, `/api/auth/logout`
- [ ] Store GitHub access tokens encrypted at rest in Postgres, never exposed to frontend
- [ ] Session via HTTPS-only cookie or JWT
- [ ] Frontend: "Sign in with GitHub" button, logged-in user avatar/menu
- [ ] Keep anonymous repo browsing fully functional; gate only personalized features behind auth
- [ ] Persist bookmarks/claimed issues/feedback against authenticated user ID
- [ ] **Verify:** full OAuth login/logout cycle works end-to-end locally

### Phase 2 — Profile-based issue personalization
- [ ] Derive skill profile from user's GitHub data (languages, topics, starred/forked repos)
- [ ] Re-rank issues per logged-in user; boost matches on language/labels/files
- [ ] Add per-issue "match reasons" chip
- [ ] Add manual profile editor to override/supplement auto-derived profile
- [ ] Add "Best fit for you" as a distinct sort option (don't replace existing sorts)
- [ ] **Verify:** ranking changes visibly between two different logged-in test profiles

### Phase 3 — Rich issue explanations
- [ ] Expand AI explanation to include: summary, why these files, suggested approach, difficulty reasoning, related/duplicate issues, relevant setup context
- [ ] Structure explanation into labeled sections in the UI, not one prose blob
- [ ] Cache generated explanations per issue in Postgres
- [ ] **Verify:** re-opening an explained issue doesn't re-call the LLM

### Phase 4 — Graph visualization overhaul
- [ ] Node sizing by fan-in + fan-out + commit churn
- [ ] Color-mode switcher: module, language, issue density, recency
- [ ] Ego-graph hover highlight
- [ ] Click → side panel: imports, importers, issues, last commit, hotspot reasoning
- [ ] Overlay search/filter box on graph canvas
- [ ] "Focus mode" toggle hiding unrelated nodes on issue selection
- [ ] Mapped/neighbor-only filter toggle
- [ ] Folder/module clustering + color; collapsible super-nodes above ~150 files
- [ ] Distinguish intra- vs cross-module edges (and types if derivable); bundle/curve dense edges
- [ ] Blast radius overlay with numeric impact score
- [ ] Mini-map inset for large graphs
- [ ] Cache stabilized node x/y per repo in Postgres
- [ ] WebGL/canvas LOD rendering above ~500 nodes; label degradation at low zoom
- [ ] Optional 3D toggle for very large repos
- [ ] **Verify:** graph remains performant and interactive on a 500+ file test repo

### Phase 5 — Issue intelligence
- [ ] Auto-group issues: good-first-issue / stale / needs-triage
- [ ] Duplicate-issue detection via Jaccard similarity on mapped files
- [ ] Time-to-first-PR estimate per issue from historical PR data
- [ ] **Verify:** groupings and estimates render correctly on a real repo

### Phase 6 — Contributor workflow
- [ ] "Claim" an issue tied to authenticated user
- [ ] Branch name + commit message generator from issue title
- [ ] "Open in GitHub Codespaces" + "copy clone command" buttons
- [ ] **Verify:** claim state persists across sessions for a logged-in user

### Phase 7 — Repo comparison
- [ ] Load and compare 2+ repos side by side (health, responsiveness, issue counts)
- [ ] Bookmark/save repos per authenticated user in Postgres
- [ ] **Verify:** comparison view renders correctly for 2 distinct repos

### Phase 8 — Reliability & ops
- [ ] Background job + progress endpoint for ingest, replacing blocking spinner with real stages
- [ ] Self-contained static HTML export report
- [ ] Shareable read-only hosted link for a mapped repo
- [ ] Onboarding checklist UI from `setup_hint`/`guidelines`
- [ ] Test coverage for mapping/scoring logic and Postgres data layer
- [ ] **Verify:** ingest progress displays real stages; tests pass

### Phase 9 — Interface & UX overhaul
- [ ] Full visual consistency pass (spacing, typography, hierarchy) across all screens
- [ ] Smooth transitions/microinteractions for tabs, panel resize, issue/graph selection
- [ ] Responsive layout down to tablet width (panel becomes overlay/drawer)
- [ ] Skeleton loaders replacing blank states (issues, detail, health)
- [ ] Consolidate inline styles into CSS modules; remove unused CSS
- [ ] Accessibility pass: keyboard nav, focus states, contrast, ARIA labels on icon buttons
- [ ] Dark mode via `--dark-*` CSS variables + toggle, no hardcoded colors
- [ ] Memoize expensive list renders; virtualize issue list for large repos
- [ ] **Verify:** full app walkthrough on desktop + tablet width, light + dark mode

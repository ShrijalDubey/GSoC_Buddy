# Atlo: Additional Improvements (Security, Ranking, Reliability, Product)

This is the third guide, and it covers everything outside the two earlier ones (`IMPROVE_DIFFICULTY_SCORING.md` and `IMPROVE_FILE_MAPPING.md`). It is based on reading `config.py`, `security/*`, `main.py`, `signals.py`, `personalization.py`, `intelligence.py`, `graph_builder.py`, `clients/github.py`, `ingestion.py`, `exporter.py`, `docker-compose.yml` and `requirements.txt`. I have not run the app, so confirm each finding on your side before changing code. Items are ordered by priority.

---

## 1. Security (do these first)

| # | Finding | Where | Fix |
|---|---|---|---|
| 1 | `jwt_secret` defaults to `"jwt_fallback_secret_key_123"`. If `JWT_SECRET` is not set in production, anyone can sign a valid session cookie for any user ID. | `config.py`, `security/session.py` | Refuse to start outside development when the secret is missing or equals the default. Require a long random value (32+ bytes). |
| 2 | The session cookie holds only a signed user ID. It has no issued-at time, so a stolen cookie works forever, and logout cannot invalidate it (the 14-day `max_age` is enforced only by the browser). | `security/session.py` | Sign `user_id.issued_at`, check the age on the server, or move to server-side sessions stored in the database so logout can revoke them. |
| 3 | `secure=False` is hard-coded on the cookie. | `set_session_cookie` | Make it depend on the environment (`secure=True` in production). Keep `httponly` and `samesite`. |
| 4 | The rate limiter trusts the first value of `X-Forwarded-For`, so a client can send a fake header to avoid the limit. It also stores counters in process memory, so they reset on restart, are not shared between workers, and entries are never removed. | `security/rate_limit.py` | Trust that header only from your own proxy. Use a shared store (Redis) and expire old keys. Use stricter limits on expensive endpoints (ingest, explain, export). |
| 5 | A mock login path exists in production code: the mock OAuth flow in `main.py`, and a special case for user ID `9919` or `mock_access_token` in `personalization.py`. | `main.py`, `personalization.py` | Enable these only when an explicit `APP_ENV=development` flag is set. |
| 6 | Database credentials are hard-coded (`postgres/postgres`) in `docker-compose.yml` and the default `database_url`. | `docker-compose.yml`, `config.py` | Read them from environment variables, and do not publish port 5432 on shared machines. |
| 7 | GitHub access tokens are stored for users. Check that `encryption_key` is required (not empty by default) and that the token is never logged or returned by an endpoint. | `security/encryption.py`, `config.py` | Fail at startup if the key is missing. Add a test that no response contains the token. |
| 8 | Share links (`/api/exports/{token}`) are good (random 32-byte token, 24-hour expiry), but they are public to anyone with the link. | `exporter.py` | Let users revoke a link, show them what a link exposes, and rate limit the endpoint. |

Also add a test for the session code: tampered cookie, wrong secret, expired cookie.

---

## 2. Ranking and scoring logic

### 2.1 `signals.py`

- **Unknown location counts as safe.** If an issue has no mapped files, `compute_blast_radius` returns `0.0`, so the issue gets the full low-risk bonus (`W3 * 1.0`). Missing information should give a neutral value (for example 0.5), or the term should be left out and the weights renormalized.
- **Averaging mapping confidence penalizes precise issues.** An issue with one exact file match (1.0) scores lower than one with several weak ones, once the weak ones are averaged in. Use the best match, or a weighted top 3.
- **"Centrality" is in-degree plus out-degree** in `graph_builder.py` (`deg = in_degree + out_degree`). A file that imports many things (an entry point) looks risky even if nothing depends on it. Blast radius should reflect **dependents** (in-degree), and ideally indirect dependents too (PageRank or the number of files reachable by following imports backwards).
- **Invented numbers in exports.** `get_blast_radius_description` prints `~{centrality * 100} dependents`, which is not a real count. Use the actual number of files that import the file.
- **Assigned or claimed issues are not penalized.** First-PR confidence ignores assignees, user claims, linked PRs and maintainer response time. A rank that says "good first PR" for an issue someone else is already working on is misleading. Down-rank them unless they are stale (the app already computes `is_stale`).
- **Missing difficulty defaults to "easy"** (`issue_dict.get("difficulty", "easy")`). Use `"medium"`.
- **`compute_blast_radius` runs one SQL query per file per issue.** Load all centralities for the repo once into a dictionary.
- **`merge_rate`** is `closed_count / (pr_count + len(issues_data))`, which is not a merge rate. Use merged PRs divided by closed PRs from the Pulls API, or rename the field.
- **Sort tie-break:** `get_issues_with_mappings` orders by `difficulty ASC`, but `difficulty` is a string, so the order is alphabetical (easy, hard, medium). Order with an explicit mapping (`CASE WHEN difficulty='easy' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END`).

### 2.2 `personalization.py`

- **The boost can swamp the base score.** `total = first_pr_confidence + boost`, where the base is 0-1 and the boost can reach 0.9 (0.3 + 0.2 + 0.4), so the result can exceed 1 and the two parts are not on the same scale. Use a weighted blend (for example `0.7 * base + 0.3 * match`), and cap at 1.
- **Language preferences are crude.** Languages come from counting the user's 50 most recently updated repos by main language, not from commits, PRs or recent activity. Weight by activity and recency.
- **Language match depends on the mapping.** It looks at file extensions of mapped files, so wrong mappings give wrong language boosts. Use the repo's language breakdown too.
- **Topic matching is a substring test** against labels (`t in label`), so short topics match unrelated labels. Use exact or word-boundary matches.
- **No experience level.** A beginner and a senior developer get the same difficulty ranking. Add a setting (beginner, intermediate, advanced) that shifts the preferred difficulty, and optionally learn it from the user's merged PR history.
- **Silent fallback.** If the GitHub profile request fails, the code saves `["Python", "JavaScript"]` as the user's real languages. Save nothing and show a "couldn't read your profile" message instead.

---

## 3. Duplicate detection (`intelligence.py`)

`find_duplicate_groups` flags two issues as duplicates when their **mapped file sets** overlap (Jaccard similarity of at least 0.5). Problems:

- Two unrelated issues that both got noisy mappings to the same directory look like duplicates.
- Real duplicates with different or poor mappings are missed.
- Two different issues in the same file are not duplicates.
- The pairwise loop is O(n²), which is slow for hundreds of issues.

Better approach:
1. Compare the **text** of the issues first: TF-IDF cosine similarity on title + body (embeddings if available). Titles count double.
2. Use file overlap only as supporting evidence that raises or lowers the score.
3. Present results as "possibly related" with a similarity score, not as a verdict.
4. For large repos, shortlist candidates with an inverted index of terms, so you do not compare every pair.

---

## 4. GitHub data, speed and freshness

- **Pagination:** `list_issues` reads one page (100 issues, newest updated first). Follow the `Link` header or loop pages up to a sensible cap.
- **Sequential, blocking requests:** up to 60 file fetches run one after another with `requests`. Use a thread pool or async `httpx` with a concurrency limit (for example 8-10).
- **No retry or backoff:** add retries for 5xx and network errors, honour `Retry-After` for secondary rate limits, and cache with ETags (`If-None-Match`) so unchanged data does not count against the rate limit.
- **Branch names:** `get_file` builds a raw URL from the branch name. Branches containing `/` or special characters need URL encoding, or use the commit SHA from the tree response.
- **Full rebuild on refresh:** `ingest_repository` deletes the repository row and rebuilds everything (and cascades through files, issues, mappings, and anything tied to them). Compare the tree SHA and use `since=` for issues so only changes are processed. Confirm that user claims and feedback survive a refresh, since foreign keys use `ON DELETE CASCADE`.
- **Closed issues and merged PRs are not used at all.** They are the best source of real examples for difficulty, mapping and time estimates (see the other two guides).
- **Token handling:** the client uses `Bearer` in one place and `token` in another. Both work, but pick one.

---

## 5. Code analysis (`graph_builder.py`)

- Imports and symbols are found with regular expressions, only for Python, JavaScript/TypeScript and Go. A real parser (tree-sitter) is more accurate and adds languages. This matters because the personalization already offers Kotlin and Java, which the graph cannot analyse.
- Python imports inside functions, conditional imports, dynamic imports and `__init__.py` re-exports are likely missed. Add test repos with these patterns.
- JavaScript path aliases (`@/components/...`) are handled in some form (I saw alias logic), but confirm they follow `tsconfig.json` or `vite.config.js` `paths` instead of guessing.
- Monorepos: files with the same name in different packages (`src/index.ts`) need package-aware resolution.
- Centrality is calculated once at ingest. Add the number of dependents and a "risk" label (low, medium, high) that the UI can explain.

---

## 6. Reliability and infrastructure

- **Ingestion progress is a Python dictionary** (`ingestion_status`, keyed by URL). It is lost on restart and gives wrong answers with more than one worker. Store it in the database or Redis.
- **Background tasks:** FastAPI `BackgroundTasks` are fine for a prototype. A job queue (RQ, Celery, arq) adds retries, timeouts, progress tracking and survives restarts.
- **Slow steps in one pipeline:** fetch, graph, mapping, signals all run in sequence, so a slow LLM stage delays everything. Mark the repo usable after the fast stages, and run slower enrichment (LLM re-ranking, explanations) afterwards.
- **Tests:** there are only three test files (`test_db.py`, `test_explain.py`, `test_intelligence.py`). Nothing covers the mapper, difficulty, signals, graph builder, personalization, sessions or the GitHub client. Add tests as you change each part, using small saved JSON fixtures instead of live GitHub calls.
- **CI:** I found no `.github` folder. Add a workflow that runs `pytest`, a linter (ruff), and the frontend build on every push.
- **Dependencies:** `requirements.txt` uses `>=` everywhere, so builds can change between installs. Pin versions (a lock file or `pip-tools`). Both `requests` and `httpx` are used, so pick one for HTTP calls. `asyncpg` is listed, but I did not see it used.
- **Logging:** the logger names still say `meridian` in several files. Use one naming scheme and add a request ID to logs so a failed ingest can be traced.
- **Observability:** log how long each ingest stage takes, how many GitHub calls were made, and how many LLM calls failed. This tells you where time and quota go.

---

## 7. LLM features (`explain.py`, `repo_explain.py`)

- Cache each explanation by issue and `updated_at`, and clear the cache when mapping or difficulty rules change, because the explanation text uses those labels.
- Validate the response format and fall back cleanly if the model returns something unexpected.
- Add per-user and per-repo limits on LLM calls to control cost and abuse.
- Treat issue and repository text as untrusted input in **every** prompt, with delimiters and an instruction to ignore embedded commands. You already do this in the mapper prompt.
- Make explanations quote evidence (file names, labels, counts) from the data, so the model describes facts and does not invent them.
- Keep the explanation consistent with the labels: it should explain the stored difficulty, not argue with it.

---

## 8. Frontend and product ideas

- **Explain every ranking:** show why an issue is ranked where it is (difficulty reasons, mapping evidence, personalization boost, staleness).
- **"Ready to start" filter:** hide assigned issues, issues claimed by others, and issues with a linked open PR.
- **Contribution help:** the app already reads `CONTRIBUTING.md`, templates and the code of conduct. Show the steps (how to run the tests, branch naming, PR rules) next to the issue.
- **Repo health score:** combine response time, merge rate, recent merged PRs and open PR age, so users can choose friendly projects.
- **Outcome tracking:** let users mark "I opened a PR", "too hard", or "already fixed", and use these to tune the scores.
- **Large repos:** check graph performance near the 2,000-file limit (canvas rendering, label clutter). Offer grouping by module, and search that focuses on a node.
- **Accessibility:** keyboard navigation for the issue list and file panel, labels on icon buttons, and not relying on color alone for difficulty badges.
- **Empty and error states:** rate-limit exceeded, repo too large, private repo, and "no issues" each deserve a clear message with a next step.

---

## 9. Suggested order of work

| Step | Task | Effort |
|---|---|---|
| 1 | Security items 1-6 (secret check, cookie flags, mock login flag, rate-limit headers, env credentials) | Hours |
| 2 | Ranking fixes in section 2.1 (unknown blast radius, assigned issues, in-degree, difficulty ordering, defaults) | Hours |
| 3 | Pytest in CI, plus first tests for session, signals and mapper | 1 day |
| 4 | Personalization blend, experience level, no silent fallback | 0.5-1 day |
| 5 | Pagination, retries, parallel file fetching | 1 day |
| 6 | Move ingestion status to the database; split slow stages from fast ones | 1 day |
| 7 | Duplicate detection by text similarity | 1 day |
| 8 | Incremental refresh (tree SHA, `since`) and checks that claims and feedback survive | 1-2 days |
| 9 | Parser-based code analysis (tree-sitter) and dependents-based blast radius | 2-3 days |
| 10 | Product features: reasons in UI, "ready to start" filter, outcome tracking, health score | Ongoing |

Work through the security items before anything is exposed to real users. After that, the order above lets each change be tested before the next one builds on it, which matters most for the ranking, difficulty and mapping changes described in the other two guides.

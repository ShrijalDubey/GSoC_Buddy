# Making Atlo Handle Large Repositories

Today Atlo rejects any repo with more than `MAX_REPO_FILES` (default 2,000) files after filtering, and even for repos under that limit the analysis only covers a small slice of the code. This guide explains where large repos break in the current code and how to fix it step by step.

It is based on reading `ingestion.py`, `graph_builder.py`, `mapper.py`, `signals.py`, `clients/github.py`, `config.py`, the `/graph` and `/issues` endpoints in `main.py`, and `RepoGraph2D.jsx`. I have not run the app on large repos. Treat the numbers in section 4 as starting values and tune them with the benchmark plan in section 7.

---

## 1. What happens with a big repo today

| # | Problem | Where | Effect on a large repo |
|---|---|---|---|
| 1 | Hard limit counts **all** files, including images, docs, lockfiles and data | `ingest_repository` (`len(files) > settings.max_repo_files`) | A repo with 5,000 files but 1,500 of source code is rejected. The user gets an error and no way forward. |
| 2 | `truncated` is never checked on the Git Trees response | `get_tree` / `ingest_repository` | GitHub's recursive tree endpoint has a size cap (about 100,000 entries or 7 MB, check the current docs). Past that, the tree is cut short and the app silently works with partial data. |
| 3 | Only 60 files get their code downloaded (`MAX_CONTENT_FILES`), one request at a time, smallest first | `content_fetch_priority`, the fetch loop | For a repo with thousands of source files, the import graph is built from a tiny, biased sample. Most files have no edges and no symbols. |
| 4 | Centrality is divided by the total number of files minus one | `graph_builder.py` (`norm_factor = total_nodes - 1`) | In a large repo almost every file ends up with a centrality close to 0, so "blast radius" says everything is safe. |
| 5 | Row-by-row inserts and updates | file inserts in `ingest_repository`, edge inserts and centrality updates in `build_dependency_graph`, `/graph/positions` | Tens of thousands of separate statements. This is slow, and it holds a transaction open for a long time. |
| 6 | Go import resolution loops over **every file** for **every import** | `resolve_go_import` | O(imports x files). Becomes very slow with thousands of files. |
| 7 | The whole vocabulary is one JSON blob in `repositories.vocabulary`, and `KeywordMapper.map` rebuilds its lookup dictionary for every issue | `graph_builder.py`, `mapper.py` | With 50,000 files you get hundreds of thousands of terms. Every issue re-parses and re-indexes them. |
| 8 | `HybridMapper` loops over all file paths for each issue, lowercasing the issue text and compiling a regex per file name each time | `HybridMapper.map` | Cost grows as issues x files. |
| 9 | `/api/repos/{id}/graph` returns every node and edge in one response | `get_repo_graph_endpoint` | A graph with tens of thousands of nodes makes a huge payload, and `react-force-graph` becomes unusable well before that. |
| 10 | Only the first 100 open issues are fetched, newest updated first | `list_issues` | Big projects have thousands of open issues. The ranking only ever sees a recent, biased sample. |
| 11 | Refresh deletes the repo and rebuilds it in place | `ingest_repository` (`DELETE FROM repositories`) | The repo disappears during a long rebuild, and cascading deletes may remove user data tied to it. |
| 12 | Progress lives in an in-memory dictionary, and every step runs inside one background task | `ingestion_status`, `run_ingestion_background` | A restart loses the job. A slow stage blocks the whole pipeline. Several large ingests at once can exhaust threads and memory. |
| 13 | All stored file content is loaded into memory to build the graph | `build_dependency_graph` | Fine at 60 files. It becomes a memory problem if you raise the content limit without changing this. |

---

## 2. Target design: tiered ingestion

The idea is to do the cheap things for every repo and the expensive things only when the repo is small enough, or the user has narrowed the scope.

```
1. Scan        tree only: paths + sizes (no content)
2. Classify    count analyzable source files; check `truncated`; check repo size
3. Choose tier
     Small   -> analyze everything
     Medium  -> analyze everything, via one streamed download
     Large   -> ask the user to pick a folder/package (or auto-pick top areas)
     Huge    -> explain the limit and suggest scoping
4. Download    one streamed tarball, parse files as they arrive, keep compact data
5. Build       import graph + indexes with bulk writes
6. Publish     mark the repo usable early, run slow enrichment afterwards
```

Throughout, record **coverage** (how much of the repo was really analyzed) and show it in the UI, so the app is honest about partial results.

---

## 3. Fixes, in order

### Phase 0: Quick fixes (hours)

**0.1 Count only files that can be analyzed, and filter more**

```python
ANALYZABLE = {"Python", "JavaScript", "TypeScript", "Go"}

EXCLUDED_PATH_PARTS |= {
    "third_party", "thirdparty", "external", "pods", "testdata", "fixtures",
    "__snapshots__", "generated", "__generated__", "site-packages", ".yarn",
}
EXCLUDED_SUFFIXES = (
    ".min.js", ".map", ".lock", ".snap", "_pb2.py", ".pb.go", "-lock.json",
    ".png", ".jpg", ".svg", ".gif", ".ico", ".woff", ".woff2", ".pdf", ".zip",
)

code_files = [f for f in files if get_language_from_path(f["path"]) in ANALYZABLE]
if len(code_files) > settings.max_analyzable_files:
    raise ScopeRequired(total=len(files), code=len(code_files))
```

Keep non-code files in the tree (they are useful for the file list and setup hints), but only count and download the analyzable ones.

**0.2 Check for a truncated tree**

```python
tree = client.get_tree(owner, repo, default_branch)
if tree.get("truncated"):
    # fall back to scoped, non-recursive tree walking (section Phase 2)
    raise ScopeRequired(reason="tree_truncated")
```

**0.3 Fix centrality so it scales**

Use dependents (in-degree), and scale logarithmically against the largest value in the repo, not against the file count:

```python
import math
max_in = max(in_degree.values()) or 1
centrality = {p: math.log1p(d) / math.log1p(max_in) for p, d in in_degree.items()}
```

This keeps values meaningful (0 to 1) whether the repo has 100 files or 50,000. It also fixes the "centrality counts imports as well as dependents" problem described in the other guides.

**0.4 Build the mapping index once per repo, not once per issue**

Change the mapper interface to two steps, `prepare(vocab)` once and `map(issue)` per issue:

```python
class IssueFileMapper(ABC):
    def prepare(self, repo_vocab): ...          # build lookup dicts / index once
    def map(self, issue) -> List[Mapping]: ...  # cheap, uses the prepared index
```

In `HybridMapper`, precompute lowercase paths and compiled file-name patterns in `prepare`, and lowercase the issue text once per issue.

**0.5 Bulk writes**

Replace per-row `cursor.execute` in loops with batches of about 1,000 rows (`executemany`, or `psycopg2.extras.execute_values` if the database wrapper exposes the raw cursor; I did not read `db.py`'s connection wrapper, so check that). For centrality use one statement instead of N updates:

```sql
UPDATE files f SET centrality = v.c
FROM (VALUES %s) AS v(path, c)
WHERE f.repo_id = %s AND f.path = v.path;
```

Do the same for `/graph/positions`.

**0.6 Paginate and cap issues**

Follow the `Link` header up to a cap (for example 500). Also run one extra query for `labels=good first issue` and one for `labels=help wanted`, so newcomer-friendly issues are included even when they are not the most recently updated.

---

### Phase 1: One streamed download instead of per-file requests

Replace the "60 files, one request each" loop with a single tarball stream. The tarball endpoint (`GET /repos/{owner}/{repo}/tarball/{ref}`) redirects to GitHub's download servers, so it avoids per-file API calls.

```python
import tarfile, requests

def stream_repo_files(owner, repo, ref, wanted: set[str], token="",
                      max_file_bytes=200_000, max_total_bytes=300_000_000):
    url = f"https://api.github.com/repos/{owner}/{repo}/tarball/{ref}"
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    total = 0
    with requests.get(url, headers=headers, stream=True, timeout=(10, 120)) as r:
        r.raise_for_status()
        # "r|gz" = streaming mode: no seeking, memory stays flat
        with tarfile.open(fileobj=r.raw, mode="r|gz") as tar:
            for m in tar:
                if not m.isfile():                 # ignore symlinks, directories
                    continue
                path = m.name.split("/", 1)[1] if "/" in m.name else m.name   # strip "<owner>-<repo>-<sha>/"
                if path not in wanted or m.size > max_file_bytes:
                    continue
                total += m.size
                if total > max_total_bytes:        # hard stop for huge repos
                    break
                data = tar.extractfile(m).read()
                yield path, data.decode("utf-8", errors="replace")
```

Safety notes: the code never writes archive members to disk (it only uses their names as dictionary keys), skips anything that is not a regular file, and enforces size caps while reading.

**Parse while streaming.** For each file that arrives, immediately extract its imports, symbols, line count and a short summary (leading docstring or comment, first ~2-4 KB). Store those compact results. Do not keep or store full file content for every file:

| Store per file | Why |
|---|---|
| `size_bytes`, `loc`, `language` | Difficulty, display |
| `imports` (JSON list of raw import strings) | Rebuild edges later without re-downloading |
| `symbols` (JSON list) | Mapping vocabulary |
| `summary` (first 2-4 KB) | Mapping, LLM context, previews |
| full `content` only for small repos or on demand | Avoids large database growth |

This needs a small Alembic migration (new columns on `files`). It also fixes the file-mapping problem where symbols only existed for 60 files.

**Before downloading, check the size.** `get_repository` already returns the repo's `size` (in KB). If it is far above your limit (see section 4), do not download everything: go to scoped ingestion (Phase 2).

---

### Phase 2: Scoped ingestion for very large repos and monorepos

When a repo is too big, let the user pick a part of it instead of failing.

1. **Return the top-level structure** (folders with file counts and language breakdown) from the tree scan, with a clear message: "This repo has 38,000 source files. Choose the areas to analyze."
2. **Accept `include_paths`** on `POST /api/repos`, for example `["packages/core", "packages/cli"]`. Filter the tree, the download and the graph to those prefixes. Imports that point outside the scope become "external" and are not drawn.
3. **Detect monorepo packages** automatically and offer them as choices: workspaces in `package.json`, multiple `go.mod`, multiple `pyproject.toml`, or the usual `packages/`, `apps/`, `services/` folders.
4. **When the tree is truncated**, list only the folders the user chose, using the non-recursive tree endpoint (one level per request):

```python
def walk_tree(client, owner, repo, tree_sha, prefix, include, out):
    data = client.get_tree_shallow(owner, repo, tree_sha)      # GET .../git/trees/{sha}  (no recursive flag)
    for item in data["tree"]:
        path = f"{prefix}{item['path']}"
        if item["type"] == "tree" and any(i.startswith(path) or path.startswith(i) for i in include):
            walk_tree(client, owner, repo, item["sha"], path + "/", include, out)
        elif item["type"] == "blob" and any(path.startswith(i) for i in include):
            out.append({"path": path, "size": item.get("size", 0)})
```

5. **Optional: sparse clone.** If `git` is available on the server and network access allows it, `git clone --depth 1 --filter=blob:none --sparse` followed by `git sparse-checkout set <folders>` handles repos too big for a tarball. This adds a system dependency and disk usage, so treat it as an extra, not the default.
6. Store the chosen scope with the repo (`repositories.scope`), show it in the UI, and let users add more areas later.

---

### Phase 3: A graph build that scales

- **Index imports once.** Build dictionaries before resolving, so each import is a lookup, not a scan:

  ```python
  class ImportIndex:
      def __init__(self, paths):
          self.paths = set(paths)
          self.by_dir = defaultdict(list)            # Go: directory -> files
          for p in paths:
              self.by_dir[os.path.dirname(p)].append(p)

      def resolve_go(self, import_path: str):
          parts = import_path.split("/")
          for i in range(len(parts)):                # longest repo-relative suffix first
              d = "/".join(parts[i:])
              if d in self.by_dir:
                  return self.by_dir[d]              # Go imports are packages: link to the package's files
          return None
  ```

- **Package-level edges for Go.** A Go import points at a package (a directory), not a file. Link to all files in the package, or make the package a node.
- **Process files in chunks.** Do not load every file's content into one dictionary. With Phase 1 the imports are already stored, so the graph build only needs `path` and `imports`.
- **Use a graph library** (for example `networkx`) if you add PageRank or transitive dependents. For plain in-degree no library is needed.
- **Skip or cap huge generated files** (very long minified lines, files over `MAX_FILE_CONTENT_BYTES`).
- **Run graph build in chunks** with progress updates ("Parsed 12,000 of 31,000 files").

---

### Phase 4: Mapping at scale

- **Index in a table, not a JSON blob.** Create `vocab_terms(repo_id, term, type, path)` with an index on `(repo_id, term)`. Look terms up with SQL, or load only the terms that appear in the issue. The JSON blob can then be dropped.
- **Ignore terms that appear everywhere.** If a word occurs in more than about 2% of files (minimum 50), drop it from matching. This also removes the generic-name noise described in the file-mapping guide.
- **Cap matches per term** and keep an inverted index (`term -> files`) for the BM25 search from the mapping guide.
- **Map lazily.** For repos with thousands of issues, map only the top N issues by first-PR confidence up front, and map the rest when a user opens them. Cache each result by `(issue id, updated_at)`.
- **Move the LLM step out of the ingest path.** Mark ingestion complete after fast keyword/BM25 mapping, then run LLM re-ranking afterwards with limited concurrency.

---

### Phase 5: API and frontend for large graphs

A browser force layout struggles once there are a few thousand nodes, and the payload is a problem long before that. Return less data by default.

**Make `/api/repos/{id}/graph` take a view:**

| Request | Returns | Typical size |
|---|---|---|
| `?view=overview` (default for big repos) | One node per top-level folder or package (file count, open issues, max centrality) and edges with import counts between them | Tens to hundreds of nodes |
| `?module=src/core` | Files inside that folder, plus aggregated edges to other folders | Up to the node limit |
| `?focus_issue=123&hops=1` | Files mapped to the issue and their direct neighbors | Small |
| `?limit=1500` | The most central files plus anything needed for the selected issue | Capped |

Server-side aggregation sketch:

```python
def module_of(path, depth=2):
    return "/".join(path.split("/")[:depth]) or "root"

agg = Counter()
for e in edges:
    a, b = module_of(e["source"]), module_of(e["target"])
    if a != b:
        agg[(a, b)] += 1
```

**Frontend changes (`RepoGraph2D.jsx`):**

- Default to the overview for repos above the node limit. Clicking a folder loads its files (drill-down).
- Hide or disable the 3D mode above a node threshold (for example 1,500).
- When positions are cached, render them as fixed and skip the simulation (`cooldownTicks={0}`, or a very short cooldown), instead of running forces for 4-6 seconds every time.
- Draw labels only when zoomed in or for selected and neighboring nodes.
- Save positions in one batched request, and only for nodes that moved.
- Enable gzip (`GZipMiddleware`) for the graph and issue responses.
- Show a banner: "Showing 1,500 of 31,204 files. Analysis covers 100% of the selected folders."

---

### Phase 6: Make the ingestion job robust

1. **Build, then swap.** Create the new repository record with `status='building'`, fill it in, and switch to it when it is complete. Only then delete the old one. Users keep working with the previous data during a refresh, and a failed refresh never leaves them with nothing. Check which tables cascade from the repository row, so user claims and feedback are not lost.
2. **Store job state in the database**, not in `ingestion_status`. A table such as `ingest_jobs(id, repo_url, stage, progress, error, stats, started_at, finished_at)` survives restarts and works with several workers.
3. **Limit concurrency.** Allow only a few heavy ingests at a time (for example 2), queue the rest, and cap per user or IP. A job queue (RQ, Celery or arq) also gives retries and timeouts.
4. **Timeouts and cancellation.** Put a time limit on each stage, check a cancel flag between steps, and report a clear failure reason.
5. **Publish early.** After the tree scan and issues are saved, mark the repo "partial-ready" so the issue list works. Add the graph and mapping when they finish, with progress shown in the UI.
6. **Record coverage in `stats`:** total files, analyzable files, parsed files, skipped files by reason (too large, excluded, over limit), whether the tree was truncated, and which scope was used. The UI banner reads from this.
7. **Respect GitHub rate limits.** Require `GITHUB_TOKEN` for large repos, back off on 403/429, and read the `X-RateLimit-Remaining` header before starting a big job, so you can tell the user "not enough API quota right now" up front.

---

## 4. Suggested tiers and settings (starting values)

Use the count of **analyzable source files** after filtering, plus the repo size from the API.

| Tier | Condition | Strategy |
|---|---|---|
| Small | up to ~3,000 source files | Full analysis, tarball stream, store summaries (and content if you wish) |
| Medium | ~3,000 to ~25,000 source files, tree not truncated, repo size under the download limit | Full analysis via tarball stream, summaries only, overview graph by default |
| Large | above ~25,000 source files, **or** truncated tree, **or** repo size above the download limit | Ask the user to choose folders; analyze only the scope |
| Too big | Even a single chosen folder exceeds the limits | Explain, and suggest a narrower folder |

| Setting | Suggested starting value |
|---|---|
| `MAX_ANALYZABLE_FILES` | 25,000 (replaces `MAX_REPO_FILES` for the hard limit) |
| `MAX_FILE_CONTENT_BYTES` | 200,000 |
| `MAX_TOTAL_DOWNLOAD_MB` | 300 |
| `MAX_STORED_SUMMARY_BYTES` | 4,000 per file |
| `MAX_ISSUES` | 500 (plus the two label queries) |
| `GRAPH_NODE_LIMIT` | 1,500 |
| `MAX_CONCURRENT_INGESTS` | 2 |

These numbers are guesses. Replace them with measurements from the next section.

---

## 5. New database fields (Alembic migration)

```python
# files
size_bytes = Column(Integer)
loc        = Column(Integer)
imports    = Column(Text)      # JSON list of raw import strings
symbols    = Column(Text)      # JSON list
summary    = Column(Text)      # first 2-4 KB
parsed     = Column(Boolean, default=False)   # was this file's content analyzed?

# repositories
scope      = Column(Text)      # JSON list of included path prefixes
status     = Column(String(20))  # building | ready | failed
stats      = Column(Text)      # JSON coverage and timing stats

# new tables
# vocab_terms(repo_id, term, type, path)   index on (repo_id, term)
# ingest_jobs(id, repo_url, stage, progress, error, stats, started_at, finished_at)
```

---

## 6. Tests to add

- A tree response with `truncated: true` leads to scope selection, not a silent partial result.
- A repo with many non-code files but few source files is accepted.
- Tar streaming: a file over the size limit is skipped, a symlink is ignored, and reading stops at `max_total_bytes`.
- A path-traversal-looking name in the archive (`../../etc/passwd`) is never used to write anything.
- Centrality stays between 0 and 1 and is not close to 0 for every file in a large synthetic graph.
- Go import resolution on a synthetic repo with thousands of packages finishes within a time limit.
- Mapping 500 issues against a 20,000-file synthetic repo finishes within a time limit (checks that the index is built once).
- `include_paths` limits the files, edges and mappings to the chosen folders.
- A failed refresh leaves the previous data intact (build-then-swap).

Use generated synthetic repos and small saved GitHub response fixtures, so tests do not call GitHub.

---

## 7. Benchmark plan

Pick four public repos of increasing size: a small one, a medium single-package one, a large single-package one, and a monorepo. For each, record at every stage (scan, download, parse, graph, mapping, signals):

- Time taken
- Peak memory (for example with `tracemalloc` or `/usr/bin/time -v`)
- Number of GitHub requests and rate-limit quota used
- Rows written and database size
- Graph payload size (bytes, gzipped and not) and time to first render in the browser

Set your own targets from those numbers (for example "medium repo ready in under N minutes"), then check each change against them. Do this **before** Phase 1 to get a baseline, and again after each phase.

---

## 8. Order of work

| Step | Task | Effort |
|---|---|---|
| 1 | Baseline benchmark on the four repos | 0.5 day |
| 2 | Phase 0: analyzable-file count and filters, truncated check, centrality fix, index built once, bulk writes, issue pagination | 1 day |
| 3 | Phase 1: tarball streaming, parse while streaming, new `files` columns | 1-2 days |
| 4 | Phase 3: indexed import resolution, chunked graph build | 1 day |
| 5 | Phase 5: graph views (overview, module, focus), frontend limits, gzip | 2 days |
| 6 | Phase 6: build-then-swap, job table, concurrency limit, coverage stats and banner | 2 days |
| 7 | Phase 2: scoped ingestion, monorepo detection, scope picker UI | 2-3 days |
| 8 | Phase 4: vocabulary table, lazy and background mapping | 1-2 days |
| 9 | Re-run benchmarks, tune the settings in section 4 | 0.5 day |

Steps 2 and 3 make the biggest difference. After them most medium-sized repos should work, and steps 5-7 are what make truly large repos usable. Whatever the final limits are, always tell the user what was and was not analyzed, so a partial result is never mistaken for a complete one.

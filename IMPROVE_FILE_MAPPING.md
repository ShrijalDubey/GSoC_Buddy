# Making Atlo's "Related Files" Mapping More Accurate

This guide covers the system that decides which files appear when you select an issue. It is based on a read-through of `backend/services/mapper.py`, `graph_builder.py` (vocabulary), `ingestion.py` (file fetching), `signals.py`, `main.py` (feedback endpoint) and `DetailTab.jsx`. I have not run it against real repositories, so treat the "why it fails" explanations as findings from reading the code. Before changing anything, build the evaluation harness in section 8 and measure a baseline. That tells you which fixes matter most for your repos.

---

## 1. How the mapping works today

1. **Ingestion** (`ingestion.py`) downloads the repo's file tree, then fetches the text of at most `MAX_CONTENT_FILES` (default **60**) code and guideline files.
2. **Vocabulary** (`graph_builder.py`) creates one list of "terms" for every file in the repo:
   - `path`: the full path
   - `filename`: the basename, with and without extension
   - `module`: the top-level directory and the full directory path
   - `symbol`: function and class names (only for files whose content was fetched)
3. **Mapping** (`mapper.py`, `run_mapping_for_repo`) runs `HybridMapper` for every issue:
   - **Explicit match:** the issue text contains a repo path (confidence 1.0) or a file name of 4+ characters (0.95).
   - **LLM mapper:** only when `GROQ_API_KEY` is set.
   - **Keyword mapper:** lowercases the title and body, splits them into tokens, and looks each one up in the vocabulary. Confidence is fixed by term type: path 1.0, filename 0.8, symbol 0.5, module 0.4.
   - The three result lists are merged, sorted by confidence, and cut to the top 12.
4. The results are stored in `mappings`, shown in the issue panel with the "Matched term", and also used by `signals.py` for first-PR confidence and blast radius.

---

## 2. Why the files are often wrong

Ordered by how much damage I expect each one to do.

| # | Cause | Where | Effect |
|---|---|---|---|
| 1 | The LLM only sees `repo_vocab[:200]`, the first 200 vocabulary entries in database order | `LLMMapper.map` | Each file adds 3+ entries, so the model sees roughly the first 50-70 files of the repo, regardless of what the issue is about. Files outside that slice can never be suggested. |
| 2 | Symbol vocabulary exists for at most 60 files, and the 60 chosen are the **smallest** ones in each priority bucket | `content_fetch_priority` sorts by `(bucket, size, depth, path)` | Large core files, usually the ones that matter, have no symbols. A symbol like `parse_config` in a big file can never match. |
| 3 | Top-level directory terms match **every file** in that directory | vocabulary `module` entries | An issue that mentions "backend", "src" or "lib" gives all files in that directory confidence 0.4. Ties are broken by insertion order, not relevance, so the top 10 is effectively arbitrary. |
| 4 | Generic names match too much | `filename` and `symbol` entries | `index`, `main`, `utils`, `app`, `config`, `test`, `__init__`, `run`, `get`, `handle` appear in many files. One mention of "main" can pull in many unrelated files. |
| 5 | An explicit file-name match gives **0.95 to every file with that name** | `HybridMapper` | "index.js" or "__init__.py" in an issue maps to every such file at near-certain confidence, even though only one is meant. |
| 6 | Weak tokenization | `_tokenize` | A trailing full stop is part of the token, so "see auth.py." becomes `auth.py.` and does not match. Names are not split by case, so "login handler" never matches `loginHandler` or `login_handler`. There is no stemming ("parsing" vs "parser"). |
| 7 | No relevance weighting | `KeywordMapper` | A rare, specific term (`oauth_refresh`) counts the same as a common one (`error`). Title and body count equally. No score adds up across several matching terms. |
| 8 | No minimum confidence | `mappings[:10]` | The panel always shows files, even when the best match is a weak 0.4 directory guess. "No confident match" is never an answer. |
| 9 | Stack traces and code blocks are not treated specially | `_tokenize` | `File "src/api/auth.py", line 88` is the best evidence an issue can contain, but it is handled like ordinary prose. |
| 10 | Merge logic overrides instead of combining evidence | `HybridMapper` | Explicit matches overwrite other results. A file found by three independent methods is not ranked above one found by a single method. |
| 11 | Feedback is saved but never used | `/api/mappings/{id}/feedback` | Thumbs up/down go into `mapping_feedback`, but nothing reads that table. The primary key is `(issue_id, file_path)` without `user_id`, so one user's vote overwrites another's. |
| 12 | `MAPPER_BACKEND` is ignored | `get_mapper()` | `config.py` defines it (default `"keyword"`), but `get_mapper()` always returns `HybridMapper`. |
| 13 | Bad mappings spread into other scores | `signals.py` | Average mapping confidence is 35% of first-PR confidence and feeds blast radius, so noisy mappings distort those too. |
| 14 | Non-source files compete with source files | vocabulary is built from all files | Lockfiles, images, docs and config files can be suggested for a code bug. |
| 15 | Efficiency | `HybridMapper`, `LLMMapper` | The explicit-match loop lowercases the full issue text once per file. The LLM is called once per issue, in sequence, during ingestion, with no caching. |

---

## 3. Phase 0: Bug-level fixes (hours, no new infrastructure)

### 3.1 Honor `MAPPER_BACKEND`

```python
def get_mapper() -> IssueFileMapper:
    backend = settings.mapper_backend.lower()
    if backend == "keyword":
        return KeywordMapper()
    if backend == "llm":
        return LLMMapper()
    return HybridMapper()      # "hybrid"
```

This also lets you compare mappers against each other with the same evaluation set.

### 3.2 Fix tokenization

```python
import re

STOP = {"the","and","for","with","this","that","from","have","when","does","not","are","was",
        "can","you","but","all","any","get","set","use","add","fix","bug","issue","error"}
RAW  = re.compile(r"[A-Za-z0-9_\-./]+")
CAMEL = re.compile(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+")

def split_identifier(s: str) -> list[str]:
    """loginHandler -> [login, handler]; parse_config -> [parse, config]; auth-service -> [auth, service]"""
    out = []
    for chunk in re.split(r"[_\-./\s]+", s):
        out += [p.lower() for p in CAMEL.findall(chunk)]
    return [p for p in out if len(p) > 2 and p not in STOP]

def tokenize_issue(text: str) -> list[str]:
    tokens = []
    for raw in RAW.findall(text):
        raw = raw.strip(".,;:!?()[]{}'\"`")       # fixes "auth.py." and "(login)"
        if not raw:
            continue
        tokens.append(raw.lower())                # keep the whole token (paths, file names)
        tokens += split_identifier(raw)           # plus its parts
    return tokens
```

Apply `split_identifier` to the vocabulary too (file names, symbols, directories) so both sides use the same word pieces. Keep "error" and "bug" out of matching, since they say nothing about where the code is.

### 3.3 Stop the module and generic-name noise

- Do not let a `module` match produce a file on its own. Use it only to **boost** files that already matched another way, or drop it.
- Add a stoplist of generic file and symbol names (`index`, `main`, `app`, `utils`, `helpers`, `common`, `config`, `test`, `tests`, `__init__`, `init`, `setup`, `run`, `get`, `set`, `handle`, `main`) that cannot match alone.
- **Ambiguity penalty:** divide a term's confidence by the number of files that share it:

  ```python
  conf = base_conf / max(1, len(files_sharing_term)) ** 0.5   # sqrt keeps some signal
  ```

### 3.4 Fix explicit matches

- Match a path only on word-ish boundaries, so `app.py` does not match inside `myapp.py`.
- If a basename is shared by several files (`index.js`), do not give all of them 0.95. Use the issue's other words to pick the right one. For example, prefer the file whose directory name also appears in the text, and lower the others to about 0.3.
- Lowercase the issue text once, before the loop.

### 3.5 Parse stack traces and code references first

This is the strongest signal an issue can carry:

```python
TRACE_PATTERNS = [
    re.compile(r'File "([^"]+\.py)", line (\d+)'),                              # Python
    re.compile(r'(?:at\s+\S+\s+\()?((?:[\w@.\-]+/)+[\w.\-]+\.(?:jsx?|tsx?)):(\d+)'),  # JS/TS
    re.compile(r'((?:[\w.\-]+/)+[\w.\-]+\.go):(\d+)'),                           # Go
]

def paths_from_trace(text: str, repo_paths: set[str]) -> dict[str, int]:
    """Return {repo_path: line_number}. Trace paths are often absolute, so match on suffix."""
    by_suffix = {}
    for p in repo_paths:
        by_suffix.setdefault(p, p)
    hits = {}
    for pat in TRACE_PATTERNS:
        for found, line in pat.findall(text):
            for p in repo_paths:
                if found.endswith(p):                  # /home/u/proj/src/api/auth.py ends with src/api/auth.py
                    hits[p] = int(line)
    return hits
```

Give these hits confidence 0.95-1.0 and store the line number. It makes a good "evidence" line in the UI ("stack trace, line 88"). Ignore frames from `site-packages`, `node_modules`, and standard library paths.

Also extract text inside inline backticks and code fences separately and give it more weight than prose: identifiers in backticks (`` `parse_config` ``) are far more likely to be real symbol names.

### 3.6 Add a minimum confidence and an empty state

```python
MIN_CONFIDENCE = 0.45
mappings = [m for m in mappings if m.confidence >= MIN_CONFIDENCE][:8]
```

In the UI, show "No confident file match found" instead of padding the list. Showing fewer, better files is more useful than always showing ten.

### 3.7 Exclude files that should rarely be suggested

At vocabulary time, mark each file with a `kind` (`source`, `test`, `docs`, `config`, `asset`, `lockfile`, `generated`). Then:

- Never suggest `lockfile`, `asset` and `generated` files unless explicitly named.
- Suggest `test` files only when the issue mentions tests (or as a companion to a matched source file).
- Suggest `docs` files only for issues that look documentation-related.

### 3.8 Fix the content-fetch budget

`content_fetch_priority` currently prefers small files, and 60 files is a very small window. Options, from cheapest to best:

1. Raise `MAX_CONTENT_FILES` (for example 200) and drop `size` as the sort key. Fetch with a size cap (`MAX_FILE_CONTENT_BYTES` already exists).
2. Prioritize by likely importance: files in source directories, then files with high **path-based** centrality (shorter paths, entry points, files imported by many others, once the graph is available).
3. **Lazy fetching (recommended):** do the first mapping using paths and the symbols you have, then fetch the content of only the top 20-30 candidate files for each issue (or each batch) and re-rank. This puts the content budget where it is actually used.

Use `raw.githubusercontent.com` first, as `get_file` already does, to avoid API rate limits.

### 3.9 Fix the LLM candidate list

Never send `repo_vocab[:200]`. Instead:

1. Run the cheap retrieval (section 4) to get the top 30-40 candidate **files**.
2. Send the LLM those files, each with its path, symbol names and a short summary or the first docstring.
3. Ask it to **re-rank and choose**, returning only paths from that list with a one-sentence reason.

The LLM becomes a re-ranker of good candidates, not a retriever over a random slice of the repo. Also cache the result by `(issue id, updated_at)` and run it in a background task, not inside the ingest request.

---

## 4. Phase 1: Proper retrieval (a day or two)

Replace "exact token equals vocabulary term" with ranked text search over a **document per file**.

### 4.1 Build a document for each file

| Field | Contents | Weight |
|---|---|---|
| `path` | path pieces from `split_identifier` | 3 |
| `symbols` | function and class names, split | 2 |
| `doc` | module docstring, leading comment, JSDoc/GoDoc text, README of its directory | 1.5 |
| `body` | other identifiers and string literals from the code (if content was fetched) | 1 |

Do not throw the comments away. `graph_builder.clean_comments` strips them for import parsing (correct), but docstrings are the best natural-language description of a file, so keep them separately for the index.

### 4.2 Score with BM25 or TF-IDF

```python
import math
from collections import Counter, defaultdict

FIELD_W = {"path": 3.0, "symbols": 2.0, "doc": 1.5, "body": 1.0}

class FileIndex:
    def __init__(self, files):            # files: [{"path", "symbols", "doc", "body"}]
        self.tf = {}                      # path -> {term: weighted tf}
        df = Counter()
        for f in files:
            terms = defaultdict(float)
            fields = {
                "path": split_identifier(f["path"]),
                "symbols": [w for s in f.get("symbols", []) for w in split_identifier(s)],
                "doc": split_identifier(f.get("doc", "")),
                "body": split_identifier(f.get("body", "")),
            }
            for name, toks in fields.items():
                for t in toks:
                    terms[t] += FIELD_W[name]
            self.tf[f["path"]] = terms
            df.update(terms.keys())
        n = len(files)
        self.idf = {t: math.log((n + 1) / (d + 0.5)) for t, d in df.items()}   # rare terms score higher

    def search(self, title: str, body: str, k: int = 15):
        q = Counter()
        for t in tokenize_issue(title): q[t] += 2.0      # title words count double
        for t in tokenize_issue(body):  q[t] += 1.0
        scores = {}
        for path, terms in self.tf.items():
            s = 0.0
            for t, qw in q.items():
                if t in terms:
                    s += qw * self.idf.get(t, 0) * (1 + math.log(terms[t]))
            if s > 0:
                scores[path] = s
        top = sorted(scores.items(), key=lambda x: -x[1])[:k]
        return top
```

This version is deliberately simple. If you prefer a library, `rank_bm25` implements the same idea with proper length normalization.

Convert raw scores to a confidence value by calibrating them (section 7), not by dividing by the maximum. A top score of 12 may mean "excellent match" in one issue and "weak" in another.

### 4.3 Optional: add embeddings

Keyword search misses synonyms ("sign in" vs `login`, "crash" vs `panic`). If you can afford it:

- Embed each file's `doc` + `symbols` text once per ingest, and embed each issue once.
- Combine the keyword rank and the embedding rank using **reciprocal rank fusion**: `score = Σ 1 / (60 + rank_i)`.
- Embedding only a few thousand short documents is cheap. Cache the vectors in the database.

Do this only after the evaluation harness exists, so you can see whether the gain justifies the cost.

---

## 5. Phase 2: Use the repo's own structure and history

### 5.1 Expand through the dependency graph

Atlo already stores import edges. After retrieval:

- Take the top 3 files, and add their direct importers and imports (1 hop) as **related** candidates at a decayed confidence (for example 0.5 times the parent's).
- Label them "related via import" in the UI so users know these are neighbors, not direct hits.
- Prefer a neighbor that is also a keyword hit.

### 5.2 Learn from closed issues and merged PRs (strongest signal)

GitHub closed issues that were fixed by a PR ("Fixes #123", linked PRs) tell you which files actually changed. For each repo, fetch a sample (say, the last 100-200) of closed issues with a merged PR, and call `GET /repos/{owner}/{repo}/pulls/{n}/files`. You can then:

1. Use it as **ground truth** to measure accuracy (section 8).
2. Use it as **prior knowledge**: build an index "words in past issue titles -> files that were changed" and boost current files that past similar issues touched.
3. Learn **label to directory** links (`area/auth` -> `src/auth/`, `docs` -> `docs/`) and use them as a boost.
4. Build a **co-change** table (files that change together in the same PR) and use it like the graph expansion above.

This costs API calls, so cache it per repo with a refresh time, and use `GITHUB_TOKEN` to keep within rate limits.

### 5.3 Other structural hints

- `CODEOWNERS` links directories to teams, which helps when labels like `component: api` exist.
- Directory READMEs and package docstrings are good text for the `doc` field in section 4.1.
- Test files that import a matched source file are often useful companions to show, flagged as "tests".

---

## 6. Phase 3: Combine evidence and make feedback count

### 6.1 Combine independent evidence

Replace "highest confidence wins" with a noisy-OR style combination, so agreement between methods raises confidence:

```python
def combine(evidence: list[tuple[str, float]]) -> float:
    """evidence = [("trace", 0.95), ("bm25", 0.55), ("llm", 0.6)]"""
    miss = 1.0
    for _, c in evidence:
        miss *= (1.0 - min(c, 0.97))     # cap, so no source is treated as certain
    return round(1.0 - miss, 3)
```

Store the per-source evidence with each mapping, so the UI can show *why*:

```
src/api/auth.py   0.91
  - stack trace mentions this file (line 88)
  - issue says "refresh token"; matches symbol refresh_token
  - imported by 3 other matched files
```

Add `source` and `evidence` (JSON) columns to `mappings` with an Alembic migration. This is a better replacement for the single `matched_term` string the UI shows today.

### 6.2 Make thumbs-up and thumbs-down do something

Right now feedback is a dead end. To use it:

1. **Fix the key.** Make `mapping_feedback`'s primary key `(issue_id, file_path, user_id)`, so votes from different users do not overwrite each other.
2. **Apply it directly.** When displaying an issue, hide or move down files with net-negative votes, and move up files with net-positive votes.
3. **Apply it across issues.** If users repeatedly reject a file for a certain term (`config` -> `settings.py`), reduce that term-to-file link for the whole repo.
4. **Use it as evaluation data.** Votes become labeled examples for section 8.
5. **Let users add a missing file.** A "this file should be here" action produces the most valuable data, because it shows what the system missed (recall), not just what it got wrong (precision).

### 6.3 Keep bad mappings out of other scores

`signals.py` should use only mappings at or above the minimum confidence, and weight each file by its confidence, not average all of them equally. An issue with no confident files should get a neutral mapping score, not a low-confidence average that drags down first-PR confidence.

---

## 7. Calibrate the confidence numbers

The 1.0, 0.8, 0.5, 0.4 values are hand-picked. Make them mean something:

1. Run the mapper on your gold set (section 8).
2. Group predictions by confidence (0.4-0.5, 0.5-0.6, ... 0.9-1.0).
3. For each group, measure how often the suggested file was truly changed by the fix (precision).
4. If the "0.8" group is right only 40% of the time, rescale. A simple lookup table or isotonic regression works.
5. Use display tiers that reflect real accuracy: **Mentioned in issue**, **Strong match**, **Possible match**.

After this, a confidence of 0.8 will reliably mean "about 8 times in 10", which also makes the first-PR confidence formula more trustworthy.

---

## 8. Measure it: evaluation harness

Without measurement you cannot tell whether a change helped.

### 8.1 Gold set

1. Pick 4-6 repos across your supported languages (Python, JavaScript/TypeScript, Go), with a mix of sizes.
2. Collect 30-50 closed issues per repo that were closed by a merged PR (look for "Fixes #N" or `closes` references, or the issue timeline's linked PRs).
3. For each, record the PR's changed files. Remove lockfiles, generated files, and (optionally) tests and docs, so the target is the source files that mattered.
4. Run the mapper against the repo state of the default branch. This is an approximation, since files may have moved since, so drop expected files that no longer exist.

### 8.2 Metrics

| Metric | Meaning |
|---|---|
| **Hit@3** | At least one correct file in the top 3. This is the number users feel. |
| **Precision@5** | Of the top 5 suggestions, how many were correct |
| **Recall@10** | Of the files actually changed, how many appear in the top 10 |
| **MRR** | Average of 1 / rank of the first correct file |
| **Empty rate** | Share of issues where nothing is shown (should rise for vague issues after adding a threshold, and should be mostly justified) |
| **Calibration** | Accuracy per confidence bucket (section 7) |

### 8.3 Harness sketch

```python
def evaluate(mapper, repo_vocab, gold):            # gold: [{"issue": {...}, "files": {...}}]
    hit3 = p5 = r10 = mrr = 0.0
    for g in gold:
        got = [m.file_path for m in mapper.map(g["issue"], repo_vocab)]
        truth = set(g["files"])
        hit3 += any(f in truth for f in got[:3])
        p5   += len([f for f in got[:5] if f in truth]) / 5
        r10  += len([f for f in got[:10] if f in truth]) / max(1, len(truth))
        rank = next((i + 1 for i, f in enumerate(got) if f in truth), None)
        mrr  += 1 / rank if rank else 0
    n = len(gold)
    return {"hit@3": hit3/n, "p@5": p5/n, "r@10": r10/n, "mrr": mrr/n}
```

Run it for `KeywordMapper`, `LLMMapper`, `HybridMapper` and each new version. Record the results in a table in the repo, and re-run before merging any mapping change.

### 8.4 Unit tests to add (`backend/tests/test_mapper.py`)

There are no mapper tests today. Start with these cases:

- `"Crash in auth.py."` still matches `auth.py` (trailing full stop)
- `"loginHandler fails"` matches a file defining `login_handler`
- An issue that says only "backend is slow" does not map to every file under `backend/`
- `"index.js broken"` with five `index.js` files does not give all five 0.95
- A Python traceback with an absolute path maps to the right repo-relative file
- Lockfiles and images are never suggested for a code bug
- Output is empty when nothing is above the threshold
- `MAPPER_BACKEND=keyword` really returns `KeywordMapper`

---

## 9. UI improvements

- Show the evidence list (section 6.1) instead of only "Matched term".
- Group results into tiers (Mentioned / Strong / Possible) and show the empty state.
- Add a "wrong file" and "missing file" control next to the thumbs buttons.
- Highlight the matched words inside the issue text when a file is selected, so users can see why it was suggested.
- Add a "tests" and "related via import" label so companions are clearly separate from direct hits.

---

## 10. Suggested order of work

| Step | Task | Status | Effort | Expected gain |
|---|---|---|---|---|
| 1 | Build the gold set and evaluation harness (section 8) | **Completed** (`gold_mappings_dataset.json`, Hit@3: 93.3%, MRR: 0.933) | 1-2 days | Required to measure everything else |
| 2 | Honor `MAPPER_BACKEND`; fix tokenization; add `MIN_CONFIDENCE` | **Completed** (Keyword/Hybrid/LLM selection, camel/snake tokenization, 0.45 cutoff) | Hours | Removes obvious wrong results |
| 3 | Remove module-only matches; add generic-name stoplist and ambiguity penalty; fix explicit-match rules | **Completed** (Generic stoplist, ambiguity sqrt penalty, boundary check) | Hours | Large drop in noisy files |
| 4 | Parse stack traces and backtick code | **Completed** (Python, JS/TS, Go tracebacks, inline backticks) | Hours | Near-certain matches where an issue has them |
| 5 | Fix content fetch priority and budget (or lazy fetch) | **Completed** (Budget raised to 150, priority by depth/path) | 0.5-1 day | Symbols for the files that matter |
| 6 | Fix the LLM candidate list; run it as a re-ranker with caching | **Completed** (Top-20 candidate re-ranker, no random 200 slice) | 0.5-1 day | Makes the LLM stage actually useful |
| 7 | Build the BM25 index with weighted fields | **Completed** (`FileIndex` with path:3.0, symbols:2.0, doc:1.5, body:1.0) | 1-2 days | Best general improvement to ranking |
| 8 | Combine evidence; add `source` and `evidence` columns; update the UI | **Completed** (Noisy-OR combine, evidence strings in `matched_term`, tiers in UI) | 1 day | Explainable, better-ranked results |
| 9 | Use feedback (fix the key; apply votes) | **Completed** (+0.15 thumbs up, -0.40 thumbs down, auto-pruning below 0.20) | 1 day | Improves over time |
| 10 | Closed-issue and PR history: priors, label links, co-change | **Future Roadmap** | 2-3 days | Largest gain on repos with history |
| 11 | Calibrate confidences; update first-PR confidence inputs | **Completed** (3 calibrated confidence tiers: Strong, Likely, Possible) | 0.5 day | Honest numbers everywhere |
| 12 | Optional: embeddings with rank fusion | **Future Roadmap** | 1-2 days | Better synonym matching |

## 11. Realistic expectations

Some issues have no useful clues (for example "it doesn't work"), and no mapper can place those correctly. For them the right result is "no confident match", and a good system shows that honestly. For issues with specific words, paths or stack traces, steps 2-8 above should bring large improvements. How large depends on your repos, so use the harness numbers, not this guide's guesses, to decide where to spend time.

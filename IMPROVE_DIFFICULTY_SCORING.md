# Making Atlo's Issue Difficulty Scoring Better and More Accurate

This guide is based on the current code in `backend/services/difficulty.py`, `ingestion.py`, `signals.py`, `intelligence.py` and `clients/github.py`. It is ordered from quick wins to bigger upgrades. Do the phases in order. Each one is useful on its own.

---

## 1. Where things stand today

`score_issue(labels, body, comment_count, created_at)` returns `easy`, `medium` or `hard`.

1. If any label is in `EASY_LABELS`, the issue is `easy` right away.
2. Otherwise it adds points: body < 150 chars (+1), body > 1500 chars (+3), 2 points per comment, issue older than 180 days (+1).
3. 0-3 points is `easy`, 4-7 is `medium`, 8+ is `hard`.

### Problems to fix

| # | Problem | Why it hurts accuracy |
|---|---|---|
| 1 | Comments are worth 2 points each with no cap | 4 comments alone make an issue "hard", even if the discussion was just "+1" replies |
| 2 | A short body adds a point | A one-line "fix typo in README" scores harder than a well-written one |
| 3 | Age adds a point | An old issue is not harder to fix, only more likely abandoned. That belongs to staleness, which already exists |
| 4 | Only easy labels are recognised | Labels like `hard`, `complex`, `breaking-change`, `performance` are ignored |
| 5 | The title is never read | "Fix typo in docs" and "Rewrite scheduler to remove race condition" can score the same |
| 6 | No code-level signal | The number of files, modules and how central they are is ignored, even though Atlo already computes it |
| 7 | Difficulty is computed during ingestion, before file mapping and the dependency graph exist | The scorer cannot use file information even if you wanted it to |
| 8 | Thresholds (3 and 7) and weights are guesses | Nothing has been checked against real outcomes |
| 9 | The result is only a label | Users cannot see why an issue is "hard", and you cannot debug it |
| 10 | Inconsistent defaults | `db.py` defaults to `'easy'` and `signals.py` falls back to `"easy"`, while `intelligence.py` falls back to `"medium"` |
| 11 | Only the first 100 issues are fetched | `list_issues` reads one page, so large repos are only partly scored |

---

## 2. Phase 0: Quick fixes (no new API calls, about 1-2 hours)

### 2.1 Add a "hard" label override and label modifiers

```python
EASY_LABELS = {
    "good first issue", "good-first-issue", "easy", "beginner", "beginner-friendly",
    "first-timers-only", "low-hanging-fruit", "starter", "newbie", "up-for-grabs",
}
HARD_LABELS = {
    "hard", "difficult", "complex", "advanced", "breaking change", "breaking-change",
    "architecture", "rfc", "design", "needs design", "security", "performance",
    "concurrency", "refactor", "epic",
}
# Labels that usually mean a small, contained change
LIGHT_LABELS = {"documentation", "docs", "typo", "cleanup", "chore", "style"}
```

- Easy label wins, as today.
- Hard label adds a large amount (for example +6), or force `hard` if you want the maintainer's tag to be final.
- Light labels subtract about 2 points.

If an issue has both easy and hard labels, trust the easy one but log it as a conflict for review.

### 2.2 Cap and soften the comment signal

```python
comment_points = min(comment_count, 8) * 0.5   # max +4 instead of unlimited
```

Better still, count only unique commenters. That needs the comments API, so it is Phase 2.

### 2.3 Stop treating a short body as "harder"

A short body means the issue is unclear, not difficult. Keep it as a separate flag. `intelligence.py` already moves very short issues to `needs-triage`, so reuse that:

```python
is_unclear = len((body or "").strip()) < 150    # store as a flag, not as difficulty
```

Only add points for a very long body, for example > 2500 characters (+1).

### 2.4 Remove age from difficulty

Staleness is already computed in `signals.py` (`compute_staleness`, 60 days) and `intelligence.py` (90 days). Remove the 180-day rule from difficulty so one concept is not counted twice. It also fixes the problem that difficulty is a snapshot taken at ingest time and never refreshed.

### 2.5 Read the title and body for keywords

```python
HARD_KEYWORDS = [
    "race condition", "deadlock", "memory leak", "concurrency", "thread safe",
    "performance regression", "architecture", "rewrite", "migrate", "migration",
    "breaking change", "cve", "vulnerability", "segfault", "refactor",
    "backwards compat", "design doc",
]
EASY_KEYWORDS = [
    "typo", "spelling", "readme", "documentation", "docs", "rename", "comment",
    "log message", "error message", "wording", "link", "broken link",
]
```

Use word-boundary regex, not plain `in`. Otherwise "link" matches "linker" and "docs" matches "dockside".

- Title matches count about double what body matches count.
- Cap the keyword contribution (for example -2 for easy words, +3 for hard words) so keywords cannot dominate.

### 2.6 Return reasons, not just a label

Change the return type so the UI and the LLM explainer can use it:

```python
@dataclass
class DifficultyResult:
    level: str            # "easy" | "medium" | "hard"
    score: float
    reasons: list[str]    # e.g. ["label: good first issue"], ["keyword: race condition (+3)"]
    confidence: float     # 0..1, see section 6
```

### 2.7 Pull constants into one config block and fix defaults

Put weights and thresholds at the top of the file (or in `config.py`) so they can be tuned in one place. Make the default `medium` everywhere, since `easy` as an unknown fallback makes unscored issues look beginner-friendly.

### 2.8 Paginate issue fetching

In `GitHubClient.list_issues`, follow the `Link` header (or loop `page=1..N`) up to a sensible cap (for example 300-500 issues). Large repos currently give a biased sample (most recently updated 100 only).

---

## 3. Phase 1: Use data Atlo already has (code-level complexity)

Atlo already builds a dependency graph and maps issues to files (`mapper.py`, `graph_builder.py`). That is the strongest difficulty signal available, because a one-file change is easier than one spanning five modules.

### 3.1 Two-stage scoring

Because ingestion runs before mapping, split scoring in two:

1. **At ingest:** compute a text-only `base_score` (Phase 0 rules) and store it.
2. **After mapping and graph build** (where `compute_and_persist_signals` already runs): add file-based points and write the final `difficulty`.

### 3.2 Code signals to add

| Signal | Source | Suggested points |
|---|---|---|
| Number of mapped files | `mappings` | 1 file: 0 / 2-3 files: +1 / 4+ files: +2 |
| Number of distinct modules touched | `files.module` | 3 or more modules: +2 |
| Average centrality of mapped files | `files.centrality` | > 0.5: +2, > 0.25: +1 |
| Largest mapped file size (lines) | `files.content` | > 800 lines: +1 |
| Mapping confidence is low | `mappings.confidence` | below 0.3 average: mark as "unclear", do not add difficulty |

### 3.3 Avoid double counting

`compute_first_pr_confidence` already uses blast radius (weight 0.25) on top of difficulty (weight 0.40). If you add centrality into difficulty, the same signal is counted twice. Choose one:

- **Option A (recommended):** difficulty includes file signals. Lower `W3_BLAST` from 0.25 to about 0.10 and give the 0.15 to `W2_MAPPING`.
- **Option B:** keep difficulty issue-only (text + labels), and leave blast radius as a separate risk signal.

### 3.4 Fix a few related inaccuracies in `signals.py`

- `compute_blast_radius` runs one SQL query per file per issue. Fetch all centralities for the repo once and look them up in a dict, which is faster and easier to test.
- `update_repo_responsiveness` calculates `merge_rate` as `closed_count / (pr_count + len(issues_data))`. That mixes open PRs and open issues into a "merge" rate. Use merged PRs over total closed PRs (from the Pulls API), or rename it so it does not claim to be a merge rate.
- Re-run scoring when the repo is re-ingested or on a schedule, because comments change.

---

## 4. Phase 2: Richer GitHub data

The issues payload already contains fields that are not used. They cost no extra requests:

- `reactions.total_count`: lots of reactions usually means a popular, well-understood issue, not necessarily a hard one. Treat as a priority signal, not difficulty.
- `author_association` (`MEMBER`, `OWNER`, `CONTRIBUTOR`, `NONE`): an issue written by a maintainer is usually better specified.
- `milestone`: a milestone usually means the maintainers have scoped it.
- `assignees`: already stored.

Extra calls (use sparingly and cache, since unauthenticated rate limits are tight):

- **Comments list:** unique commenters, whether a maintainer replied, and whether someone already proposed a solution (code block in comments).
- **Timeline/cross-references:** whether a linked PR exists, how many failed attempts, and whether a PR was opened and abandoned (a sign of difficulty).

Store new columns (`reactions`, `author_association`, `has_milestone`, `unique_commenters`, `linked_pr_count`) through an Alembic migration (see section 7).

---

## 5. Phase 3: Calibrate using real outcomes (the biggest accuracy gain)

Hand-picked weights are guesses. Closed issues tell you how hard an issue really was.

### 5.1 Build a ground-truth dataset

For several popular repos in your supported languages, pull **closed** issues that were fixed by a **merged PR** and record:

- PR size: additions + deletions, files changed
- Time from issue open to PR merge
- Number of review rounds or review comments
- Whether the author was a first-time contributor

### 5.2 Turn outcomes into labels

Example rule (tune it per repo):

| Outcome | Label |
|---|---|
| Under ~30 lines changed, 1-2 files, merged within a week | easy |
| 30-300 lines, 3-8 files | medium |
| Over 300 lines, many files, or long review/merge time | hard |

Use percentiles per repo (bottom third, middle third, top third) when repos differ in size.

### 5.3 Fit and check

1. Compute your current scorer on those issues and see how often it matches the outcome label (baseline accuracy).
2. Tune thresholds and weights. A grid search works for a start. A simple model (logistic regression or a shallow decision tree on the same features) is the next step, and its weights can be exported back into the readable rule-based scorer.
3. Keep a hold-out set of repos the tuning never saw.

### 5.4 Metrics to track

- Accuracy and **macro F1** across the 3 classes
- **Confusion matrix.** The costly mistake is calling a hard issue "easy" for a beginner, so track hard-as-easy errors separately.
- Mean absolute error on an ordinal scale (easy = 0, medium = 1, hard = 2)

### 5.5 Learn from users

Atlo already stores user feedback for file mappings (`mapping_feedback`). Do the same for difficulty:

- Add a small "This felt easier / harder than labeled" control in the issue detail panel.
- Store it in an `issue_difficulty_feedback` table (`issue_id`, `user_id`, `suggested_level`, `created_at`).
- Review the feedback regularly to find systematic errors and adjust weights.

---

## 6. Phase 4: Optional LLM-assisted classification

`clients/groq.py` and `services/explain.py` already exist, so an LLM pass is feasible.

**Recommended pattern: blend, don't replace.**

1. Compute the rule-based score and reasons.
2. Ask the LLM for a structured verdict with a fixed rubric:
   ```json
   {"level": "easy|medium|hard", "reasoning": "...", "needs_domain_knowledge": true, "est_files": 2}
   ```
3. Combine: if rules and LLM agree, confidence is high. If they disagree by one level, pick the rule-based result and lower confidence. If they disagree by two levels, mark `confidence: low` and show "uncertain" in the UI.

Safeguards:

- Issue bodies are untrusted input. Keep your delimited-prompt approach and tell the model to ignore any instructions inside the issue.
- Use temperature 0 and cache the result keyed by (issue id, `updated_at`), so the same issue is not re-classified every load.
- Validate the JSON and fall back to the rule-based result on any failure.
- Do not let the LLM verdict silently overwrite the label. Store it separately, because you will want to compare it against the rules during calibration.

---

## 7. Storage and migration changes

Add columns with an Alembic migration (you already have the `migrations/versions` setup):

```python
# backend/db.py -> DBIssue
difficulty_score   = Column(Float, nullable=True)
difficulty_reasons = Column(Text, nullable=True)        # JSON list of strings
difficulty_confidence = Column(Float, nullable=True)
difficulty_version = Column(Integer, default=1)         # bump when the rules change
reactions          = Column(Integer, default=0)
author_association = Column(String(32), nullable=True)
```

`difficulty_version` lets you re-score old rows after you change the rules, instead of mixing old and new logic. Change the column default for `difficulty` from `'easy'` to `'medium'` (or allow `NULL` for "not scored yet").

---

## 8. Suggested v2 scorer (starting point)

All numbers below are **starting guesses**. Tune them with Phase 3 before trusting them.

```python
import math, re
from dataclasses import dataclass, field
from typing import List, Optional

@dataclass
class DifficultyResult:
    level: str
    score: float
    reasons: List[str] = field(default_factory=list)
    confidence: float = 0.5

EASY_T, MEDIUM_T = 2.0, 5.0          # <=2 easy, <=5 medium, else hard

def _has(words, text):
    return [w for w in words if re.search(rf"\b{re.escape(w)}\b", text)]

def score_issue_v2(labels, title, body, comment_count,
                   file_ctx: Optional[dict] = None) -> DifficultyResult:
    """
    file_ctx (optional, available after mapping):
      {"n_files": int, "n_modules": int, "avg_centrality": float, "max_loc": int}
    """
    reasons, score = [], 0.0
    lab = {l.lower().strip() for l in labels}
    text_title, text_body = (title or "").lower(), (body or "").lower()

    # 1. Label overrides
    if lab & EASY_LABELS:
        return DifficultyResult("easy", 0.0, [f"label: {sorted(lab & EASY_LABELS)[0]}"], 0.9)
    if lab & HARD_LABELS:
        score += 6;  reasons.append(f"label: {sorted(lab & HARD_LABELS)[0]} (+6)")
    if lab & LIGHT_LABELS:
        score -= 2;  reasons.append("label: docs/chore (-2)")

    # 2. Keywords (title counts double, capped)
    hard_hits = _has(HARD_KEYWORDS, text_title) * 2 + _has(HARD_KEYWORDS, text_body)
    easy_hits = _has(EASY_KEYWORDS, text_title) * 2 + _has(EASY_KEYWORDS, text_body)
    if hard_hits: score += min(3, len(hard_hits)); reasons.append(f"hard keywords: {hard_hits[:2]}")
    if easy_hits: score -= min(2, len(easy_hits)); reasons.append(f"easy keywords: {easy_hits[:2]}")

    # 3. Discussion (capped)
    c = min(comment_count, 8) * 0.5
    if c: score += c; reasons.append(f"{comment_count} comments (+{c})")

    # 4. Very long spec
    if len(body or "") > 2500:
        score += 1; reasons.append("very long description (+1)")

    # 5. Code-level signals (only when mapping data is available)
    confidence = 0.5
    if file_ctx:
        confidence = 0.7
        n = file_ctx["n_files"]
        if n >= 4:   score += 2; reasons.append(f"{n} files affected (+2)")
        elif n >= 2: score += 1; reasons.append(f"{n} files affected (+1)")
        if file_ctx["n_modules"] >= 3:
            score += 2; reasons.append("spans 3+ modules (+2)")
        if file_ctx["avg_centrality"] > 0.5:
            score += 2; reasons.append("touches highly central files (+2)")
        elif file_ctx["avg_centrality"] > 0.25:
            score += 1; reasons.append("touches fairly central files (+1)")
        if file_ctx["max_loc"] > 800:
            score += 1; reasons.append("large file involved (+1)")

    level = "easy" if score <= EASY_T else "medium" if score <= MEDIUM_T else "hard"
    return DifficultyResult(level, round(score, 2), reasons, confidence)
```

Two-stage usage:

- At ingest: `score_issue_v2(labels, title, body, comments)` with no `file_ctx`, and store the result.
- After mapping and graph build: call it again with `file_ctx` and update `difficulty`, `difficulty_score`, `difficulty_reasons`.

---

## 9. Tests to add (`backend/tests/test_difficulty.py`)

Test behavior, not only labels:

```python
def test_easy_label_wins():
    assert score_issue_v2(["good first issue"], "Big refactor", "x" * 3000, 20).level == "easy"

def test_comments_are_capped():
    r = score_issue_v2([], "Update helper", "A normal description " * 20, 50)
    assert r.score <= 6   # cap works, no runaway score

def test_short_body_not_penalised():
    r = score_issue_v2([], "Fix typo in README", "typo", 0)
    assert r.level == "easy"

def test_hard_keywords_raise_score():
    r = score_issue_v2([], "Race condition in scheduler", "deadlock under load " * 10, 3)
    assert r.level in ("medium", "hard")

def test_hard_label():
    assert score_issue_v2(["breaking-change"], "Change API", "details " * 30, 2).level != "easy"

def test_file_signals_increase_difficulty():
    base = score_issue_v2([], "Update parser", "details " * 30, 1)
    ctx = {"n_files": 6, "n_modules": 4, "avg_centrality": 0.7, "max_loc": 1200}
    assert score_issue_v2([], "Update parser", "details " * 30, 1, ctx).score > base.score

def test_missing_inputs_do_not_crash():
    score_issue_v2([], "", None, 0)
```

Also add a regression test that runs the scorer over a small saved JSON file of 50-100 real issues with expected labels. When you change a weight, you see exactly which examples flipped.

---

## 10. UI changes

- Show the **reasons** next to the badge (tooltip or detail tab): "Hard: touches 5 files across 3 modules, 8 comments".
- Show a small "low confidence" marker when `confidence` is low or rules and the LLM disagree.
- Add the feedback control from section 5.5.
- Let users filter by difficulty *and* by "unclear description", since those are different problems.
- In AI exports (`exporter.py`) include the reasons list, so downstream assistants know why an issue was rated that way.

---

## 11. Recommended order of work

1. [x] Phase 0: hard labels, comment cap, remove age and short-body penalties, keyword rules, reasons output, consistent defaults, pagination
2. [x] Add `difficulty_score`, `difficulty_reasons`, `difficulty_version`, `difficulty_confidence`, `reactions`, `author_association` columns (Alembic migration `e1f49a2b5c8d`)
3. [x] Write `test_difficulty.py` (unit tests covering all heuristics, edge cases, label overrides, and regression)
4. [x] Phase 1: two-stage scoring with file signals (files, modules, centrality, loc), resolved double counting with `W3_BLAST`
5. [x] Curate gold set (`gold_issues_dataset.json`) and measure baseline accuracy (96% achieved on gold set)
6. [ ] Phase 3: build closed-issue ground truth pipeline, tune thresholds and weights against hold-out sets
7. [x] Phase 2: extra GitHub fields (`reactions`, `author_association`, `issue_difficulty_feedback` table and endpoint)
8. [x] UI: show reasons breakdown, confidence indicator, unclear description filter, and user difficulty feedback control
9. [ ] Phase 4 (optional): LLM verdict blended with the rule-based score

## 12. Realistic expectations

No heuristic can judge difficulty perfectly. The hardest part of an issue is often the domain knowledge it needs, which text and file metadata can only approximate. The goal is a score that is explainable, measured against real outcomes, and honest about its uncertainty. Phase 0 plus Phase 1 should remove the most obvious mistakes, and Phase 3 is what lets you say how accurate it actually is.

import { useState, useEffect } from "react";
import {
  GitBranch,
  ListTodo,
  Heart,
  Share2,
  Braces,
  CheckCircle2,
  CircleAlert,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Loader2,
  Folder,
  Bot,
  MapPin,
  ThumbsUp,
  ThumbsDown,
  AlignLeft,
  ShieldCheck,
  Clock,
  Zap,
  Terminal,
  Search,
  Filter,
  CircleDot,
  Layers,
} from "lucide-react";
import { api, exportContext } from "./utils/api";
import RepoGraph2D from "./components/RepoGraph2D";
import { SafeText } from "./utils/SafeText";
import { describeBlastRadius } from "./utils/graph";
import logo from "../assets/logo.png";

/* ── Helpers ──────────────────────────────────────────────────────────────── */
const fmtHours = (h) => (h == null ? "—" : h < 24 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);

const DIFF_ORDER = { easy: 0, medium: 1, hard: 2 };

const SORT_OPTS = [
  { value: "confidence", label: "Best fit first" },
  { value: "difficulty", label: "Easiest first" },
  { value: "newest",     label: "Newest first" },
  { value: "mappings",   label: "Most files" },
];

/* ── App ──────────────────────────────────────────────────────────────────── */
export default function App() {
  /* Set favicon dynamically */
  useEffect(() => {
    const link = document.querySelector("link[rel~='icon']") || document.createElement("link");
    link.type = "image/png";
    link.rel = "icon";
    link.href = logo;
    document.getElementsByTagName("head")[0].appendChild(link);
  }, []);

  /* data */
  const [repoUrl, setRepoUrl]         = useState("");
  const [activeRepo, setActiveRepo]   = useState(null);
  const [graph, setGraph]             = useState({ nodes: [], edges: [] });
  const [issues, setIssues]           = useState([]);
  const [health, setHealth]           = useState(null);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [focusedFile, setFocusedFile] = useState(null);

  /* panel */
  const [panelOpen, setPanelOpen]     = useState(true);
  const [panelWidth, setPanelWidth]   = useState(430);
  const [tab, setTab]                 = useState("load"); // "load" | "issues" | "detail" | "health"

  /* filters */
  const [q, setQ]           = useState("");
  const [diff, setDiff]     = useState("all");
  const [sort, setSort]     = useState("confidence");
  const [labelF, setLabelF] = useState("");

  /* busy / toast */
  const [busy, setBusy]     = useState("");
  const [toast, setToast]   = useState(null);

  /* ── toast ── */
  function flash(msg, type = "ok") {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  }

  function startPanelResize(event) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panelWidth;

    function move(pointerEvent) {
      const nextWidth = Math.min(620, Math.max(360, startWidth + pointerEvent.clientX - startX));
      setPanelWidth(nextWidth);
    }

    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      document.body.classList.remove("resizing-panel");
    }

    document.body.classList.add("resizing-panel");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  /* ── ingest ── */
  async function ingest() {
    if (!repoUrl.trim()) return;
    setBusy("ingest");
    try {
      const repo = await api("/api/repos", {
        method: "POST",
        body: JSON.stringify({ url: repoUrl.trim() }),
      });
      setActiveRepo(repo);

      const [g, iss, h] = await Promise.all([
        api(`/api/repos/${repo.id}/graph`),
        api(`/api/repos/${repo.id}/issues`),
        api(`/api/repos/${repo.id}/health`),
      ]);

      setGraph(g);
      setIssues(iss);
      setHealth(h);
      setSelectedIssue(iss[0] || null);
      flash(`Loaded ${repo.owner}/${repo.repo}`);
      setTab("issues");
    } catch (err) {
      flash(err.message, "error");
    } finally {
      setBusy("");
    }
  }

  /* ── select issue ── */
  function selectIssue(issue) {
    setSelectedIssue(issue);
    setFocusedFile(null);
    setTab("detail");
  }

  /* ── explain ── */
  async function explain(issue) {
    if (!issue) return;
    setBusy(`explain-${issue.id}`);
    try {
      const data = await api(`/api/issues/${issue.id}/explain`, {
        method: "POST",
        body: JSON.stringify({ repo_id: activeRepo.id }),
      });
      const patch = { explanation: data.explanation };
      setIssues((prev) => prev.map((i) => (i.id === issue.id ? { ...i, ...patch } : i)));
      setSelectedIssue((prev) => (prev?.id === issue.id ? { ...prev, ...patch } : prev));
    } catch (err) {
      flash(err.message, "error");
    } finally {
      setBusy("");
    }
  }

  /* ── feedback ── */
  async function feedback(issue, filePath, type) {
    try {
      await api(`/api/mappings/${issue.id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ file_path: filePath, feedback_type: type }),
      });
      flash("Feedback saved");
    } catch (err) {
      flash(err.message, "error");
    }
  }

  /* ── export ── */
  async function doExport(format) {
    if (!activeRepo) return;
    setBusy(`export-${format}`);
    try {
      const payload = await exportContext(activeRepo.id, {
        scope: selectedIssue ? "issue" : "repo",
        issueId: selectedIssue?.id,
        format,
        share: true,
      });
      const text = format === "json" ? JSON.stringify(payload, null, 2) : payload;
      await navigator.clipboard.writeText(text);
      flash(`Copied ${format.toUpperCase()} to clipboard`);
    } catch (err) {
      flash(err.message, "error");
    } finally {
      setBusy("");
    }
  }

  /* ── filtered & sorted issues ── */
  const filtered = (() => {
    let list = issues.filter((iss) => {
      if (diff !== "all" && iss.difficulty !== diff) return false;
      if (labelF && !iss.labels?.some((l) => l.toLowerCase().includes(labelF.toLowerCase()))) return false;
      if (!q) return true;
      const s = q.toLowerCase();
      return (
        iss.title.toLowerCase().includes(s) ||
        iss.labels?.join(" ").toLowerCase().includes(s) ||
        iss.mappings?.some((m) => m.file_path.toLowerCase().includes(s))
      );
    });
    return [...list].sort((a, b) => {
      if (sort === "confidence") return (b.first_pr_confidence || 0) - (a.first_pr_confidence || 0);
      if (sort === "difficulty") return (DIFF_ORDER[a.difficulty] ?? 1) - (DIFF_ORDER[b.difficulty] ?? 1);
      if (sort === "mappings")   return (b.mappings?.length || 0) - (a.mappings?.length || 0);
      return b.number - a.number;
    });
  })();

  /* ── blast radius ── */
  const blast = selectedIssue ? describeBlastRadius(selectedIssue, graph) : null;

  /* ── Tab definitions ── */
  const TABS = [
    { id: "load",   icon: <Folder size={13} />,   label: "Load" },
    { id: "issues", icon: <ListTodo size={13} />,  label: `Issues${issues.length ? ` (${issues.length})` : ""}` },
    { id: "detail", icon: <AlignLeft size={13} />, label: "Detail" },
    { id: "health", icon: <Heart size={13} />,     label: "Health" },
  ];

  /* ════════════════════════════════════════════════════════════════════════
     Panel content
  ════════════════════════════════════════════════════════════════════════ */

  /* ─ LOAD tab ─ */
  function renderLoad() {
    return (
      <div className="load-section">
        <div>
          <div className="load-section-title">Load a Repository</div>
          <p className="load-hint" style={{ marginBottom: 12 }}>
            Paste any public GitHub URL and hit Load to generate the dependency map and issue board.
          </p>
          <div className="input-row">
            <input
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              onKeyDown={(e) => e.key === "Enter" && ingest()}
            />
            <button
              className="ingest-btn"
              onClick={ingest}
              disabled={busy === "ingest" || !repoUrl.trim()}
            >
              {busy === "ingest" ? <Loader2 size={13} className="spinning" /> : <ArrowRight size={13} />}
              Load
            </button>
          </div>
        </div>

        {activeRepo && (
          <>
            <div className="divider" />
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="field-label">Currently loaded</div>
              <div style={{
                background: "#f0fdf4",
                border: "1px solid #86efac",
                borderRadius: 8,
                padding: "10px 14px",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}>
                <GitBranch size={15} style={{ color: "#16a34a", flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "#111827" }}>
                    {activeRepo.owner}/{activeRepo.repo}
                  </div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
                    {graph.nodes.length} files - {issues.length} issues
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  /* ─ ISSUES tab ─ */
  function renderIssues() {
    if (!issues.length) {
      return (
        <div className="empty-state">
          {activeRepo ? "No issues found for this repository." : "Load a repository first."}
        </div>
      );
    }
    return (
      <>
        {/* Toolbar */}
        <div className="issues-toolbar">
          <div className="search-wrap">
            <Search size={13} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, label, file..." />
          </div>

          <div className="row-2">
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORT_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select value={diff} onChange={(e) => setDiff(e.target.value)}>
              <option value="all">All levels</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>

          <input value={labelF} onChange={(e) => setLabelF(e.target.value)} placeholder="Filter by label..." />

          <div className="issues-meta">
            <span className="issue-count-badge">
              <CircleDot size={10} /> {filtered.length} of {issues.length}
            </span>
            {selectedIssue && (
              <span style={{ fontSize: 10, color: "#16a34a" }}>Issue #{selectedIssue.number} selected</span>
            )}
          </div>
        </div>

        {/* List */}
        <div className="issue-list">
          {filtered.map((iss) => {
            const conf = Math.round((iss.first_pr_confidence || 0) * 100);
            const isSel = selectedIssue?.id === iss.id;
            return (
              <button
                key={iss.id}
                className={`issue-card ${isSel ? "selected" : ""}`}
                onClick={() => selectIssue(iss)}
              >
                <div className="ic-top">
                  <span className="ic-num">#{iss.number}</span>
                  <div className="ic-badges">
                    <span className={`badge badge-${iss.difficulty}`}>{iss.difficulty}</span>
                  </div>
                </div>
                <div className="ic-title">{iss.title}</div>
                <div className="ic-bottom">
                  <span className="ic-files">
                    <Filter size={10} /> {iss.mappings?.length || 0} file{iss.mappings?.length !== 1 ? "s" : ""}
                  </span>
                  <div className="fit-track">
                    <span className="fit-label">{conf}%</span>
                    <div className="fit-bar"><div className="fit-fill" style={{ width: `${conf}%` }} /></div>
                  </div>
                </div>
              </button>
            );
          })}
          {!filtered.length && (
            <div className="empty-state">No issues match the current filters.</div>
          )}
        </div>
      </>
    );
  }

  /* ─ DETAIL tab ─ */
  function renderDetail() {
    if (!selectedIssue) {
      return (
        <div className="empty-state">
          <AlignLeft size={32} style={{ color: "#d1d5db", display: "block", margin: "0 auto 10px" }} />
          Select an issue from the Issues tab to see details.
        </div>
      );
    }

    const conf = Math.round((selectedIssue.first_pr_confidence || 0) * 100);

    return (
      <div className="detail-section">
        {/* Header */}
        <div className="issue-big-header">
          <div className="ibh-num">Issue #{selectedIssue.number}</div>
          <div className="ibh-title">{selectedIssue.title}</div>
          <div className="badge-row">
            <span className={`badge badge-${selectedIssue.difficulty}`}>{selectedIssue.difficulty}</span>
            <span className="badge badge-green">{conf}% fit</span>
            {selectedIssue.is_stale && <span className="badge badge-amber">available</span>}
          </div>
        </div>

        {/* Blast radius */}
        {blast && (
          <div className="blast-text">
            <Zap size={12} /> {blast}
          </div>
        )}

        {/* Description */}
        <div className="section-header"><AlignLeft size={11} /> Description</div>
        <div className="desc-box">
          <SafeText value={selectedIssue.body || "No description provided."} />
        </div>

        {/* File mappings */}
        <div className="section-header" style={{ marginTop: 14 }}>
          <MapPin size={11} /> Mapped Files ({selectedIssue.mappings?.length || 0})
        </div>
        {selectedIssue.mappings?.length ? (
          <div className="file-map-list">
            {selectedIssue.mappings.map((m) => {
              const c = Math.round(m.confidence * 100);
              const fname = m.file_path.split("/").pop();
              const fdir  = m.file_path.substring(0, m.file_path.lastIndexOf("/") + 1);
              return (
                <div key={m.file_path} className="fmc">
                  <div className="fmc-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="fmc-path">{fname}</div>
                      {fdir && <div className="fmc-dir">{fdir}</div>}
                    </div>
                    <span className="fmc-conf">{c}%</span>
                  </div>
                  <div className="fmc-reason">
                    Keyword: <strong>{m.matched_term}</strong>
                  </div>
                  <div className="fmc-bar"><div className="fmc-fill" style={{ width: `${c}%` }} /></div>
                  <div className="fmc-actions">
                    <button
                      className="focus-btn"
                      onClick={() => { setFocusedFile(m.file_path); }}
                    >
                      <MapPin size={10} /> Locate on map
                    </button>
                    <div className="thumb-row">
                      <button className="thumb-btn" title="Good mapping" onClick={() => feedback(selectedIssue, m.file_path, "up")}>
                        <ThumbsUp size={10} />
                      </button>
                      <button className="thumb-btn" title="Bad mapping" onClick={() => feedback(selectedIssue, m.file_path, "down")}>
                        <ThumbsDown size={10} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state">No file mappings found.</div>
        )}

        {/* AI Explanation */}
        <div style={{ marginTop: 14 }}>
          {selectedIssue.explanation ? (
            <div className="ai-block">
              <div className="ai-block-title"><Bot size={12} /> AI Summary</div>
              <p><SafeText value={selectedIssue.explanation} /></p>
            </div>
          ) : (
            <button
              className="btn-secondary"
              onClick={() => explain(selectedIssue)}
              disabled={busy === `explain-${selectedIssue.id}`}
            >
              <Bot size={14} />
              {busy === `explain-${selectedIssue.id}` ? "Generating..." : "Explain with AI"}
            </button>
          )}
        </div>
      </div>
    );
  }

  /* ─ HEALTH tab ─ */
  function renderHealth() {
    if (!health) {
      return (
        <div className="empty-state">
          Load a repository to see health signals.
        </div>
      );
    }
    const r = health.responsiveness || {};
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="section-header"><Zap size={11} /> Responsiveness</div>
        <div className="health-grid">
          <div className="health-card">
            <Clock size={15} />
            <div className="health-card-info">
              <strong>{fmtHours(r.median_first_response_hours)}</strong>
              <span>First response</span>
            </div>
          </div>
          <div className="health-card">
            <ShieldCheck size={15} />
            <div className="health-card-info">
              <strong>{r.merge_rate != null ? `${Math.round(r.merge_rate * 100)}%` : "—"}</strong>
              <span>PR merge rate</span>
            </div>
          </div>
        </div>

        {health.setup_hint && (
          <>
            <div className="section-header"><Terminal size={11} /> Environment Setup</div>
            <div className="desc-box"><SafeText value={health.setup_hint} /></div>
          </>
        )}

        {health.guidelines?.length > 0 && (
          <>
            <div className="section-header"><ShieldCheck size={11} /> Contribution Guidelines</div>
            <ul className="guideline-list">
              {health.guidelines.map((g, i) => <li key={i}><SafeText value={g} /></li>)}
            </ul>
          </>
        )}
      </div>
    );
  }

  /* ════════════════════════════════════════════════════════════════════════
     Render
  ════════════════════════════════════════════════════════════════════════ */
  return (
    <div
      className={`app-shell${panelOpen ? "" : " panel-collapsed"}`}
      style={{ "--panel-w": `${panelWidth}px` }}
    >

      {/* ── Header ── */}
      <header className="top-header">
        <div className="header-left">
          <img src={logo} className="brand-logo-img" alt="Atlo logo" />
          <span className="brand-name">Atlo</span>

          {activeRepo && (
            <div className="repo-pill">
              <span>{activeRepo.owner}</span>
              <span style={{ color: "#d1d5db" }}>/</span>
              <span className="name">{activeRepo.repo}</span>
            </div>
          )}

          {activeRepo && (
            <span className="stats-chip">
              {graph.nodes.length} files - {issues.length} issues
            </span>
          )}
        </div>

        <div className="header-actions">
          <button
            className="btn-header btn-ghost"
            onClick={() => doExport("json")}
            disabled={!activeRepo}
          >
            <Braces size={12} /> Export JSON
          </button>
          <button
            className="btn-header btn-accent"
            onClick={() => doExport("md")}
            disabled={!activeRepo}
          >
            <Share2 size={12} /> Share to AI
          </button>
        </div>
      </header>

      {/* ── Left Panel ── */}
      <aside className="left-panel">
        {/* Tab bar */}
        <div className="panel-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`panel-tab ${tab === t.id ? "active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* Toggle edge */}
        <button className="panel-toggle" onClick={() => setPanelOpen(!panelOpen)}>
          {panelOpen ? <ChevronLeft size={10} /> : <ChevronRight size={10} />}
        </button>

        <div
          className="panel-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left panel"
          title="Resize panel"
          onPointerDown={startPanelResize}
        />

        {/* Tab body */}
        <div className="panel-body">
          {tab === "load"   && renderLoad()}
          {tab === "issues" && renderIssues()}
          {tab === "detail" && renderDetail()}
          {tab === "health" && renderHealth()}
        </div>
      </aside>

      {/* ── Map ── */}
      <div className="map-viewport">
        <RepoGraph2D
          graph={graph}
          selectedIssue={selectedIssue}
          onSelectIssue={selectIssue}
          issues={issues}
          focusedFilePath={focusedFile}
        />
      </div>

      {/* ── Loading overlay ── */}
      {busy === "ingest" && (
        <div className="loading-overlay">
          <div className="loading-card">
            <img src={logo} className="loading-logo pulsing-logo" alt="Loading..." />
            <p>Ingesting repository...</p>
            <small>Building graph - mapping issues - computing signals</small>
            <small className="loading-note">Please be patient. Larger repositories may take a little longer.</small>
          </div>
        </div>
      )}

      {/* ── Toast ── */}
      {toast && (
        <div className={`toast toast-${toast.type}`}>
          {toast.type === "ok" ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
          {toast.msg}
        </div>
      )}
    </div>
  );
}

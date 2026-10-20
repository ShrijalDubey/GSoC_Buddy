import { useState, useEffect } from "react";
import { Search, Filter, CircleDot, Clock, Copy, AlertTriangle } from "lucide-react";

const SORT_OPTS = [
  { value: "confidence", label: "Best fit first" },
  { value: "difficulty", label: "Easiest first" },
  { value: "newest", label: "Newest first" },
  { value: "mappings", label: "Most files" },
];

const GROUP_META = {
  "good-first-issue": { label: "Good first issue", cls: "group-good-first",  emoji: "✨" },
  "stale":            { label: "Stale",             cls: "group-stale",       emoji: "💤" },
  "needs-triage":     { label: "Needs triage",      cls: "group-triage",      emoji: "🔍" },
  "open":             { label: "",                   cls: "",                  emoji: "" },
};

export default function IssuesTab({
  activeRepo, issues, filtered, selectedIssue, onSelectIssue,
  q, setQ, sort, setSort, diff, setDiff, labelF, setLabelF,
  user, groupFilter, setGroupFilter,
}) {
  const [visibleCount, setVisibleCount] = useState(50);

  // Reset pagination count on filter changes
  useEffect(() => {
    setVisibleCount(50);
  }, [q, sort, diff, labelF, groupFilter]);

  const safeFiltered = Array.isArray(filtered) ? filtered : [];
  const safeIssues = Array.isArray(issues) ? issues : [];
  const visibleFiltered = safeFiltered.slice(0, visibleCount);
  if (!safeIssues.length) {
    return <div className="empty-state">{activeRepo ? "No issues found for this repository." : "Load a repository first."}</div>;
  }

  const sortOpts = [...SORT_OPTS];
  if (user) sortOpts.unshift({ value: "best-fit", label: "Best fit for you ✨" });

  // Count groups for filter pills
  const groupCounts = { "good-first-issue": 0, "stale": 0, "needs-triage": 0, "open": 0 };
  for (const iss of safeIssues) {
    const grp = iss.group || "open";
    groupCounts[grp] = (groupCounts[grp] || 0) + 1;
  }

  return (
    <>
      <div className="issues-toolbar">
        <div className="search-wrap">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, label, file..." />
        </div>

        <div className="row-2">
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {sortOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select value={diff} onChange={(e) => setDiff(e.target.value)}>
            <option value="all">All levels</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
            <option value="unclear">Unclear description</option>
          </select>
        </div>

        <input value={labelF} onChange={(e) => setLabelF(e.target.value)} placeholder="Filter by label..." />

        {/* Group filter pills */}
        <div className="group-pill-row">
          {[null, "good-first-issue", "stale", "needs-triage"].map((g) => {
            const meta = g ? GROUP_META[g] : null;
            const cnt  = g ? (groupCounts[g] || 0) : safeIssues.length;
            const label = g ? (meta ? `${meta.emoji} ${meta.label}` : g) : "All";
            return (
              <button
                key={g ?? "all"}
                className={`group-pill${(groupFilter ?? null) === g ? " group-pill-active" : ""}`}
                onClick={() => setGroupFilter?.(g)}
              >
                {label} <span className="gp-count">{cnt}</span>
              </button>
            );
          })}
        </div>

        <div className="issues-meta">
          <span className="issue-count-badge"><CircleDot size={10} /> {safeFiltered.length} of {safeIssues.length}</span>
          {selectedIssue && (
            <button className="banner-clear-btn" onClick={() => onSelectIssue(null)}>
              Deselect issue
            </button>
          )}
        </div>
      </div>

      {selectedIssue && (
        <div className="active-issue-banner">
          <span>Focusing issue #{selectedIssue.number}</span>
          <button className="banner-clear-btn" onClick={() => onSelectIssue(null)}>
            View full graph ✕
          </button>
        </div>
      )}

      <div className="issue-list">
        {visibleFiltered.map((iss) => {
          const conf  = Math.round((iss.first_pr_confidence || 0) * 100);
          const isSel = selectedIssue?.id === iss.id;
          const group = iss.group || "open";
          const gMeta = GROUP_META[group] || { label: group, cls: "", emoji: "" };
          const hasDups = iss.duplicate_ids?.length > 0;

          return (
            <button key={iss.id} className={`issue-card ${isSel ? "selected" : ""}`} onClick={() => onSelectIssue(isSel ? null : iss)}>
              <div className="ic-top">
                <span className="ic-num">#{iss.number}</span>
                <div className="ic-badges">
                  <span
                    className={`badge badge-${iss.difficulty || 'medium'}`}
                    title={iss.difficulty_reasons?.length ? `Difficulty factors:\n• ${iss.difficulty_reasons.join('\n• ')}` : (iss.difficulty || 'medium')}
                  >
                    {iss.difficulty || 'medium'}
                  </span>
                  {iss.difficulty_confidence !== undefined && iss.difficulty_confidence !== null && iss.difficulty_confidence < 0.6 && (
                    <span className="badge badge-uncertain" title="Low difficulty classification confidence">~uncertain</span>
                  )}
                  {group !== "open" && gMeta?.label && (
                    <span className={`badge-group ${gMeta.cls}`}>{gMeta.emoji} {gMeta.label}</span>
                  )}
                </div>
              </div>

              <div className="ic-title">{iss.title}</div>

              {iss.match_reasons?.length > 0 && (
                <div className="ic-reasons">
                  {iss.match_reasons.map((r, idx) => (
                    <span key={idx} className="reason-chip">{r}</span>
                  ))}
                </div>
              )}

              {/* TTFPR + duplicate warning */}
              <div className="ic-intel-row">
                {iss.ttfpr && (
                  <span className="ic-ttfpr"><Clock size={9} /> ~{iss.ttfpr}</span>
                )}
                {hasDups && (
                  <span className="ic-dup-warn" title={`Similar to ${iss.duplicate_ids.length} other issue(s)`}>
                    <Copy size={9} /> Potential duplicate
                  </span>
                )}
              </div>

              <div className="ic-bottom">
                <span className="ic-files"><Filter size={10} /> {iss.mappings?.length || 0} file{iss.mappings?.length !== 1 ? "s" : ""}</span>
                <div className="fit-track">
                  <span className="fit-label">{conf}%</span>
                  <div className="fit-bar"><div className="fit-fill" style={{ width: `${conf}%` }} /></div>
                </div>
              </div>
            </button>
          );
        })}
        {filtered.length > visibleCount && (
          <button 
            className="btn-secondary" 
            onClick={() => setVisibleCount((prev) => prev + 50)}
            style={{ margin: "10px 0", width: "100%", justifyContent: "center" }}
          >
            Show More Issues (+50)
          </button>
        )}
        {!filtered.length && <div className="empty-state">No issues match the current filters.</div>}
      </div>
    </>
  );
}

import { Search, Filter, CircleDot } from "lucide-react";

const SORT_OPTS = [
  { value: "confidence", label: "Best fit first" },
  { value: "difficulty", label: "Easiest first" },
  { value: "newest", label: "Newest first" },
  { value: "mappings", label: "Most files" },
];

export default function IssuesTab({
  activeRepo, issues, filtered, selectedIssue, onSelectIssue,
  q, setQ, sort, setSort, diff, setDiff, labelF, setLabelF,
  user,
}) {
  if (!issues.length) {
    return <div className="empty-state">{activeRepo ? "No issues found for this repository." : "Load a repository first."}</div>;
  }

  const sortOpts = [...SORT_OPTS];
  if (user) {
    sortOpts.unshift({ value: "best-fit", label: "Best fit for you ✨" });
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
          </select>
        </div>

        <input value={labelF} onChange={(e) => setLabelF(e.target.value)} placeholder="Filter by label..." />

        <div className="issues-meta">
          <span className="issue-count-badge"><CircleDot size={10} /> {filtered.length} of {issues.length}</span>
          {selectedIssue && <span className="issues-selected-hint">Issue #{selectedIssue.number} selected</span>}
        </div>
      </div>

      <div className="issue-list">
        {filtered.map((iss) => {
          const conf = Math.round((iss.first_pr_confidence || 0) * 100);
          const isSel = selectedIssue?.id === iss.id;
          return (
            <button key={iss.id} className={`issue-card ${isSel ? "selected" : ""}`} onClick={() => onSelectIssue(iss)}>
              <div className="ic-top">
                <span className="ic-num">#{iss.number}</span>
                <div className="ic-badges"><span className={`badge badge-${iss.difficulty}`}>{iss.difficulty}</span></div>
              </div>
              <div className="ic-title">{iss.title}</div>
              
              {iss.match_reasons && iss.match_reasons.length > 0 && (
                <div className="ic-reasons">
                  {iss.match_reasons.map((r, idx) => (
                    <span key={idx} className="reason-chip">{r}</span>
                  ))}
                </div>
              )}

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
        {!filtered.length && <div className="empty-state">No issues match the current filters.</div>}
      </div>
    </>
  );
}

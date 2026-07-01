import { Bot, ThumbsDown, ThumbsUp } from "lucide-react";
import { SafeText } from "../utils/SafeText";
import { describeBlastRadius } from "../utils/graph";

export default function IssueDetail({
  issue,
  graph,
  busy,
  onExplain,
  onFeedback,
}) {
  if (!issue) {
    return (
      <section className="panel detail-panel">
        <h2>Issue detail</h2>
        <p className="muted">Select an issue to highlight mapped files on the map.</p>
      </section>
    );
  }

  const blast = describeBlastRadius(issue, graph);

  return (
    <section className="panel detail-panel">
      <h2>Issue #{issue.number}</h2>
      <h3><SafeText value={issue.title} /></h3>

      <div className="pill-row">
        <span className={`pill ${issue.difficulty}`}>{issue.difficulty}</span>
        <span className="pill blue">{Math.round((issue.first_pr_confidence || 0) * 100)}% first-PR fit</span>
        {issue.is_stale ? <span className="pill amber">secretly available</span> : <span className="pill">open</span>}
      </div>

      {blast && <p className="blast-radius">{blast}</p>}

      <div className="issue-body-block">
        <h4>Description</h4>
        <p className="issue-body"><SafeText value={issue.body || "No description provided."} /></p>
      </div>

      <div className="mapped-files">
        <h4>Mapped files</h4>
        {issue.mappings.length ? issue.mappings.map((mapping) => (
          <div key={mapping.file_path} className="mapping-card">
            <div className="mapping-head">
              <span><SafeText value={mapping.file_path} /></span>
              <span className="confidence">{Math.round(mapping.confidence * 100)}%</span>
            </div>
            <small>Matched on: <SafeText value={mapping.matched_term} /></small>
            <div className="feedback-row">
              <button
                type="button"
                className="feedback-btn"
                title="Good mapping"
                onClick={() => onFeedback(issue, mapping.file_path, "up")}
              >
                <ThumbsUp size={14} />
              </button>
              <button
                type="button"
                className="feedback-btn"
                title="Bad mapping"
                onClick={() => onFeedback(issue, mapping.file_path, "down")}
              >
                <ThumbsDown size={14} />
              </button>
            </div>
          </div>
        )) : (
          <p className="muted">No file mappings yet.</p>
        )}
      </div>

      {issue.explanation && (
        <div className="summary-block">
          <h4>AI summary</h4>
          <p className="summary"><SafeText value={issue.explanation} /></p>
        </div>
      )}

      <button
        type="button"
        className="secondary-button"
        onClick={() => onExplain(issue)}
        disabled={busy === `explain-${issue.id}`}
      >
        <Bot size={16} />
        {busy === `explain-${issue.id}` ? "Summarizing…" : "Explain this issue"}
      </button>
    </section>
  );
}

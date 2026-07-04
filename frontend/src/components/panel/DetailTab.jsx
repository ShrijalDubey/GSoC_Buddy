import { AlignLeft, MapPin, Zap, Bot, ThumbsUp, ThumbsDown, Calendar, MessageSquare, User, Tag } from "lucide-react";
import { SafeText } from "../../utils/SafeText";
import { describeBlastRadius } from "../../utils/graph";

function formatDate(dateStr) {
  if (!dateStr) return "N/A";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  } catch (e) {
    return dateStr;
  }
}

export default function DetailTab({ selectedIssue, graph, busy, onExplain, onFeedback, onFocusFile }) {
  if (!selectedIssue) {
    return (
      <div className="empty-state">
        <AlignLeft size={32} className="empty-state-icon" />
        Select an issue from the Issues tab to see details.
      </div>
    );
  }

  const conf = Math.round((selectedIssue.first_pr_confidence || 0) * 100);
  const blast = describeBlastRadius(selectedIssue, graph);
  const formattedCreated = formatDate(selectedIssue.created_at);
  const formattedUpdated = formatDate(selectedIssue.updated_at);

  return (
    <div className="detail-section">
      {/* Title & Badge Header */}
      <div className="issue-big-header">
        <div className="ibh-num">Issue #{selectedIssue.number}</div>
        <div className="ibh-title">{selectedIssue.title}</div>
        <div className="badge-row">
          <span className={`badge badge-${selectedIssue.difficulty}`}>{selectedIssue.difficulty}</span>
          <span className="badge badge-green">{conf}% fit</span>
          {selectedIssue.is_stale && <span className="badge badge-amber">available</span>}
        </div>
      </div>

      {/* Meta Information Cards */}
      <div className="issue-meta-container">
        <div className="meta-item">
          <Calendar size={13} />
          <span>Created: <strong>{formattedCreated}</strong></span>
        </div>
        <div className="meta-item">
          <Calendar size={13} />
          <span>Updated: <strong>{formattedUpdated}</strong></span>
        </div>
        <div className="meta-item">
          <MessageSquare size={13} />
          <span>Comments: <strong>{selectedIssue.comment_count || 0}</strong></span>
        </div>
      </div>

      {/* Assignees */}
      {selectedIssue.assignees && selectedIssue.assignees.length > 0 && (
        <div className="detail-meta-section">
          <div className="meta-section-title"><User size={12} /> Assignees</div>
          <div className="assignees-row">
            {selectedIssue.assignees.map((assignee) => (
              <span key={assignee} className="assignee-tag">
                <span className="avatar-placeholder">{assignee.slice(0, 2).toUpperCase()}</span>
                {assignee}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Labels */}
      {selectedIssue.labels && selectedIssue.labels.length > 0 && (
        <div className="detail-meta-section">
          <div className="meta-section-title"><Tag size={12} /> GitHub Labels</div>
          <div className="labels-row">
            {selectedIssue.labels.map((label) => (
              <span key={label} className="label-badge">
                {label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* AI Explanation / Summary */}
      <div className="detail-meta-section" style={{ marginTop: 16 }}>
        {selectedIssue.explanation ? (() => {
          let parsed = null;
          try {
            parsed = JSON.parse(selectedIssue.explanation);
          } catch (e) {
            parsed = { summary: selectedIssue.explanation };
          }
          return (
            <div className="ai-block-structured">
              <div className="ai-block-title"><Bot size={14} /> AI Triage Report</div>
              
              {parsed.summary && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Summary</div>
                  <div className="ai-section-body"><SafeText value={parsed.summary} /></div>
                </div>
              )}

              {parsed.why_files && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Why Mapped Files are Affected</div>
                  <div className="ai-section-body"><SafeText value={parsed.why_files} /></div>
                </div>
              )}

              {parsed.approach && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Recommended Fixing Approach</div>
                  <div className="ai-section-body"><SafeText value={parsed.approach} /></div>
                </div>
              )}

              {parsed.difficulty_reasoning && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Difficulty Reasoning</div>
                  <div className="ai-section-body"><SafeText value={parsed.difficulty_reasoning} /></div>
                </div>
              )}

              {parsed.related_issues && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Related Issues & Duplicates</div>
                  <div className="ai-section-body"><SafeText value={parsed.related_issues} /></div>
                </div>
              )}

              {parsed.setup_context && (
                <div className="ai-section">
                  <div className="ai-section-hdr">Setup & Verification Context</div>
                  <div className="ai-section-body"><SafeText value={parsed.setup_context} /></div>
                </div>
              )}
            </div>
          );
        })() : (
          <button className="btn-secondary explain-ai-btn" onClick={() => onExplain(selectedIssue)} disabled={busy === `explain-${selectedIssue.id}`}>
            <Bot size={14} />
            {busy === `explain-${selectedIssue.id}` ? "Generating Triage..." : "Explain with AI"}
          </button>
        )}
      </div>

      {/* Blast Radius Section */}
      {blast && <div className="blast-text" style={{ marginTop: 16 }}><Zap size={12} /> {blast}</div>}

      {/* Description Section */}
      <div className="detail-meta-section" style={{ marginTop: 16 }}>
        <div className="section-header"><AlignLeft size={11} /> Issue Description</div>
        <div className="desc-box"><SafeText value={selectedIssue.body || "No description provided."} /></div>
      </div>

      {/* Mapped Files Section */}
      <div className="detail-meta-section" style={{ marginTop: 16 }}>
        <div className="section-header">
          <MapPin size={11} /> Mapped Files ({selectedIssue.mappings?.length || 0})
        </div>
        {selectedIssue.mappings?.length ? (
          <div className="file-map-list">
            {selectedIssue.mappings.map((m) => {
              const c = Math.round(m.confidence * 100);
              const fname = m.file_path.split("/").pop();
              const fdir = m.file_path.substring(0, m.file_path.lastIndexOf("/") + 1);
              return (
                <div key={m.file_path} className="fmc">
                  <div className="fmc-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="fmc-path">{fname}</div>
                      {fdir && <div className="fmc-dir">{fdir}</div>}
                    </div>
                    <span className="fmc-conf">{c}%</span>
                  </div>
                  <div className="fmc-reason">Matched term: <strong>{m.matched_term}</strong></div>
                  <div className="fmc-bar"><div className="fmc-fill" style={{ width: `${c}%` }} /></div>
                  <div className="fmc-actions">
                    <button className="focus-btn" onClick={() => onFocusFile(m.file_path)}>
                      <MapPin size={10} /> Locate on map
                    </button>
                    <div className="thumb-row">
                      <button className="thumb-btn" title="Good mapping" onClick={() => onFeedback(selectedIssue, m.file_path, "up")}>
                        <ThumbsUp size={10} />
                      </button>
                      <button className="thumb-btn" title="Bad mapping" onClick={() => onFeedback(selectedIssue, m.file_path, "down")}>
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
      </div>
    </div>
  );
}

import { useState, useEffect } from "react";
import { AlignLeft, MapPin, Zap, Bot, ThumbsUp, ThumbsDown, Calendar, MessageSquare, User, Tag, GitBranch, Clipboard, Check, ExternalLink, Bookmark, BookmarkCheck } from "lucide-react";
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

export default function DetailTab({ selectedIssue, graph, busy, onExplain, onFeedback, onFocusFile, activeRepo, user, onSelectIssue }) {
  const [claimed, setClaimed] = useState(false);
  const [branchInfo, setBranchInfo] = useState(null);
  const [copied, setCopied] = useState(null); // 'branch' | 'commit' | 'clone'
  const [claimBusy, setClaimBusy] = useState(false);
  const [diffFeedback, setDiffFeedback] = useState(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  // Reset difficulty feedback when issue changes
  useEffect(() => {
    setDiffFeedback(null);
  }, [selectedIssue?.id]);

  const handleDiffFeedback = async (level) => {
    if (!selectedIssue || feedbackBusy) return;
    setFeedbackBusy(true);
    try {
      await fetch(`/api/issues/${selectedIssue.id}/difficulty-feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suggested_level: level }),
      });
      setDiffFeedback(level);
    } catch (e) {
      // ignore
    } finally {
      setFeedbackBusy(false);
    }
  };

  // Fetch branch name suggestion when issue changes
  useEffect(() => {
    if (!selectedIssue) { setBranchInfo(null); return; }
    fetch(`/api/issues/${selectedIssue.id}/branch-name`)
      .then((r) => r.ok ? r.json() : null)
      .then((d) => setBranchInfo(d))
      .catch(() => {});
  }, [selectedIssue?.id]);

  // Check if user has claimed this issue
  useEffect(() => {
    if (!user || !selectedIssue) { setClaimed(false); return; }
    fetch("/api/user/claims")
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (d?.claims) setClaimed(d.claims.some((c) => c.issue_id === selectedIssue.id));
      })
      .catch(() => {});
  }, [user, selectedIssue?.id]);

  function copyText(text, key) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  async function handleClaim() {
    if (!user || !selectedIssue) return;
    setClaimBusy(true);
    try {
      const method = claimed ? "DELETE" : "POST";
      const r = await fetch(`/api/issues/${selectedIssue.id}/claim`, { method });
      if (r.ok) setClaimed(!claimed);
    } catch (e) {}
    setClaimBusy(false);
  }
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

  const ghBase = activeRepo
    ? `https://github.com/${activeRepo.owner}/${activeRepo.repo}`
    : null;
  const issueUrl     = ghBase ? `${ghBase}/issues/${selectedIssue.number}` : null;
  const codespacesUrl = ghBase ? `https://codespaces.new/${activeRepo.owner}/${activeRepo.repo}` : null;
  const cloneCmd     = activeRepo ? `git clone https://github.com/${activeRepo.owner}/${activeRepo.repo}.git` : null;

  return (
    <div className="detail-section">
      {/* Title & Badge Header */}
      <div className="issue-big-header">
        <div className="ibh-num">Issue #{selectedIssue.number}</div>
        <div className="ibh-title">{selectedIssue.title}</div>
        <div className="badge-row">
          <span className={`badge badge-${selectedIssue.difficulty}`}>{selectedIssue.difficulty}</span>
          {selectedIssue.difficulty_score !== undefined && selectedIssue.difficulty_score !== null && (
            <span className="badge badge-score" title="Computed difficulty score">
              Score {selectedIssue.difficulty_score}
            </span>
          )}
          <span className="badge badge-green">{conf}% fit</span>
          {selectedIssue.is_stale && <span className="badge badge-amber">available</span>}
          {selectedIssue.difficulty_confidence !== undefined && selectedIssue.difficulty_confidence !== null && selectedIssue.difficulty_confidence < 0.6 && (
            <span className="badge badge-uncertain" title="Low difficulty classification confidence">~uncertain</span>
          )}
        </div>

        {selectedIssue.difficulty_reasons?.length > 0 && (
          <div className="difficulty-factors-card">
            <div className="diff-factors-hdr">Difficulty Factors</div>
            <div className="diff-factors-pills">
              {selectedIssue.difficulty_reasons.map((r, i) => (
                <span key={i} className="diff-factor-pill">{r}</span>
              ))}
            </div>
            <div className="diff-feedback-actions">
              <span className="diff-feedback-label">Felt:</span>
              <button
                className={`diff-fb-btn ${diffFeedback === 'easier' ? 'active' : ''}`}
                onClick={() => handleDiffFeedback('easier')}
                disabled={feedbackBusy}
                title="Mark this issue as easier than labeled"
              >
                Easier
              </button>
              <button
                className={`diff-fb-btn ${diffFeedback === 'about_right' ? 'active' : ''}`}
                onClick={() => handleDiffFeedback('medium')}
                disabled={feedbackBusy}
                title="Mark difficulty as accurate"
              >
                Accurate
              </button>
              <button
                className={`diff-fb-btn ${diffFeedback === 'harder' ? 'active' : ''}`}
                onClick={() => handleDiffFeedback('harder')}
                disabled={feedbackBusy}
                title="Mark this issue as harder than labeled"
              >
                Harder
              </button>
              {diffFeedback && <span className="diff-fb-thanks">✓ Recorded</span>}
            </div>
          </div>
        )}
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

      {/* ── Phase 6: Contributor workflow ── */}
      <div className="detail-meta-section contributor-row" style={{ marginTop: 14 }}>

        {/* Claim button */}
        {user && (
          <button
            className={`cw-btn${claimed ? " cw-btn-claimed" : ""}`}
            onClick={handleClaim}
            disabled={claimBusy}
            title={claimed ? "Unclaim this issue" : "Claim this issue"}
          >
            {claimed ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
            {claimed ? "Claimed" : "Claim Issue"}
          </button>
        )}

        {/* Open on GitHub */}
        {issueUrl && (
          <a className="cw-btn cw-btn-ghost" href={issueUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} /> GitHub
          </a>
        )}

        {/* GitHub Codespaces */}
        {codespacesUrl && (
          <a className="cw-btn cw-btn-ghost" href={codespacesUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={13} /> Codespaces
          </a>
        )}
      </div>

      {/* Branch name + commit message */}
      {branchInfo && (
        <div className="cw-branch-card">
          <div className="cwb-row">
            <div className="cwb-label"><GitBranch size={11} /> Branch</div>
            <code className="cwb-code">{branchInfo.branch_name}</code>
            <button className="cwb-copy" onClick={() => copyText(branchInfo.branch_name, "branch")} title="Copy branch name">
              {copied === "branch" ? <Check size={11} /> : <Clipboard size={11} />}
            </button>
          </div>
          <div className="cwb-row">
            <div className="cwb-label"><GitBranch size={11} /> Commit</div>
            <code className="cwb-code">{branchInfo.commit_message}</code>
            <button className="cwb-copy" onClick={() => copyText(branchInfo.commit_message, "commit")} title="Copy commit message">
              {copied === "commit" ? <Check size={11} /> : <Clipboard size={11} />}
            </button>
          </div>
          {cloneCmd && (
            <div className="cwb-row">
              <div className="cwb-label">Clone</div>
              <code className="cwb-code">{cloneCmd}</code>
              <button className="cwb-copy" onClick={() => copyText(cloneCmd, "clone")} title="Copy clone command">
                {copied === "clone" ? <Check size={11} /> : <Clipboard size={11} />}
              </button>
            </div>
          )}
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
              const tier = c >= 85 ? "Strong match" : c >= 65 ? "Likely match" : "Possible match";
              return (
                <div key={m.file_path} className="fmc">
                  <div className="fmc-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="fmc-path">{fname}</div>
                      {fdir && <div className="fmc-dir">{fdir}</div>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span className="fmc-tier-pill">{tier}</span>
                      <span className="fmc-conf">{c}%</span>
                    </div>
                  </div>
                  <div className="fmc-reason">Evidence: <strong>{m.matched_term}</strong></div>
                  <div className="fmc-bar"><div className="fmc-fill" style={{ width: `${c}%` }} /></div>
                  <div className="fmc-actions">
                    <button className="focus-btn" onClick={() => onFocusFile(m.file_path)}>
                      <MapPin size={10} /> Locate on map
                    </button>
                    <div className="thumb-row">
                      <button
                        className={`thumb-btn ${m.user_feedback === 'up' ? 'active' : ''}`}
                        title="Good mapping"
                        onClick={() => onFeedback(selectedIssue, m.file_path, "up")}
                      >
                        <ThumbsUp size={10} />
                      </button>
                      <button
                        className={`thumb-btn ${m.user_feedback === 'down' ? 'active' : ''}`}
                        title="Bad mapping"
                        onClick={() => onFeedback(selectedIssue, m.file_path, "down")}
                      >
                        <ThumbsDown size={10} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state">No confident file matches found for this issue (threshold ≥ 45%).</div>
        )}
      </div>
    </div>
  );
}

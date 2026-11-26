import { useState } from "react";
import { ArrowRight, GitBranch, Loader2, History, Trash2, Clock, RefreshCw } from "lucide-react";
import GithubIcon from "../ui/GithubIcon";

export default function LoadTab({ 
  repoUrl, setRepoUrl, activeRepo, graph, issues, busy, onIngest, onForceRefresh,
  user, history = [], onRemoveHistory, onSelectHistory, onMockLogin
}) {
  const [hoveredIndex, setHoveredIndex] = useState(null);

  const formatRelativeTime = (timestamp) => {
    if (!timestamp) return "";
    const diffMs = Date.now() - new Date(timestamp).getTime();
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.round(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.round(diffHours / 24);
    return `${diffDays}d ago`;
  };

  return (
    <div className="load-section">
      <div>
        <div className="load-section-title">Load a Repository</div>
        <p className="load-hint" style={{ marginBottom: 12 }}>
          Paste a GitHub repo URL to analyze its issues and map them to relevant source files.
        </p>
        <div className="input-row">
          <input
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/enter_repo_name_here"
            onKeyDown={(e) => e.key === "Enter" && onIngest()}
            disabled={busy === "ingest"}
          />
          <button 
            className="ingest-btn" 
            onClick={onIngest} 
            disabled={busy === "ingest" || !repoUrl.trim()}
          >
            {busy === "ingest" ? <Loader2 size={16} className="spinning" /> : <ArrowRight size={16} />}
            <span>Load</span>
          </button>
        </div>
      </div>

      {activeRepo && (
        <>
          <div className="divider" />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="field-label">Currently loaded repository</div>
            <div className="active-repo-card">
              <GitBranch size={18} style={{ color: "var(--accent-dark)", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="active-repo-name" title={`${activeRepo.owner}/${activeRepo.repo}`}>
                  {activeRepo.owner}/{activeRepo.repo}
                </div>
                <div className="active-repo-meta">
                  {graph.nodes.length} files mapped · {issues.length} open issues analyzed
                </div>
              </div>
              {onForceRefresh && (
                <button
                  type="button"
                  className="btn-history-load"
                  onClick={() => {
                    if (issues.length > 200 && !window.confirm(`Re-ingesting ${issues.length} open issues may take a moment. Refresh now?`)) {
                      return;
                    }
                    onForceRefresh();
                  }}
                  disabled={busy === "ingest"}
                  title="Re-fetch files and all open issues from GitHub"
                  style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                >
                  <RefreshCw size={12} className={busy === "ingest" ? "spinning" : ""} />
                  <span>Refresh now</span>
                </button>
              )}
              <a 
                href={`https://github.com/${activeRepo.owner}/${activeRepo.repo}`} 
                target="_blank" 
                rel="noreferrer"
                className="btn-prominent-github"
                title="View repository on GitHub"
                aria-label="View repository on GitHub"
              >
                <GithubIcon size={17} />
              </a>
            </div>
          </div>
        </>
      )}

      <div className="divider" />

      {/* ── Repository History Section ── */}
      <div className="history-section">
        <div className="history-header">
          <div className="history-title-wrap">
            <History size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
            <span className="field-label" style={{ margin: 0 }}>Repository History</span>
          </div>
          {user && history.length > 0 && (
            <span className="history-count-badge">{history.length} saved</span>
          )}
        </div>

        {user ? (
          history.length > 0 ? (
            <div className="history-list">
              {history.map((item, idx) => {
                const isActive = activeRepo && activeRepo.owner === item.owner && activeRepo.repo === item.repo;
                return (
                  <div 
                    key={item.url || idx}
                    className={`history-item-card ${isActive ? "history-item-active" : ""}`}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                  >
                    <div 
                      className="history-item-main"
                      onClick={() => onSelectHistory?.(item.url)}
                      title={`Load ${item.owner}/${item.repo}`}
                    >
                      <GitBranch size={13} className="history-branch-icon" />
                      <div className="history-info">
                        <span className="history-name">{item.owner}/{item.repo}</span>
                        <span className="history-time">
                          <Clock size={10} />
                          {formatRelativeTime(item.loadedAt)}
                          {item.filesCount != null && ` · ${item.filesCount} files`}
                        </span>
                      </div>
                    </div>

                    <div className="history-actions">
                      <button 
                        className="btn-history-load"
                        onClick={() => onSelectHistory?.(item.url)}
                        disabled={busy === "ingest"}
                        title={busy === "ingest" ? "Another repository is currently loading in background" : "Load this repository"}
                      >
                        {isActive ? "Active" : "Load"}
                      </button>
                      <button 
                        className="btn-history-delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveHistory?.(item.url);
                        }}
                        title="Remove from history"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="history-empty">
              <p>No repositories saved yet. Repositories you search while signed in will be pinned here.</p>
            </div>
          )
        ) : (
          /* Non-authenticated state: prompt to login to keep history */
          <div className="history-login-banner">
            <div className="history-login-text">
              <strong>Log in to keep history</strong>
              <p>Sign in with your GitHub account to preserve your repository history and quick-load recent projects.</p>
            </div>
            <div className="history-login-actions">
              <button
                type="button"
                className="btn-history-github-login"
                onClick={onMockLogin || (() => { window.location.href = "/api/auth/github/login"; })}
                style={{ cursor: "pointer", font: "inherit", border: "none" }}
              >
                <GithubIcon size={13} />
                <span>Sign in with GitHub</span>
              </button>
              {onMockLogin && (
                <button className="btn-history-demo-login" onClick={onMockLogin}>
                  Demo Login
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

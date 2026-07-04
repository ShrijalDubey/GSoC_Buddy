import { ArrowRight, GitBranch, Loader2 } from "lucide-react";

export default function LoadTab({ repoUrl, setRepoUrl, activeRepo, graph, issues, busy, onIngest }) {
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
            onKeyDown={(e) => e.key === "Enter" && onIngest()}
          />
          <button className="ingest-btn" onClick={onIngest} disabled={busy === "ingest" || !repoUrl.trim()}>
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
            <div className="active-repo-card">
              <GitBranch size={15} style={{ color: "var(--accent-dark)", flexShrink: 0 }} />
              <div>
                <div className="active-repo-name">{activeRepo.owner}/{activeRepo.repo}</div>
                <div className="active-repo-meta">{graph.nodes.length} files · {issues.length} issues</div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

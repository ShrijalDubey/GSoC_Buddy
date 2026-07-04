import { X, FileCode, GitBranch, Bug, ExternalLink, ArrowDownRight, ArrowUpRight, Clock } from "lucide-react";
import "../../styles/map.css";

/**
 * Floating panel showing per-file graph details when a node is clicked.
 * Props:
 *   node       - the graph node object (path, language, module, fan_in, fan_out, centrality, open_issue_count, last_commit)
 *   adjacency  - adjacency map {path -> {in: Set, out: Set}}
 *   issues     - full issues list (to find mapped issues)
 *   activeRepo - {owner, repo, default_branch}
 *   onClose    - callback to dismiss panel
 */
export default function NodeInfoPanel({ node, adjacency, issues, activeRepo, onClose }) {
  if (!node) return null;

  const entry = adjacency?.get(node.path) || { in: new Set(), out: new Set() };
  const importers = [...entry.in].slice(0, 8);
  const imports   = [...entry.out].slice(0, 8);

  const mappedIssues = (issues || []).filter((iss) =>
    iss.mappings?.some((m) => m.file_path === node.path)
  ).slice(0, 5);

  const branch = activeRepo?.default_branch || "main";
  const ghUrl = activeRepo
    ? `https://github.com/${activeRepo.owner}/${activeRepo.repo}/blob/${branch}/${node.path}`
    : null;

  const fileName = node.path.split("/").pop();
  const dirPath  = node.path.includes("/") ? node.path.split("/").slice(0, -1).join("/") : "";

  return (
    <div className="node-info-panel" role="dialog" aria-label="Node details">
      <div className="nip-header">
        <div className="nip-title-row">
          <FileCode size={15} />
          <span className="nip-filename">{fileName}</span>
        </div>
        <button className="nip-close" onClick={onClose} aria-label="Close"><X size={14} /></button>
      </div>

      {dirPath && <div className="nip-dir">{dirPath}</div>}

      <div className="nip-meta-grid">
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Module</span>
          <span className="nip-meta-val">{node.module || "root"}</span>
        </div>
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Language</span>
          <span className="nip-meta-val">{node.language || "—"}</span>
        </div>
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Fan-in</span>
          <span className="nip-meta-val">{node.fan_in ?? importers.length}</span>
        </div>
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Fan-out</span>
          <span className="nip-meta-val">{node.fan_out ?? imports.length}</span>
        </div>
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Centrality</span>
          <span className="nip-meta-val">{(node.centrality || 0).toFixed(3)}</span>
        </div>
        <div className="nip-meta-item">
          <span className="nip-meta-lbl">Open Issues</span>
          <span className="nip-meta-val nip-issues-val">{node.open_issue_count || 0}</span>
        </div>
      </div>

      {node.last_commit && (
        <div className="nip-last-commit">
          <Clock size={11} />
          <span>Last commit: {new Date(node.last_commit).toLocaleDateString()}</span>
        </div>
      )}

      {imports.length > 0 && (
        <div className="nip-section">
          <div className="nip-section-hdr"><ArrowUpRight size={12} /> Imports ({imports.length})</div>
          <div className="nip-path-list">
            {imports.map((p) => <div className="nip-path-item" key={p}>{p.split("/").pop()}</div>)}
          </div>
        </div>
      )}

      {importers.length > 0 && (
        <div className="nip-section">
          <div className="nip-section-hdr"><ArrowDownRight size={12} /> Imported by ({importers.length})</div>
          <div className="nip-path-list">
            {importers.map((p) => <div className="nip-path-item" key={p}>{p.split("/").pop()}</div>)}
          </div>
        </div>
      )}

      {mappedIssues.length > 0 && (
        <div className="nip-section">
          <div className="nip-section-hdr"><Bug size={12} /> Linked Issues</div>
          <div className="nip-issues-list">
            {mappedIssues.map((iss) => (
              <div className="nip-issue-item" key={iss.id}>
                <GitBranch size={10} />
                <span>#{iss.number} {iss.title.slice(0, 42)}{iss.title.length > 42 ? "…" : ""}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {ghUrl && (
        <a className="nip-open-gh" href={ghUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={12} /> Open on GitHub
        </a>
      )}
    </div>
  );
}

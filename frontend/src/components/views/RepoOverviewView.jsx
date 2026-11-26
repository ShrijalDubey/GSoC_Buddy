import { useMemo } from "react";
import {
  FolderGit2,
  ListTodo,
  FileCode,
  ExternalLink,
  Sparkles,
  Layers,
  Heart,
  TrendingUp,
  Award,
  ArrowRight,
  GitFork,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";

export default function RepoOverviewView({
  activeRepo,
  graph,
  issues,
  health,
  onOpenIssues,
  onExplainRepo,
}) {
  if (!activeRepo) return null;

  // Identify first-PR friendly issues count
  const firstPrIssues = useMemo(() => {
    return (issues || []).filter(
      (iss) => (iss.first_pr_confidence || 0) >= 0.55 || iss.difficulty === "easy"
    );
  }, [issues]);

  // Identify duplicate clusters
  const duplicateIssues = useMemo(() => {
    return (issues || []).filter(
      (iss) => iss.group && iss.group !== "open"
    );
  }, [issues]);

  // Identify high-centrality / entry point files
  const topEntryFiles = useMemo(() => {
    if (!graph?.nodes) return [];
    // Sort nodes by connectivity / degree or in-links
    const degreeMap = {};
    for (const link of graph.links || []) {
      const s = typeof link.source === "object" ? link.source.id : link.source;
      const t = typeof link.target === "object" ? link.target.id : link.target;
      degreeMap[s] = (degreeMap[s] || 0) + 1;
      degreeMap[t] = (degreeMap[t] || 0) + 1;
    }

    return [...graph.nodes]
      .map((node) => ({
        ...node,
        degree: degreeMap[node.id] || 0,
      }))
      .sort((a, b) => b.degree - a.degree)
      .filter(f => f.degree > 0)
      .slice(0, 8);
  }, [graph]);

  const healthScore = health?.overall_score || health?.score || 0;
  const hasAnyMetrics =
    (graph?.nodes?.length > 0) ||
    (graph?.links?.length > 0) ||
    (issues?.length > 0) ||
    (firstPrIssues.length > 0) ||
    (duplicateIssues.length > 0) ||
    (healthScore > 0);

  return (
    <div className="repo-overview-container">
      {/* Repo Hero Header */}
      <div className="repo-overview-hero">
        <div className="repo-hero-title-row">
          <div className="repo-title-wrap">
            <span className="repo-badge-label">Repository Ingested</span>
            <h1 className="repo-hero-name">
              <span className="repo-owner">{activeRepo.owner}</span>
              <span className="repo-sep">/</span>
              <span className="repo-name">{activeRepo.repo}</span>
            </h1>
          </div>

          <a
            href={`https://github.com/${activeRepo.owner}/${activeRepo.repo}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-github-external"
            title="Open on GitHub"
          >
            <GithubIcon size={14} />
            <span>GitHub</span>
            <ExternalLink size={12} />
          </a>
        </div>

        {activeRepo.description && (
          <p className="repo-hero-desc">{activeRepo.description}</p>
        )}

        <div className="repo-hero-actions-bar">
          <button
            type="button"
            className="btn-overview-primary"
            onClick={onOpenIssues}
          >
            <ListTodo size={14} />
            <span>Browse {issues?.length || 0} Issues</span>
            <ArrowRight size={14} />
          </button>

          {onExplainRepo && (
            <button
              type="button"
              className="btn-overview-secondary"
              onClick={onExplainRepo}
            >
              <Sparkles size={14} />
              <span>Explain this repo</span>
            </button>
          )}
        </div>
      </div>

      {/* Amount of Info Fetched Metrics Grid */}
      {hasAnyMetrics && (
      <div className="overview-metrics-section">
        <h2 className="overview-section-title">
          <TrendingUp size={16} />
          <span>Ingested Information & Codebase Metrics</span>
        </h2>

        <div className="overview-metrics-grid">
          {(graph?.nodes?.length > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap blue">
              <FileCode size={18} />
            </div>
            <div className="metric-info">
              <span className="metric-value">{graph?.nodes?.length || 0}</span>
              <span className="metric-label">Files Analyzed & Indexed</span>
            </div>
          </div>
          )}

          {(graph?.links?.length > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap amber">
              <GitFork size={18} style={{ transform: "rotate(90deg)" }} />
            </div>
            <div className="metric-info">
              <span className="metric-value">{graph?.links?.length || 0}</span>
              <span className="metric-label">Dependency Edges Mapped</span>
            </div>
          </div>
          )}

          {(issues?.length > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap green">
              <ListTodo size={18} />
            </div>
            <div className="metric-info">
              <span className="metric-value">{issues?.length || 0}</span>
              <span className="metric-label">Open Issues Triaged</span>
            </div>
          </div>
          )}

          {(firstPrIssues.length > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap yellow">
              <Award size={18} />
            </div>
            <div className="metric-info">
              <span className="metric-value">{firstPrIssues.length}</span>
              <span className="metric-label">First-PR Friendly Issues</span>
            </div>
          </div>
          )}

          {(duplicateIssues.length > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap purple">
              <Layers size={18} />
            </div>
            <div className="metric-info">
              <span className="metric-value">{duplicateIssues.length}</span>
              <span className="metric-label">Duplicate Clusters Detected</span>
            </div>
          </div>
          )}

          {(healthScore > 0) && (
          <div className="overview-metric-card">
            <div className="metric-icon-wrap red">
              <Heart size={18} />
            </div>
            <div className="metric-info">
              <span className="metric-value">
                {healthScore}/100
              </span>
              <span className="metric-label">Maintainability & Health</span>
            </div>
          </div>
          )}
        </div>
      </div>
      )}

      {/* Core Architectural Entry Points */}
      {topEntryFiles.length > 0 && (
        <div className="overview-entry-files-section">
          <h2 className="overview-section-title">
            <FolderGit2 size={16} />
            <span>Core Architectural Entry Points & High-Centrality Modules</span>
          </h2>
          <p className="overview-section-desc">
            These files have the highest number of cross-file connections and imports across the repository.
          </p>

          <div className="entry-files-grid">
            {topEntryFiles.map((file, idx) => (
              <div
                key={file.id || idx}
                className="entry-file-card"
              >
                <div className="entry-file-main">
                  <FileCode size={14} className="entry-file-icon" />
                  <span className="entry-file-path">{file.id || file.path}</span>
                </div>
                <div className="entry-file-meta">
                  <span className="entry-file-degree">
                    {file.degree} connections
                  </span>
                  {file.module && (
                    <span className="entry-file-module">{file.module}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo } from "react";
import { Filter } from "lucide-react";
import { escapeText } from "../utils/sanitize";

const DIFFICULTIES = ["all", "easy", "medium", "hard"];

export default function IssueSidebar({ issues, selectedIssue, onSelectIssue, filters, onFiltersChange }) {
  const filteredIssues = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    let list = issues.filter((issue) => {
      if (filters.difficulty !== "all" && issue.difficulty !== filters.difficulty) return false;
      if (filters.availableOnly && !issue.is_stale) return false;
      if (filters.label && !issue.labels.some((label) => label.toLowerCase().includes(filters.label.toLowerCase()))) {
        return false;
      }
      if (!q) return true;
      return (
        issue.title.toLowerCase().includes(q) ||
        issue.labels.join(" ").toLowerCase().includes(q) ||
        issue.mappings.some((mapping) => mapping.file_path.toLowerCase().includes(q))
      );
    });

    list = [...list].sort((a, b) => {
      if (filters.sort === "confidence") return (b.first_pr_confidence || 0) - (a.first_pr_confidence || 0);
      if (filters.sort === "difficulty") {
        const order = { easy: 0, medium: 1, hard: 2 };
        return order[a.difficulty] - order[b.difficulty];
      }
      return b.number - a.number;
    });

    return list;
  }, [issues, filters]);

  return (
    <aside className="issue-pane">
      <div className="pane-head">
        <div className="panel-title">
          <Filter size={16} />
          <h2>Issues</h2>
        </div>
        <span className="count-badge">{filteredIssues.length}</span>
      </div>

      <div className="issue-filters">
        <input
          value={filters.query}
          onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })}
          placeholder="Search title, label, file…"
        />
        <div className="control-grid">
          <select
            value={filters.difficulty}
            onChange={(event) => onFiltersChange({ ...filters, difficulty: event.target.value })}
          >
            {DIFFICULTIES.map((level) => (
              <option key={level} value={level}>{level === "all" ? "All difficulty" : level}</option>
            ))}
          </select>
          <select
            value={filters.sort}
            onChange={(event) => onFiltersChange({ ...filters, sort: event.target.value })}
          >
            <option value="confidence">Sort: confidence</option>
            <option value="difficulty">Sort: difficulty</option>
            <option value="number">Sort: number</option>
          </select>
        </div>
        <input
          value={filters.label}
          onChange={(event) => onFiltersChange({ ...filters, label: event.target.value })}
          placeholder="Filter by label"
        />
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={filters.availableOnly}
            onChange={(event) => onFiltersChange({ ...filters, availableOnly: event.target.checked })}
          />
          Secretly available (stale)
        </label>
      </div>

      <div className="issue-list">
        {filteredIssues.map((issue) => (
          <button
            key={issue.id}
            type="button"
            className={`issue-row ${selectedIssue?.id === issue.id ? "active" : ""}`}
            onClick={() => onSelectIssue(issue)}
          >
            <div className="issue-row-top">
              <span className="issue-number">#{issue.number}</span>
              <span className={`pill ${issue.difficulty}`}>{issue.difficulty}</span>
              {issue.is_stale && <span className="pill amber">available</span>}
            </div>
            <span className="issue-title">{escapeText(issue.title)}</span>
            <div className="issue-row-meta">
              <span>{Math.round((issue.first_pr_confidence || 0) * 100)}% fit</span>
              <span>{issue.mappings.length} file(s)</span>
            </div>
          </button>
        ))}
        {!filteredIssues.length && <p className="muted empty-copy">No issues match these filters.</p>}
      </div>
    </aside>
  );
}

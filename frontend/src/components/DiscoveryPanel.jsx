import { Search, Star, GitFork, CircleDot } from "lucide-react";

export default function DiscoveryPanel({
  filters,
  onFilterChange,
  onDiscover,
  repoUrl,
  onRepoUrlChange,
  onIngest,
  repos,
  busy,
}) {
  return (
    <>
      <section className="panel">
        <div className="panel-title">
          <Search size={16} />
          <h2>Discovery</h2>
        </div>

        <label>
          Language
          <input
            value={filters.language}
            onChange={(event) => onFilterChange("language", event.target.value)}
            placeholder="Python, TypeScript…"
          />
        </label>

        <label>
          Topic
          <input
            value={filters.topic}
            onChange={(event) => onFilterChange("topic", event.target.value)}
            placeholder="web, cli, api…"
          />
        </label>

        <div className="control-grid">
          <label>
            Activity
            <select value={filters.activity} onChange={(event) => onFilterChange("activity", event.target.value)}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            Size
            <select value={filters.size} onChange={(event) => onFilterChange("size", event.target.value)}>
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </label>
        </div>

        <label className="toggle-row">
          <input
            type="checkbox"
            checked={filters.min_good_first > 0}
            onChange={(event) => onFilterChange("min_good_first", event.target.checked ? 1 : 0)}
          />
          Beginner-friendly repos
        </label>

        <button type="button" className="primary-button" onClick={onDiscover} disabled={busy === "discover"}>
          <Search size={16} />
          {busy === "discover" ? "Searching…" : "Discover repos"}
        </button>
      </section>

      <section className="panel">
        <div className="panel-title">
          <CircleDot size={16} />
          <h2>Direct load</h2>
        </div>
        <label>
          GitHub URL
          <input
            value={repoUrl}
            onChange={(event) => onRepoUrlChange(event.target.value)}
            placeholder="https://github.com/owner/repo"
          />
        </label>
        <button type="button" className="primary-button" onClick={() => onIngest()} disabled={busy === "ingest"}>
          {busy === "ingest" ? "Ingesting…" : "Load repository"}
        </button>
      </section>

      {repos.length > 0 && (
        <section className="panel repo-results-panel">
          <div className="panel-title">
            <h2>Results</h2>
            <span className="count-badge">{repos.length}</span>
          </div>
          <div className="repo-results">
            {repos.map((repo) => (
              <button key={repo.url} type="button" className="repo-row" onClick={() => onIngest(repo.url)}>
                <div className="repo-row-head">
                  <strong>{repo.owner}/{repo.name}</strong>
                  <span className="lang-chip">{repo.language}</span>
                </div>
                <p className="repo-desc">{repo.description || "No description"}</p>
                <div className="repo-meta">
                  <span><Star size={12} /> {repo.stars}</span>
                  <span><GitFork size={12} /> {repo.forks}</span>
                  <span>{repo.open_issues_count} issues</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

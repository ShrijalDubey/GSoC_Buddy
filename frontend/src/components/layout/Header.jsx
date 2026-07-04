import { Braces, Sparkles } from "lucide-react";
import logo from "../../assets/logo.png";

export default function Header({ activeRepo, graph, issues, onExportJson, onExplainRepo, explaining, user, onLogout }) {
  return (
    <header className="top-header">
      <div className="header-left">
        <img src={logo} className="brand-logo-img" alt="Atlo logo" />
        <span className="brand-name">Atlo - Graph The Issues</span>

        {activeRepo && (
          <div className="repo-pill">
            <span>{activeRepo.owner}</span>
            <span className="repo-pill-sep">/</span>
            <span className="name">{activeRepo.repo}</span>
          </div>
        )}

        {activeRepo && <span className="stats-chip">{graph.nodes.length} files · {issues.length} issues</span>}
      </div>

      <div className="header-actions">
        <button className="btn-header btn-ghost" onClick={onExportJson} disabled={!activeRepo}>
          <Braces size={12} /> Export JSON
        </button>
        <button className="btn-header btn-accent" onClick={onExplainRepo} disabled={!activeRepo || explaining}>
          <Sparkles size={12} /> {explaining ? "Explaining…" : "Explain Repo"}
        </button>

        {user ? (
          <div className="user-dropdown">
            <img src={user.avatar_url} className="user-avatar" alt={user.login} />
            <div className="dropdown-menu">
              <span className="dropdown-username">{user.name || user.login}</span>
              <button className="dropdown-item" onClick={onLogout}>Logout</button>
            </div>
          </div>
        ) : (
          <a href="http://127.0.0.1:8000/api/auth/github/login" className="btn-header btn-ghost" style={{ textDecoration: "none" }}>
            Sign in with GitHub
          </a>
        )}
      </div>
    </header>
  );
}

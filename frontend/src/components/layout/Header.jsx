import { Braces, Sparkles, FileText, Share2, Sun, Moon } from "lucide-react";
import logo from "../../assets/logo.png";
import wLogo from "../../assets/wLogo.png";

export default function Header({ 
  activeRepo, graph, issues, onExportJson, onExportHtml, onShareLink, 
  onExplainRepo, explaining, user, onLogout, theme, onToggleTheme
}) {
  return (
    <header className="top-header">
      <div className="header-left">
        <img src={theme === "dark" ? wLogo : logo} className="brand-logo-img" alt="Atlo logo" />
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
        {activeRepo && (
          <>
            <button className="btn-header btn-ghost" onClick={onExportJson} title="Export context as JSON">
              <Braces size={12} /> Export JSON
            </button>
            <button className="btn-header btn-ghost" onClick={onExportHtml} title="Export context as static HTML report">
              <FileText size={12} /> Export HTML
            </button>
            <button className="btn-header btn-ghost" onClick={onShareLink} title="Copy shareable read-only hosted link">
              <Share2 size={12} /> Share Link
            </button>
          </>
        )}
        <button className="btn-header btn-accent" onClick={onExplainRepo} disabled={!activeRepo || explaining}>
          <Sparkles size={12} /> {explaining ? "Explaining…" : "Explain Repo"}
        </button>

        <button 
          className="btn-header btn-ghost" 
          onClick={onToggleTheme} 
          title={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
          style={{ width: "32px", height: "32px", borderRadius: "50%", padding: 0, justifyContent: "center", display: "inline-flex" }}
        >
          {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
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

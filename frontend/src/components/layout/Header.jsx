import { useState, useRef, useEffect } from "react";
import { Sparkles, Braces, FileText, Share2, ChevronDown, LogOut, Layers } from "lucide-react";
import GithubIcon from "../ui/GithubIcon";
import logo from "../../assets/logo.png";

export default function Header({ 
  activeRepo, graph, issues, onExportJson, onExportHtml, onShareLink, 
  onExplainRepo, explaining, user, onLogout, onMockLogin
}) {
  const [exportOpen, setExportOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const exportRef = useRef(null);
  const userMenuRef = useRef(null);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header className="top-header">
      <div className="header-left">
        <a href="/" className="brand-link" title="GSoC Buddy — Open Source Contributor Assistant">
          <img src={logo} className="brand-logo-img" alt="GSoC Buddy logo" />
          <div className="brand-title-wrap">
            <span className="brand-name">GSoC Buddy</span>
          </div>
        </a>

        {activeRepo && (
          <div className="repo-pill" title={`${activeRepo.owner}/${activeRepo.repo}`}>
            <span>{activeRepo.owner}</span>
            <span className="repo-pill-sep">/</span>
            <span className="name">{activeRepo.repo}</span>
          </div>
        )}

        {activeRepo && (
          <span className="stats-chip">
            {graph.nodes.length} files · {issues.length} issues
          </span>
        )}
      </div>

      <div className="header-actions">
        {/* Explain Repo Button - GSoC Signature Yellow */}
        <button 
          className="btn-header btn-explain-repo" 
          onClick={onExplainRepo} 
          disabled={!activeRepo || explaining}
          title="Explain repository architecture, tech stack & entry points with AI"
        >
          <Sparkles size={13} className={explaining ? "spinning" : ""} />
          <span>{explaining ? "Analyzing..." : "Explain Repo"}</span>
        </button>

        {/* Grouped Export & Share Dropdown */}
        {activeRepo && (
          <div className="export-dropdown" ref={exportRef}>
            <button 
              className="btn-header btn-header-ghost" 
              onClick={() => setExportOpen((prev) => !prev)}
              title="Export repository context or copy shareable link"
            >
              <Share2 size={13} />
              <span>Export & Share</span>
              <ChevronDown size={11} style={{ transform: exportOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
            </button>

            {exportOpen && (
              <div className="export-menu">
                <button 
                  className="export-menu-item" 
                  onClick={() => { setExportOpen(false); onExportJson(); }}
                >
                  <Braces size={13} style={{ color: "var(--text-muted)" }} />
                  <span>Export JSON Context</span>
                </button>
                <button 
                  className="export-menu-item" 
                  onClick={() => { setExportOpen(false); onExportHtml(); }}
                >
                  <FileText size={13} style={{ color: "var(--text-muted)" }} />
                  <span>Export HTML Report</span>
                </button>
                <div style={{ height: "1px", background: "var(--border)", margin: "4px 0" }} />
                <button 
                  className="export-menu-item" 
                  onClick={() => { setExportOpen(false); onShareLink(); }}
                >
                  <Share2 size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
                  <span>Copy Shareable Link</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* GitHub Auth / Profile */}
        {user ? (
          <div className="user-dropdown" ref={userMenuRef}>
            <div 
              className="user-avatar-wrap" 
              onClick={() => setUserMenuOpen((prev) => !prev)}
              title={`Logged in as ${user.login}`}
            >
              <img src={user.avatar_url} className="user-avatar" alt={user.login} />
              <span className="user-name-label">{user.login}</span>
              <ChevronDown size={11} style={{ color: "var(--text-muted)" }} />
            </div>

            {userMenuOpen && (
              <div className="user-menu">
                <div className="user-menu-header">
                  <span className="user-menu-name">{user.name || user.login}</span>
                  <span className="user-menu-handle">@{user.login}</span>
                </div>
                <button 
                  className="user-menu-item" 
                  onClick={() => { setUserMenuOpen(false); onLogout(); }}
                >
                  <LogOut size={13} />
                  <span>Log out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <a 
              href="/api/auth/github/login" 
              className="btn-github-login" 
              title="Sign in with your GitHub account to save repo history and claim issues"
            >
              <GithubIcon size={13} />
              <span>Sign in with GitHub</span>
            </a>
            {onMockLogin && (
              <button 
                className="btn-demo-login" 
                onClick={onMockLogin}
                title="Instant mock login for local testing without OAuth redirect"
              >
                Demo Login
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

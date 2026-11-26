import { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  Braces,
  FileText,
  Share2,
  ChevronDown,
  LogOut,
  BookmarkCheck,
  User,
  Loader2,
  ExternalLink,
  Moon,
  Sun,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";
import logo from "../../assets/logo.png";

const STAGE_LABELS = {
  queued: "Queued...",
  fetching_metadata: "Fetching repo metadata...",
  fetching_files: "Fetching file tree...",
  downloading_contents: "Downloading files...",
  building_graph: "Building architecture graph...",
  mapping_issues: "Mapping issues to files...",
  calculating_signals: "Computing signals...",
  completed: "Ingestion complete!",
  failed: "Ingestion failed",
};

export default function Header({
  activeRepo,
  graph,
  issues,
  onExportJson,
  onExportHtml,
  onShareLink,
  onExplainRepo,
  explaining,
  user,
  onLogout,
  onMockLogin,
  onOpenClaims,
  onOpenProfile,
  isIngesting,
  ingestStatus,
  loadingRepoUrl,
  onboardingIncomplete,
  onOpenOnboarding,
  darkMode,
  onToggleDark,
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
        <a
          href="/"
          className="brand-link"
          title="GSoC Buddy — Open Source Contributor Assistant"
        >
          <img src={logo} className="brand-logo-img" alt="GSoC Buddy logo" />
          <div className="brand-title-wrap">
            <span className="brand-name">GSoC Buddy</span>
          </div>
        </a>

        {/* Background Ingestion Status Pill */}
        {isIngesting && (
          <div
            className="header-ingest-pill"
            title="Ingestion running in background. You can explore GSoC orgs and other features while this runs."
          >
            <Loader2 size={16} className="spinning" />
            <span className="ingest-pill-repo">
              {loadingRepoUrl ? loadingRepoUrl.replace(/^https?:\/\/github\.com\//, "") : "Repository"}
            </span>
            <span className="ingest-pill-sep">·</span>
            <span className="ingest-pill-stage">
              {STAGE_LABELS[ingestStatus?.stage] || "Ingesting..."}
            </span>
            <span className="ingest-pill-progress">
              {ingestStatus?.progress || 0}%
            </span>
            <span className="ingest-pill-bg-note">
              (background)
            </span>
          </div>
        )}

        {activeRepo && !isIngesting && (
          <div className="repo-pill" title={`${activeRepo.owner}/${activeRepo.repo}`}>
            <span>{activeRepo.owner}</span>
            <span className="repo-pill-sep">/</span>
            <span className="name">{activeRepo.repo}</span>
          </div>
        )}

        {activeRepo && !isIngesting && (
          <span className="stats-chip">
            {graph.nodes.length} files · {issues.length} issues
          </span>
        )}

        {/* Profile nudge pill */}
        {onboardingIncomplete && (
          <button
            type="button"
            className="header-profile-nudge"
            onClick={onOpenOnboarding || onOpenProfile}
            title="Complete your personalized questions for tailored issue recommendations"
          >
            <Sparkles size={12} />
            <span>Complete personalized questions</span>
          </button>
        )}
      </div>

      <div className="header-actions">
        {/* Dark mode toggle */}
        {onToggleDark && (
          <button
            type="button"
            className="btn-dark-toggle"
            onClick={onToggleDark}
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          >
            {darkMode ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        )}

        {/* Prominent GitHub Button: Just the icon, no text */}
        <a
          href={
            activeRepo
              ? `https://github.com/${activeRepo.owner}/${activeRepo.repo}`
              : "https://github.com/ShrijalDubey/Atlo"
          }
          target="_blank"
          rel="noopener noreferrer"
          className="btn-header-github"
          title={
            activeRepo
              ? `Open ${activeRepo.owner}/${activeRepo.repo} repository on GitHub`
              : "Open GSoC Buddy repository on GitHub"
          }
          aria-label={
            activeRepo
              ? `Open ${activeRepo.owner}/${activeRepo.repo} repository on GitHub`
              : "Open GSoC Buddy repository on GitHub"
          }
        >
          <GithubIcon size={18} />
        </a>

        {/* Grouped Export & Share Dropdown */}
        {activeRepo && (
          <div className="export-dropdown" ref={exportRef}>
            <button
              className="btn-header btn-header-ghost"
              onClick={() => setExportOpen((prev) => !prev)}
              title="Export repository context"
            >
              <Share2 size={16} />
              <span>Export</span>
              <ChevronDown
                size={11}
                style={{
                  transform: exportOpen ? "rotate(180deg)" : "none",
                  transition: "transform 0.15s",
                }}
              />
            </button>

            {exportOpen && (
              <div className="export-menu">
                <button
                  className="export-menu-item"
                  onClick={() => {
                    setExportOpen(false);
                    onExportJson();
                  }}
                >
                  <Braces size={16} style={{ color: "var(--text-muted)" }} />
                  <span>Export JSON Context</span>
                </button>
                <button
                  className="export-menu-item"
                  onClick={() => {
                    setExportOpen(false);
                    onExportHtml();
                  }}
                >
                  <FileText size={16} style={{ color: "var(--text-muted)" }} />
                  <span>Export HTML Report</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Account Dropdown Menu (Claims, Profile, Login/Logout) */}
        {user ? (
          <div className="user-dropdown" ref={userMenuRef}>
            <div
              className="user-avatar-wrap"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              title={`Account: ${user.login}`}
            >
              <img src={user.avatar_url} className="user-avatar" alt={user.login} />
              <span className="user-name-label">{user.login}</span>
              <ChevronDown size={14} style={{ color: "var(--text-muted)" }} />
            </div>

            {userMenuOpen && (
              <div className="user-menu">
                <div className="user-menu-header">
                  <span className="user-menu-name">{user.name || user.login}</span>
                  <span className="user-menu-handle">@{user.login}</span>
                </div>

                <button
                  type="button"
                  className="user-menu-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    if (onOpenClaims) onOpenClaims();
                  }}
                >
                  <BookmarkCheck size={16} />
                  <span>My Claims</span>
                </button>

                <button
                  type="button"
                  className="user-menu-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    if (onOpenProfile) onOpenProfile();
                  }}
                >
                  <User size={17} />
                  <span>Contributor Profile</span>
                </button>

                <div className="user-menu-divider" />

                <button
                  type="button"
                  className="user-menu-item user-menu-logout"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onLogout();
                  }}
                >
                  <LogOut size={16} />
                  <span>Log out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <div className="user-dropdown" ref={userMenuRef}>
              <div
                className="user-avatar-wrap guest-account-btn"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                title="Account menu (Claims, Profile)"
              >
                <User size={17} style={{ color: "var(--text-secondary)" }} />
                <span className="user-name-label">Account</span>
                <ChevronDown size={14} style={{ color: "var(--text-muted)" }} />
              </div>

              {userMenuOpen && (
                <div className="user-menu">
                  <div className="user-menu-header">
                    <span className="user-menu-name">Guest Contributor</span>
                    <span className="user-menu-handle">Not signed in</span>
                  </div>

                  <button
                    type="button"
                    className="user-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (onOpenClaims) onOpenClaims();
                    }}
                  >
                    <BookmarkCheck size={16} />
                    <span>My Claims</span>
                  </button>

                  <button
                    type="button"
                    className="user-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (onOpenProfile) onOpenProfile();
                    }}
                  >
                    <User size={17} />
                    <span>Contributor Profile</span>
                  </button>

                  <div className="user-menu-divider" />

                  {onMockLogin && (
                    <button
                      type="button"
                      className="user-menu-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onMockLogin();
                      }}
                    >
                      <Sparkles size={16} style={{ color: "var(--gsoc-yellow-active)" }} />
                      <span>Instant Sign In (@ShrijalDubey)</span>
                    </button>
                  )}

                  <a
                    href="/api/auth/github/login"
                    className="user-menu-item"
                    style={{ textDecoration: "none" }}
                  >
                    <GithubIcon size={16} />
                    <span>Sign in with GitHub (OAuth)</span>
                  </a>
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn-github-login"
              onClick={async () => {
                if (onMockLogin) {
                  await onMockLogin();
                } else {
                  window.location.href = "/api/auth/github/login";
                }
              }}
              title="Sign in with your GitHub account to save repo history and claim issues"
            >
              <GithubIcon size={16} />
              <span>Sign in</span>
            </button>
          </div>
        )}
      </div>

      {/* Top Persistent Background Ingestion Progress Bar */}
      {isIngesting && (
        <div className="header-progress-track">
          <div
            className="header-progress-bar"
            style={{ width: `${Math.max(6, ingestStatus?.progress || 0)}%` }}
          />
        </div>
      )}
    </header>
  );
}

import { useState, useEffect, useMemo } from "react";
import {
  BookmarkCheck,
  Bookmark,
  ExternalLink,
  GitFork,
  Search,
  Clock,
  CircleDot,
  RefreshCw,
  Code2,
  Trash2,
  Sparkles,
  Compass,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";

function formatRelativeTime(isoString) {
  if (!isoString) return "";
  try {
    const date = new Date(isoString);
    const now = new Date();
    const diffSec = Math.floor((now - date) / 1000);
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export default function ClaimsTab({
  user,
  flash,
  activeRepo,
  onOpenClaim,
  onSelectTab,
  onMockLogin,
}) {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [repoFilter, setRepoFilter] = useState("all");
  const [diffFilter, setDiffFilter] = useState("all");
  const [unclaimingId, setUnclaimingId] = useState(null);

  // Load claims from backend API
  const fetchClaims = async () => {
    if (!user) {
      setClaims([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/user/claims", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setClaims(data.claims || []);
      } else {
        setClaims([]);
      }
    } catch (e) {
      console.error("Failed to fetch user claims:", e);
      setClaims([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClaims();
  }, [user]);

  // Handle unclaiming an issue
  const handleUnclaim = async (claim) => {
    setUnclaimingId(claim.issue_id);
    try {
      const res = await fetch(`/api/issues/${claim.issue_id}/claim`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setClaims((prev) => prev.filter((c) => c.issue_id !== claim.issue_id));
        flash(`Unclaimed issue #${claim.issue_number || claim.issue_id}`);
      } else {
        flash("Failed to unclaim issue", "error");
      }
    } catch {
      flash("Network error while unclaiming issue", "error");
    } finally {
      setUnclaimingId(null);
    }
  };

  // Distinct repositories list for filtering
  const distinctRepos = useMemo(() => {
    const map = new Map();
    claims.forEach((c) => {
      const key = `${c.repo_owner}/${c.repo_name}`;
      if (c.repo_owner && c.repo_name && !map.has(key)) {
        map.set(key, { owner: c.repo_owner, repo: c.repo_name, label: key });
      }
    });
    return Array.from(map.values());
  }, [claims]);

  // Filtered claims list
  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      if (repoFilter !== "all") {
        const key = `${c.repo_owner}/${c.repo_name}`.toLowerCase();
        if (key !== repoFilter.toLowerCase()) return false;
      }
      if (diffFilter !== "all") {
        if ((c.difficulty || "medium").toLowerCase() !== diffFilter.toLowerCase()) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const numStr = String(c.issue_number || c.issue_id);
        const titleStr = (c.issue_title || "").toLowerCase();
        const repoStr = `${c.repo_owner}/${c.repo_name}`.toLowerCase();
        const labelsStr = (c.labels || []).join(" ").toLowerCase();
        return (
          numStr.includes(q) ||
          titleStr.includes(q) ||
          repoStr.includes(q) ||
          labelsStr.includes(q)
        );
      }
      return true;
    });
  }, [claims, repoFilter, diffFilter, search]);

  // If user is not logged in
  if (!user) {
    return (
      <div className="claims-tab panel-tab-content">
        <div className="claims-unauth-card">
          <div className="cuc-icon-wrap">
            <BookmarkCheck size={32} />
          </div>
          <h3 className="cuc-title">Track Your Claimed Issues</h3>
          <p className="cuc-desc">
            Sign in with GitHub to claim beginner-friendly issues across any open-source
            repositories and organize your GSoC contribution workflow in one place.
          </p>
          <div className="cuc-actions">
            <button
              type="button"
              className="btn-claims-github-login"
              onClick={onMockLogin || (() => { window.location.href = "/api/auth/github/login"; })}
              style={{ cursor: "pointer", font: "inherit", border: "none" }}
            >
              <GithubIcon size={14} /> Sign in with GitHub
            </button>
            {onMockLogin && (
              <button
                type="button"
                className="btn-history-mock-login"
                onClick={onMockLogin}
              >
                Demo Contributor Login
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="claims-tab panel-tab-content">
      {/* Header & Stats Banner */}
      <div className="claims-header">
        <div className="claims-header-top">
          <div className="cht-title-wrap">
            <h3 className="section-title">Claimed Issues</h3>
            <span className="claims-total-pill">{claims.length} Claimed</span>
          </div>
          <button
            type="button"
            className="claims-refresh-btn"
            onClick={fetchClaims}
            title="Refresh claimed issues"
            disabled={loading}
          >
            <RefreshCw size={12} className={loading ? "spin-icon" : ""} />
          </button>
        </div>
        <p className="section-desc">
          Issues you have marked to work on across all repositories.
        </p>
      </div>

      {/* Metrics Row */}
      {claims.length > 0 && (
        <div className="claims-stats-grid">
          <div className="c-stat-box">
            <span className="c-stat-val">{claims.length}</span>
            <span className="c-stat-lbl">Active Claims</span>
          </div>
          <div className="c-stat-box">
            <span className="c-stat-val">{distinctRepos.length}</span>
            <span className="c-stat-lbl">Repositories</span>
          </div>
          <div className="c-stat-box">
            <span className="c-stat-val">
              {claims.filter((c) => c.difficulty === "easy").length}
            </span>
            <span className="c-stat-lbl">Beginner Easy</span>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      {claims.length > 0 && (
        <div className="claims-toolbar">
          <div className="search-wrap">
            <Search size={13} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, repo, #number..."
            />
          </div>

          <div className="claims-filter-row">
            <select
              value={repoFilter}
              onChange={(e) => setRepoFilter(e.target.value)}
              className="claims-select"
            >
              <option value="all">All Repositories ({distinctRepos.length})</option>
              {distinctRepos.map((r) => (
                <option key={r.label} value={r.label}>
                  {r.label}
                </option>
              ))}
            </select>

            <select
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
              className="claims-select"
            >
              <option value="all">All Levels</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>
      )}

      {/* Claims List */}
      <div className="claims-list">
        {loading ? (
          <div className="claims-loading-wrap">
            <RefreshCw size={18} className="spin-icon" />
            <span>Loading your claimed issues...</span>
          </div>
        ) : filteredClaims.length > 0 ? (
          filteredClaims.map((claim) => {
            const isCurrentRepo =
              activeRepo &&
              activeRepo.owner.toLowerCase() === (claim.repo_owner || "").toLowerCase() &&
              activeRepo.repo.toLowerCase() === (claim.repo_name || "").toLowerCase();

            const conf = Math.round((claim.first_pr_confidence || 0) * 100);
            const relativeClaimed = formatRelativeTime(claim.claimed_at);
            const ghUrl = `https://github.com/${claim.repo_owner}/${claim.repo_name}/issues/${claim.issue_number}`;
            const csUrl = `https://codespaces.new/${claim.repo_owner}/${claim.repo_name}`;

            return (
              <div
                key={`${claim.repo_id}-${claim.issue_id}`}
                className={`claim-card ${isCurrentRepo ? "claim-card-current" : ""}`}
              >
                {/* Top: Repo name & claim time */}
                <div className="cc-header">
                  <div
                    className="cc-repo-badge"
                    title={`Repository: ${claim.repo_owner}/${claim.repo_name}`}
                  >
                    <GitFork size={11} />
                    <span className="cc-repo-name">
                      {claim.repo_owner}/{claim.repo_name}
                    </span>
                  </div>
                  {relativeClaimed && (
                    <span className="cc-time" title={claim.claimed_at}>
                      <Clock size={10} /> {relativeClaimed}
                    </span>
                  )}
                </div>

                {/* Middle: Issue Title & Number */}
                <div className="cc-title-row">
                  <span className="cc-num">#{claim.issue_number}</span>
                  <span className="cc-title">{claim.issue_title || "Untitled Issue"}</span>
                </div>

                {/* Badges Row */}
                <div className="cc-badges-row">
                  <span
                    className={`badge badge-${claim.difficulty || "medium"}`}
                    title={`Difficulty: ${claim.difficulty || "medium"}`}
                  >
                    {claim.difficulty || "medium"}
                  </span>
                  {conf > 0 && (
                    <span className="badge badge-green" title="First-PR confidence fit">
                      {conf}% fit
                    </span>
                  )}
                  {claim.is_stale === 1 && (
                    <span className="badge badge-amber" title="Inactive assignees">
                      available
                    </span>
                  )}
                </div>

                {/* Labels tags */}
                {claim.labels && claim.labels.length > 0 && (
                  <div className="cc-labels-row">
                    {claim.labels.slice(0, 3).map((lbl, idx) => (
                      <span key={idx} className="cc-label-pill">
                        {lbl}
                      </span>
                    ))}
                    {claim.labels.length > 3 && (
                      <span className="cc-label-more">+{claim.labels.length - 3}</span>
                    )}
                  </div>
                )}

                {/* Actions row */}
                <div className="cc-actions">
                  <button
                    type="button"
                    className="btn-claim-open"
                    onClick={() => onOpenClaim && onOpenClaim(claim)}
                    title={
                      isCurrentRepo
                        ? "View issue details on map"
                        : `Switch repository to ${claim.repo_owner}/${claim.repo_name}`
                    }
                  >
                    <Compass size={12} />
                    {isCurrentRepo ? "Focus Issue" : "Open in Buddy"}
                  </button>

                  <div className="cc-sub-actions">
                    <a
                      href={ghUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cc-icon-btn"
                      title="Open on GitHub"
                    >
                      <ExternalLink size={12} />
                    </a>
                    <a
                      href={csUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cc-icon-btn"
                      title="Launch in GitHub Codespaces"
                    >
                      <Code2 size={12} />
                    </a>
                    <button
                      type="button"
                      className="cc-icon-btn cc-btn-unclaim"
                      onClick={() => handleUnclaim(claim)}
                      disabled={unclaimingId === claim.issue_id}
                      title="Unclaim this issue"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        ) : claims.length > 0 ? (
          <div className="empty-state">
            <p>No claimed issues match your search filters.</p>
            <button
              type="button"
              className="btn-secondary"
              style={{ marginTop: 8 }}
              onClick={() => {
                setSearch("");
                setRepoFilter("all");
                setDiffFilter("all");
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="empty-state claims-empty-state">
            <div className="claims-empty-icon">
              <Bookmark size={30} />
            </div>
            <h4>No claimed issues yet</h4>
            <p>
              When exploring issues in any repository, click <strong>"Claim Issue"</strong> in
              the Detail tab to save them to your personal contribution board here.
            </p>
            {activeRepo && onSelectTab && (
              <button
                type="button"
                className="btn-claims-browse"
                onClick={() => onSelectTab("issues")}
              >
                <Sparkles size={12} /> Browse issues in {activeRepo.repo}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

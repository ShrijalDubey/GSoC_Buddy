import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Header from "../components/layout/Header";
import LeftPanel from "../components/layout/LeftPanel";
import RepoGraph2D from "../components/graph/RepoGraph2D";
import Toast from "../components/ui/Toast";
import ExplainRepoModal from "../components/ui/ExplainRepoModal";
import AccountModal from "../components/ui/AccountModal";
import OnboardingModal from "../components/ui/OnboardingModal";
import OrgDetailView from "../components/orgs/OrgDetailView";
import IntroGuideView from "../components/views/IntroGuideView";
import RepoOverviewView from "../components/views/RepoOverviewView";
import DetailTab from "../components/panel/DetailTab";
import { useRepoData } from "../hooks/useRepoData";
import { usePanelResize } from "../hooks/usePanelResize";
import { Eye, EyeOff, FolderGit2, FileText, GitFork } from "lucide-react";
import "../styles/panel.css";
import "../styles/issues.css";
import "../styles/detail.css";
import "../styles/health.css";
import "../styles/loading.css";
import "../styles/toast.css";
import "../styles/profile.css";
import "../styles/onboarding.css";

const DIFF_ORDER = { easy: 0, medium: 1, hard: 2 };

export default function AppPage() {
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const flash = useCallback((msg, type = "ok") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  // Dark mode state
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('atlo_dark_mode') === 'true'; } catch { return false; }
  });
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    try { localStorage.setItem('atlo_dark_mode', darkMode); } catch {}
  }, [darkMode]);

  const [user, setUser] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [focusedFile, setFocusedFile] = useState(null);
  const [panelOpen, setPanelOpen] = useState(true);

  // Main Tabs: "ingest" | "orgs"
  const [mainTab, setMainTab] = useState("ingest");
  // Sub Tabs for Ingest Repo: "load" | "tree" | "issues" | "health"
  const [subTab, setSubTab] = useState("load");

  // Right View Mode in Ingest Tab: "overview" | "detail" | "graph"
  const [rightViewMode, setRightViewMode] = useState("overview");

  // Selected GSoC organization for the big right box
  const [selectedOrg, setSelectedOrg] = useState(null);

  // Graph visibility toggle in the right box
  const [showGraph, setShowGraph] = useState(true);

  // Account modal: null | "claims" | "profile"
  const [accountModal, setAccountModal] = useState(null);
  // First-time contributor onboarding modal & completion status
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);

  const [colorMode, setColorMode] = useState("module");
  const [q, setQ] = useState("");
  const [diff, setDiff] = useState("all");
  const [sort, setSort] = useState("confidence");
  const [labelF, setLabelF] = useState("");
  const [groupFilter, setGroupFilter] = useState(null);

  // Load user data (History & Preferences) from PostgreSQL
  const loadUserDataFromDb = useCallback(async (u) => {
    if (!u) return;

    // 1. Fetch Repository History from PostgreSQL
    try {
      const hRes = await fetch("/api/user/history", { credentials: "include" });
      if (hRes.ok) {
        const hData = await hRes.json();
        if (Array.isArray(hData.history) && hData.history.length > 0) {
          setHistory(hData.history);
        } else {
          // If Postgres history empty, migrate from localStorage if present
          try {
            const raw = localStorage.getItem(`gsoc_buddy_history_${u.id}`);
            if (raw) {
              const localHistory = JSON.parse(raw);
              if (Array.isArray(localHistory) && localHistory.length > 0) {
                setHistory(localHistory);
                localHistory.forEach((item) => {
                  fetch("/api/user/history", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify({
                      repo_url: item.url,
                      owner: item.owner,
                      repo: item.repo,
                    }),
                  }).catch(() => {});
                });
              }
            }
          } catch {}
        }
      }
    } catch (e) {
      console.warn("Failed to load history from Postgres", e);
    }

    // 2. Fetch User UI & Search Preferences from PostgreSQL
    try {
      const pRes = await fetch("/api/user/preferences", { credentials: "include" });
      if (pRes.ok) {
        const pData = await pRes.json();
        const prefs = pData.preferences || {};
        if (prefs.colorMode) setColorMode(prefs.colorMode);
        if (prefs.diff) setDiff(prefs.diff);
        if (prefs.sort) setSort(prefs.sort);
        if (typeof prefs.showGraph === "boolean") setShowGraph(prefs.showGraph);
        if (prefs.rightViewMode && ["overview", "detail", "graph"].includes(prefs.rightViewMode)) {
          setRightViewMode(prefs.rightViewMode);
        }
      }
    } catch (e) {
      console.warn("Failed to load preferences from Postgres", e);
    }

    // 3. Check Contributor Profile & Onboarding Status
    try {
      const profRes = await fetch("/api/user/profile", { credentials: "include" });
      if (profRes.ok) {
        const profData = await profRes.json();
        const completed = !!profData.onboarding_completed;
        setOnboardingCompleted(completed);
        if (!completed) {
          setShowOnboarding(true);
        }
      }
    } catch (e) {
      console.warn("Failed to check onboarding status", e);
    }
  }, []);

  // Save UI Preferences to PostgreSQL
  const savePreferencesToDb = useCallback(
    (overrides = {}) => {
      if (!user?.id) return;
      const payload = {
        colorMode,
        diff,
        sort,
        showGraph,
        rightViewMode,
        ...overrides,
      };
      fetch("/api/user/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ preferences: payload }),
      }).catch(() => {});
    },
    [user, colorMode, diff, sort, showGraph, rightViewMode]
  );

  // Preference handlers
  const handleColorModeChange = (mode) => {
    setColorMode(mode);
    savePreferencesToDb({ colorMode: mode });
  };

  const handleDiffChange = (newDiff) => {
    setDiff(newDiff);
    savePreferencesToDb({ diff: newDiff });
  };

  const handleSortChange = (newSort) => {
    setSort(newSort);
    savePreferencesToDb({ sort: newSort });
  };

  const handleToggleGraph = () => {
    setShowGraph((prev) => {
      const next = !prev;
      savePreferencesToDb({ showGraph: next });
      return next;
    });
  };

  const handleViewModeChange = (mode) => {
    setRightViewMode(mode);
    savePreferencesToDb({ rightViewMode: mode });
  };

  // Load current authenticated user with credentials
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get("auth_error");
    if (authErr) {
      flash(`GitHub Authentication: ${authErr.replace(/_/g, " ")}`, "error");
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error("Not logged in");
      })
      .then((data) => {
        const u = data.user || (data.id && data.login ? data : null);
        if (u) {
          setUser(u);
          loadUserDataFromDb(u);
        }
      })
      .catch(() => {});
  }, [loadUserDataFromDb]);

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
      setUser(null);
      setHistory([]);
      flash("Logged out successfully");
    } catch {
      flash("Logout failed", "error");
    }
  }

  async function handleMockLogin(preferredLogin = "ShrijalDubey") {
    try {
      const endpoint = preferredLogin
        ? `/api/auth/mock-login?login=${encodeURIComponent(preferredLogin)}`
        : "/api/auth/mock-login";
      const res = await fetch(endpoint, { method: "POST", credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        const u = data.user || (data.id && data.login ? data : null);
        if (u) {
          setUser(u);
          flash(`Signed in as @${u.login}`);
          loadUserDataFromDb(u);
        }
      }
    } catch {
      flash("Sign in failed", "error");
    }
  }

  const {
    repoUrl,
    setRepoUrl,
    activeRepo,
    graph,
    issues,
    health,
    busy,
    ingest,
    explain,
    feedback,
    doExport,
    repoExplanation,
    explainRepo,
    clearRepoExplanation,
    ingestStatus,
  } = useRepoData(flash);

  const [explainOpen, setExplainOpen] = useState(false);
  async function handleExplainRepo() {
    setExplainOpen(true);
    clearRepoExplanation();
    await explainRepo();
  }
  const { panelWidth, startResize } = usePanelResize();

  async function handleIngest(targetUrl = null) {
    if (busy === "ingest") {
      flash("A repository is already being loaded in the background. Please wait for it to complete.", "error");
      return;
    }
    const urlToLoad = targetUrl || repoUrl;
    if (!urlToLoad || !urlToLoad.trim()) {
      flash("Please enter a valid GitHub repository URL", "error");
      return;
    }
    if (urlToLoad.includes("enter_repo_name_here")) {
      flash("Please replace 'enter_repo_name_here' with the actual repository name", "error");
      return;
    }
    if (targetUrl) {
      setRepoUrl(targetUrl);
    }

    flash("Loading repository in the background... You can explore GSoC orgs while this runs.");
    const result = await ingest(targetUrl);

    // When ingestion completes successfully, snap user back to loaded repo
    if (result?.success) {
      setSelectedIssue(result.firstIssue);
      setMainTab("ingest");
      setSubTab("issues");
      setRightViewMode("overview");
      setShowGraph(true);

      // Persist history in PostgreSQL and state
      if (user?.id && urlToLoad) {
        const cleaned = urlToLoad.trim().replace(/\/$/, "");
        const cleanPath = cleaned.replace(/^https?:\/\/github\.com\//, "");
        const parts = cleanPath.split("/").filter(Boolean);
        const owner = parts[0] || (result.repo ? result.repo.owner : "repo");
        const repoName = parts[1] || (result.repo ? result.repo.repo : "");

        fetch("/api/user/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            repo_url: cleaned,
            owner,
            repo: repoName,
            files_count: result.graph?.nodes?.length || null,
            issues_count: result.issues?.length || null,
          }),
        }).catch(() => {});

        setHistory((prev) => {
          const filtered = prev.filter((h) => h.url.toLowerCase() !== cleaned.toLowerCase());
          const updated = [
            {
              url: cleaned,
              owner,
              repo: repoName,
              loadedAt: new Date().toISOString(),
              filesCount: result.graph?.nodes?.length || null,
              issuesCount: result.issues?.length || null,
            },
            ...filtered,
          ].slice(0, 30);

          try {
            localStorage.setItem(`gsoc_buddy_history_${user.id}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
      }
    }
  }

  function handleRemoveHistory(urlToRemove) {
    if (!user?.id) return;
    // Remove from PostgreSQL
    fetch(`/api/user/history?url=${encodeURIComponent(urlToRemove)}`, {
      method: "DELETE",
      credentials: "include",
    }).catch(() => {});

    setHistory((prev) => {
      const updated = prev.filter((h) => h.url !== urlToRemove);
      try {
        localStorage.setItem(`gsoc_buddy_history_${user.id}`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    flash("Repository removed from history");
  }

  async function handleSelectHistory(url) {
    if (busy === "ingest") {
      flash("A repository is currently loading in the background. Please wait for it to finish.", "error");
      return;
    }
    setRepoUrl(url);
    await handleIngest(url);
  }

  async function handleOpenClaim(claim) {
    if (!claim) return;
    setAccountModal(null);
    setMainTab("ingest");
    setShowGraph(true);

    const isCurrent =
      activeRepo &&
      activeRepo.owner.toLowerCase() === (claim.repo_owner || "").toLowerCase() &&
      activeRepo.repo.toLowerCase() === (claim.repo_name || "").toLowerCase();

    if (isCurrent) {
      const target = issues.find((i) => i.id === claim.issue_id || i.number === claim.issue_number);
      if (target) {
        selectIssue(target);
      } else {
        setSubTab("issues");
        setRightViewMode("overview");
        flash(`Viewing repository ${claim.repo_owner}/${claim.repo_name}`);
      }
      return;
    }

    if (busy === "ingest") {
      flash("A repository is currently loading in the background. Please wait for it to finish.", "error");
      return;
    }

    if (claim.repo_owner && claim.repo_name) {
      const url = `https://github.com/${claim.repo_owner}/${claim.repo_name}`;
      setRepoUrl(url);
      flash(`Loading repository ${claim.repo_owner}/${claim.repo_name}...`);
      try {
        await handleIngest(url);
        setRightViewMode("detail");
      } catch (e) {
        flash(`Failed to load repository: ${e.message}`, "error");
      }
    }
  }

  async function handleInspectRepo(sourceUrl) {
    if (busy === "ingest") {
      flash("A repository is currently loading in the background. Please wait for it to finish.", "error");
      return;
    }
    if (!sourceUrl) return;
    const cleaned = sourceUrl.trim().replace(/\/$/, "");
    const match = cleaned.match(/^https?:\/\/github\.com\/([^/]+)(?:\/([^/]+))?$/);
    if (!match) {
      setRepoUrl(cleaned);
      setMainTab("ingest");
      setSubTab("load");
      flash(`Prefilled ${cleaned} — specify a repository to inspect`);
      return;
    }
    const owner = match[1];
    const repo = match[2];

    if (!repo || repo === "enter_repo_name_here") {
      setRepoUrl(`https://github.com/${owner}/enter_repo_name_here`);
      setMainTab("ingest");
      setSubTab("load");
      flash(`Prefilled ${owner}/enter_repo_name_here — replace enter_repo_name_here with the repo name`);
      return;
    }

    setRepoUrl(cleaned);
    flash(`Inspecting ${owner}/${repo}...`);
    try {
      await handleIngest(cleaned);
    } catch (err) {
      flash(`Failed to inspect repository: ${err?.message || "Unknown error"}`, "error");
    }
  }

  function selectIssue(issue) {
    if (!issue) {
      setSelectedIssue(null);
      setFocusedFile(null);
      if (rightViewMode === "detail") {
        setRightViewMode("overview");
      }
      return;
    }
    setSelectedIssue(issue);
    setFocusedFile(null);
    setMainTab("ingest");
    setRightViewMode("detail");
  }

  function handleExplain(issue) {
    explain(issue, (patch) =>
      setSelectedIssue((prev) => (prev?.id === issue.id ? { ...prev, ...patch } : prev))
    );
  }

  const filtered = useMemo(() => {
    const list = issues.filter((iss) => {
      if (diff !== "all") {
        if (diff === "unclear") {
          if ((iss.body || "").trim().length >= 150) return false;
        } else if (iss.difficulty !== diff) {
          return false;
        }
      }
      if (groupFilter && (iss.group || "open") !== groupFilter) return false;
      if (labelF && !iss.labels?.some((l) => l.toLowerCase().includes(labelF.toLowerCase()))) return false;
      if (!q) return true;
      const s = q.toLowerCase();
      return (
        iss.title.toLowerCase().includes(s) ||
        iss.labels?.join(" ").toLowerCase().includes(s) ||
        iss.mappings?.some((m) => m.file_path.toLowerCase().includes(s))
      );
    });
    return [...list].sort((a, b) => {
      if (sort === "best-fit") return (b.personalized_score || 0) - (a.personalized_score || 0);
      if (sort === "confidence") return (b.first_pr_confidence || 0) - (a.first_pr_confidence || 0);
      if (sort === "difficulty") return (DIFF_ORDER[a.difficulty] ?? 1) - (DIFF_ORDER[b.difficulty] ?? 1);
      if (sort === "mappings") return (b.mappings?.length || 0) - (a.mappings?.length || 0);
      return b.number - a.number;
    });
  }, [issues, diff, labelF, q, sort, groupFilter]);

  // Stale repo notification (> 3 days old)
  useEffect(() => {
    if (!activeRepo) return;
    const repoEntry = history.find(h =>
      h.owner?.toLowerCase() === activeRepo.owner?.toLowerCase() &&
      h.repo?.toLowerCase() === activeRepo.repo?.toLowerCase()
    );
    const lastTimestamp = repoEntry?.loadedAt || activeRepo.ingested_at || activeRepo.updated_at;
    if (!lastTimestamp) return;
    const daysSince = (Date.now() - new Date(lastTimestamp).getTime()) / (1000 * 60 * 60 * 24);
    if (daysSince >= 3) {
      flash(`This project was last loaded ${Math.floor(daysSince)} days ago. Consider reloading it to update the info.`, "ok");
    }
  }, [activeRepo?.owner, activeRepo?.repo]); // eslint-disable-line

  return (
    <div
      className={`app-shell${panelOpen ? "" : " panel-collapsed"}`}
      style={{ "--panel-w": `${panelWidth}px` }}
    >
      <Header
        activeRepo={activeRepo}
        graph={graph}
        issues={issues}
        onExportJson={() => doExport("json", selectedIssue)}
        onExportHtml={async () => {
          if (!activeRepo) return;
          try {
            const res = await fetch(
              `/api/repos/${activeRepo.id}/export?scope=${
                selectedIssue ? "issue" : "repo"
              }&format=html${selectedIssue ? `&issue_id=${selectedIssue.id}` : ""}`
            );
            if (res.ok) {
              const html = await res.text();
              const blob = new Blob([html], { type: "text/html" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `gsoc-buddy-export-${activeRepo.owner}-${activeRepo.repo}.html`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
              flash("HTML report downloaded successfully!");
            }
          } catch (e) {
            flash("Failed to download HTML report", "error");
          }
        }}
        onShareLink={async () => {
          if (!activeRepo) return;
          try {
            const res = await fetch(
              `/api/repos/${activeRepo.id}/export?scope=${
                selectedIssue ? "issue" : "repo"
              }&format=html&share=true${selectedIssue ? `&issue_id=${selectedIssue.id}` : ""}`
            );
            if (res.ok) {
              const data = await res.json();
              if (data.share_link?.url) {
                const fullUrl = `${window.location.origin}${data.share_link.url}`;
                await navigator.clipboard.writeText(fullUrl);
                flash("Share link copied to clipboard!");
              }
            }
          } catch (e) {
            flash("Failed to generate share link", "error");
          }
        }}
        onExplainRepo={handleExplainRepo}
        explaining={busy === "explain-repo"}
        user={user}
        onLogout={handleLogout}
        onMockLogin={handleMockLogin}
        onOpenClaims={() => setAccountModal("claims")}
        onOpenProfile={() => setAccountModal("profile")}
        isIngesting={busy === "ingest"}
        ingestStatus={ingestStatus}
        loadingRepoUrl={repoUrl}
        onboardingIncomplete={user ? !onboardingCompleted : true}
        onOpenOnboarding={() => (user ? setShowOnboarding(true) : setAccountModal("profile"))}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode(d => !d)}
      />

      {/* Backdrop overlay on mobile when panel is expanded */}
      {panelOpen && (
        <div className="mobile-panel-backdrop" onClick={() => setPanelOpen(false)} />
      )}

      {/* Left Panel with Ingest Repo and GSoC Orgs tabs */}
      <LeftPanel
        panelOpen={panelOpen}
        setPanelOpen={setPanelOpen}
        mainTab={mainTab}
        setMainTab={setMainTab}
        subTab={subTab}
        setSubTab={setSubTab}
        onStartResize={startResize}
        issuesCount={issues.length}
        repoUrl={repoUrl}
        setRepoUrl={setRepoUrl}
        activeRepo={activeRepo}
        graph={graph}
        issues={issues}
        busy={busy}
        onIngest={() => handleIngest()}
        filtered={filtered}
        selectedIssue={selectedIssue}
        onSelectIssue={selectIssue}
        q={q}
        setQ={setQ}
        sort={sort}
        setSort={handleSortChange}
        diff={diff}
        setDiff={handleDiffChange}
        user={user}
        flash={flash}
        labelF={labelF}
        setLabelF={setLabelF}
        groupFilter={groupFilter}
        setGroupFilter={setGroupFilter}
        onExplain={handleExplain}
        onFeedback={feedback}
        onFocusFile={setFocusedFile}
        health={health}
        history={history}
        onRemoveHistory={handleRemoveHistory}
        onSelectHistory={handleSelectHistory}
        onOpenClaim={handleOpenClaim}
        onMockLogin={handleMockLogin}
        selectedOrg={selectedOrg}
        onSelectOrg={setSelectedOrg}
        onInspectRepo={handleInspectRepo}
      />

      {/* Big Right Box: Ingest mode (Intro / Overview / Detail / Graph) OR OrgDetailView in Orgs mode */}
      <div className={`map-viewport ${mainTab === "orgs" ? "orgs-viewport-mode" : ""}`}>
        {mainTab === "orgs" ? (
          <OrgDetailView
            org={selectedOrg}
            onInspectRepo={handleInspectRepo}
            busy={busy}
          />
        ) : !activeRepo ? (
          <IntroGuideView
            onBrowseOrgs={() => setMainTab("orgs")}
            onLoadSample={(url) => {
              setRepoUrl(url);
              handleIngest(url);
            }}
          />
        ) : (
          <div className="viewport-inner-shell">
            {/* Top Persistent Switcher Toolbar */}
            <div className="viewport-top-toolbar">
              <div className="viewport-view-switcher">
                <button
                  type="button"
                  className={`view-switch-btn ${rightViewMode === "overview" ? "active" : ""}`}
                  onClick={() => handleViewModeChange("overview")}
                  title="View repository overview and ingested codebase metrics"
                >
                  <FolderGit2 size={16} />
                  <span>Repo Overview</span>
                </button>

                <button
                  type="button"
                  className={`view-switch-btn ${rightViewMode === "detail" ? "active" : ""}`}
                  onClick={() => handleViewModeChange("detail")}
                  title={selectedIssue ? `View details for issue #${selectedIssue.number}` : "Select an issue from the left panel"}
                >
                  <FileText size={16} />
                  <span>Issue Details</span>
                  {selectedIssue && <span className="view-switch-badge">#{selectedIssue.number}</span>}
                </button>

                <button
                  type="button"
                  className={`view-switch-btn ${rightViewMode === "graph" ? "active" : ""}`}
                  onClick={() => handleViewModeChange("graph")}
                  title="View 2D interactive architecture dependency graph"
                >
                  <GitFork size={16} style={{ transform: "rotate(90deg)" }} />
                  <span>Architecture Graph</span>
                </button>
              </div>

              {rightViewMode === "graph" && (
                <button
                  type="button"
                  className={`btn-toggle-graph ${showGraph ? "on" : "off"}`}
                  onClick={handleToggleGraph}
                  title={showGraph ? "Turn off graph visualization" : "Turn on graph visualization"}
                >
                  {showGraph ? <Eye size={16} /> : <EyeOff size={16} />}
                  <span>Graph: {showGraph ? "ON" : "OFF"}</span>
                </button>
              )}
            </div>

            {/* Active Workspace View */}
            <div className="viewport-workspace-area">
              {rightViewMode === "overview" && (
                <RepoOverviewView
                  activeRepo={activeRepo}
                  graph={graph}
                  issues={issues}
                  health={health}
                  onOpenGraph={() => setRightViewMode("graph")}
                  onOpenIssues={() => setSubTab("issues")}
                  onExplainRepo={handleExplainRepo}
                  onFocusFile={(filePath) => {
                    setFocusedFile(filePath);
                    setRightViewMode("graph");
                  }}
                />
              )}

              {rightViewMode === "detail" && (
                <div className="issue-detail-workspace">
                  <DetailTab
                    selectedIssue={selectedIssue}
                    graph={graph}
                    busy={busy}
                    onExplain={handleExplain}
                    onFeedback={feedback}
                    onFocusFile={(filePath) => {
                      setFocusedFile(filePath);
                      setRightViewMode("graph");
                    }}
                    activeRepo={activeRepo}
                    user={user}
                    onSelectIssue={selectIssue}
                    onExplainRepo={handleExplainRepo}
                    explaining={busy === "explain-repo"}
                  />
                </div>
              )}

              {rightViewMode === "graph" && (
                <>
                  {showGraph ? (
                    <RepoGraph2D
                      graph={graph}
                      selectedIssue={selectedIssue}
                      onSelectIssue={selectIssue}
                      issues={issues}
                      focusedFilePath={focusedFile}
                      activeRepo={activeRepo}
                      colorMode={colorMode}
                      onColorModeChange={handleColorModeChange}
                      darkMode={darkMode}
                    />
                  ) : (
                    <div className="graph-off-view">
                      <div className="graph-off-card">
                        <div className="graph-off-icon-wrap">
                          <EyeOff size={32} />
                        </div>
                        <h3 className="graph-off-title">Graph Visualization Paused</h3>
                        <p className="graph-off-desc">
                          The 2D repository architecture graph is turned off for a focused, distraction-free view.
                        </p>
                        <div className="graph-off-repo-badge">
                          <span className="repo-name">
                            {activeRepo.owner}/{activeRepo.repo}
                          </span>
                          <span className="repo-stat">{graph.nodes.length} files</span>
                          <span className="repo-stat">{issues.length} issues</span>
                        </div>
                        <button
                          type="button"
                          className="btn-graph-turn-on"
                          onClick={handleToggleGraph}
                        >
                          <Eye size={14} />
                          <span>Turn Graph ON</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <Toast toast={toast} />

      {/* Repo Architecture Explanation Modal */}
      <ExplainRepoModal
        open={explainOpen}
        loading={busy === "explain-repo"}
        text={repoExplanation}
        onClose={() => setExplainOpen(false)}
        activeRepo={activeRepo}
      />

      {/* Account Modal (Claims and Profile) */}
      <AccountModal
        open={!!accountModal}
        initialTab={accountModal || "claims"}
        onClose={() => setAccountModal(null)}
        user={user}
        flash={flash}
        activeRepo={activeRepo}
        onOpenClaim={handleOpenClaim}
        onMockLogin={handleMockLogin}
      />

      {/* First-Time Contributor Onboarding Modal */}
      <OnboardingModal
        open={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        onComplete={() => {
          setShowOnboarding(false);
          setOnboardingCompleted(true);
          flash("Your preferences have been saved");
        }}
        user={user}
      />
    </div>
  );
}

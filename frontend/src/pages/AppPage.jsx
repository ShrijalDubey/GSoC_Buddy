// Main workspace page: coordinates repo loading, issue triage, GSoC org browsing, and user modals.
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Header from "../components/layout/Header";
import LeftPanel from "../components/layout/LeftPanel";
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
import {
  getName,
  getProfile,
  getPreferences,
  setPreferences,
  getHistory,
  addHistoryEntry,
  removeHistoryEntry,
} from "../utils/storage";
import { FolderGit2, FileText } from "lucide-react";
import "../styles/panel.css";
import "../styles/issues.css";
import "../styles/detail.css";
import "../styles/health.css";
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

  const initialPrefs = useMemo(() => getPreferences(), []);
  const initialProfile = useMemo(() => getProfile(), []);

  // Dark mode state
  const [darkMode, setDarkMode] = useState(() => initialPrefs.darkMode);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    setPreferences({ darkMode });
  }, [darkMode]);

  const [contributorName, setContributorName] = useState(() => getName());
  const [history, setHistory] = useState(() => getHistory());
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [panelOpen, setPanelOpen] = useState(true);

  // Main Tabs: "ingest" | "orgs"
  const [mainTab, setMainTab] = useState("ingest");
  // Sub Tabs for Ingest Repo: "load" | "tree" | "issues" | "health"
  const [subTab, setSubTab] = useState("load");

  // Right View Mode in Ingest Tab: "overview" | "detail"
  const [rightViewMode, setRightViewMode] = useState(() =>
    ["overview", "detail"].includes(initialPrefs.rightViewMode) ? initialPrefs.rightViewMode : "overview"
  );

  // Selected GSoC organization for the big right box
  const [selectedOrg, setSelectedOrg] = useState(null);

  // Profile & Claims modal: null | "claims" | "profile"
  const [accountModal, setAccountModal] = useState(null);
  // First-time contributor onboarding modal & completion status
  const [onboardingCompleted, setOnboardingCompleted] = useState(() => Boolean(initialProfile.onboarding_completed));
  const [showOnboarding, setShowOnboarding] = useState(() => !initialProfile.onboarding_completed);

  const [q, setQ] = useState("");
  const [diff, setDiff] = useState(() => initialPrefs.diff || "all");
  const [sort, setSort] = useState(() => initialPrefs.sort || "confidence");
  const [labelF, setLabelF] = useState("");
  const [groupFilter, setGroupFilter] = useState(null);

  // Preference handlers (saved in localStorage)
  const handleDiffChange = (newDiff) => {
    setDiff(newDiff);
    setPreferences({ diff: newDiff });
  };

  const handleSortChange = (newSort) => {
    setSort(newSort);
    setPreferences({ sort: newSort });
  };

  const handleViewModeChange = (mode) => {
    setRightViewMode(mode);
    setPreferences({ rightViewMode: mode });
  };

  const {
    repoUrl,
    setRepoUrl,
    activeRepo,
    graph,
    issues,
    health,
    busy,
    slowLoad,
    aiEnabled,
    ingest,
    explain,
    rescoreIssues,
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

  async function handleIngest(targetUrl = null, forceRefresh = false) {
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
    const result = await ingest(targetUrl, forceRefresh);

    // When ingestion completes successfully, snap user back to loaded repo
    if (result?.success) {
      setSelectedIssue(result.firstIssue);
      setMainTab("ingest");
      setSubTab("issues");
      setRightViewMode("overview");

      // Persist history in browser localStorage
      if (urlToLoad) {
        const cleaned = urlToLoad.trim().replace(/\/$/, "");
        const cleanPath = cleaned.replace(/^https?:\/\/github\.com\//, "");
        const parts = cleanPath.split("/").filter(Boolean);
        const owner = parts[0] || (result.repo ? result.repo.owner : "repo");
        const repoName = parts[1] || (result.repo ? result.repo.repo : "");

        const updated = addHistoryEntry({
          url: cleaned,
          owner,
          repo: repoName,
          loaded_at: new Date().toISOString(),
          files_count: result.graph?.nodes?.length || null,
          issues_count: result.issues?.length || null,
        });
        setHistory(updated);
      }
    }
  }

  function handleRemoveHistory(urlToRemove) {
    setHistory(removeHistoryEntry(urlToRemove));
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
      if (rightViewMode === "detail") {
        setRightViewMode("overview");
      }
      return;
    }
    setSelectedIssue(issue);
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
        onExplainRepo={aiEnabled ? handleExplainRepo : null}
        explaining={busy === "explain-repo"}
        contributorName={contributorName}
        onOpenClaims={() => setAccountModal("claims")}
        onOpenProfile={() => setAccountModal("profile")}
        isIngesting={busy === "ingest"}
        ingestStatus={ingestStatus}
        loadingRepoUrl={repoUrl}
        slowLoad={slowLoad}
        onboardingIncomplete={!onboardingCompleted}
        onOpenOnboarding={() => setShowOnboarding(true)}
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
        onForceRefresh={() => activeRepo && handleIngest(`https://github.com/${activeRepo.owner}/${activeRepo.repo}`, true)}
        filtered={filtered}
        selectedIssue={selectedIssue}
        onSelectIssue={selectIssue}
        q={q}
        setQ={setQ}
        sort={sort}
        setSort={handleSortChange}
        diff={diff}
        setDiff={handleDiffChange}
        flash={flash}
        labelF={labelF}
        setLabelF={setLabelF}
        groupFilter={groupFilter}
        setGroupFilter={setGroupFilter}
        onExplain={handleExplain}
        health={health}
        history={history}
        onRemoveHistory={handleRemoveHistory}
        onSelectHistory={handleSelectHistory}
        onOpenClaim={handleOpenClaim}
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
              </div>
            </div>

            {/* Active Workspace View */}
            <div className="viewport-workspace-area">
              {rightViewMode === "overview" && (
                <RepoOverviewView
                  activeRepo={activeRepo}
                  graph={graph}
                  issues={issues}
                  health={health}
                  onOpenIssues={() => setSubTab("issues")}
                  onExplainRepo={aiEnabled ? handleExplainRepo : null}
                />
              )}

              {rightViewMode === "detail" && (
                <div className="issue-detail-workspace">
                  <DetailTab
                    selectedIssue={selectedIssue}
                    graph={graph}
                    busy={busy}
                    onExplain={handleExplain}
                    activeRepo={activeRepo}
                    onSelectIssue={selectIssue}
                    onExplainRepo={aiEnabled ? handleExplainRepo : null}
                    explaining={busy === "explain-repo"}
                    aiEnabled={aiEnabled}
                  />
                </div>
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

      {/* Profile & Claims Modal */}
      <AccountModal
        open={!!accountModal}
        initialTab={accountModal || "claims"}
        onClose={() => setAccountModal(null)}
        flash={flash}
        activeRepo={activeRepo}
        onOpenClaim={handleOpenClaim}
        onProfileChange={(savedProfile, savedName) => {
          setContributorName(savedName);
          setOnboardingCompleted(Boolean(savedProfile?.onboarding_completed));
          rescoreIssues(savedProfile);
        }}
        onClearData={() => {
          setContributorName("");
          setHistory([]);
          setOnboardingCompleted(false);
          setDiff("all");
          setSort("confidence");
          setRightViewMode("overview");
          rescoreIssues(null);
        }}
      />

      {/* First-Time Contributor Onboarding Modal */}
      <OnboardingModal
        open={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        onComplete={(savedProfile, savedName) => {
          setShowOnboarding(false);
          setContributorName(savedName || "");
          setOnboardingCompleted(true);
          rescoreIssues(savedProfile);
          flash("Your preferences have been saved in this browser");
        }}
      />
    </div>
  );
}

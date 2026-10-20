import { useState, useMemo, useEffect } from "react";
import Header from "../components/layout/Header";
import LeftPanel from "../components/layout/LeftPanel";
import RepoGraph2D from "../components/graph/RepoGraph2D";
import Toast from "../components/ui/Toast";
import LoadingOverlay from "../components/ui/LoadingOverlay";
import ExplainRepoModal from "../components/ui/ExplainRepoModal";
import { useRepoData } from "../hooks/useRepoData";
import { usePanelResize } from "../hooks/usePanelResize";
import "../styles/panel.css";
import "../styles/issues.css";
import "../styles/detail.css";
import "../styles/health.css";
import "../styles/loading.css";
import "../styles/toast.css";

const DIFF_ORDER = { easy: 0, medium: 1, hard: 2 };

export default function AppPage() {
  const [toast, setToast] = useState(null);
  const flash = (msg, type = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const [user, setUser] = useState(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error("Unauthenticated");
      })
      .then((data) => setUser(data))
      .catch(() => setUser(null));
  }, []);

  async function handleLogout() {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (res.ok) {
        setUser(null);
        flash("Logged out successfully");
      }
    } catch (e) {
      flash("Failed to log out", "error");
    }
  }

  const {
    repoUrl, setRepoUrl, activeRepo, graph, issues, health, busy, ingest, explain, feedback, doExport,
    repoExplanation, explainRepo, clearRepoExplanation, ingestStatus,
  } = useRepoData(flash);
  const [explainOpen, setExplainOpen] = useState(false);
  async function handleExplainRepo() {
    setExplainOpen(true);
    clearRepoExplanation();
    await explainRepo();
  }
  const { panelWidth, startResize } = usePanelResize();

  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("theme") || "light";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((t) => (t === "light" ? "dark" : "light"));
  };

  const [selectedIssue, setSelectedIssue] = useState(null);
  const [focusedFile, setFocusedFile] = useState(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState("load");
  const [colorMode, setColorMode] = useState("module");

  const [q, setQ] = useState("");
  const [diff, setDiff] = useState("all");
  const [sort, setSort] = useState("confidence");
  const [labelF, setLabelF] = useState("");
  const [groupFilter, setGroupFilter] = useState(null);

  async function handleIngest() {
    const firstIssue = await ingest();
    setSelectedIssue(firstIssue);
    setTab("issues");
  }

  function selectIssue(issue) {
    setSelectedIssue(issue);
    setFocusedFile(null);
    setTab("detail");
  }

  function handleExplain(issue) {
    explain(issue, (patch) => setSelectedIssue((prev) => (prev?.id === issue.id ? { ...prev, ...patch } : prev)));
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

  return (
    <div className={`app-shell${panelOpen ? "" : " panel-collapsed"}`} style={{ "--panel-w": `${panelWidth}px` }}>
      <Header
        activeRepo={activeRepo} graph={graph} issues={issues}
        onExportJson={() => doExport("json", selectedIssue)}
        onExportHtml={async () => {
          if (!activeRepo) return;
          try {
            const res = await fetch(`/api/repos/${activeRepo.id}/export?scope=${selectedIssue ? "issue" : "repo"}&format=html${selectedIssue ? `&issue_id=${selectedIssue.id}` : ""}`);
            if (res.ok) {
              const html = await res.text();
              const blob = new Blob([html], { type: "text/html" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `atlo-export-${activeRepo.owner}-${activeRepo.repo}.html`;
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
            const res = await fetch(`/api/repos/${activeRepo.id}/export?scope=${selectedIssue ? "issue" : "repo"}&format=html&share=true${selectedIssue ? `&issue_id=${selectedIssue.id}` : ""}`);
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
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <LeftPanel
        panelOpen={panelOpen} setPanelOpen={setPanelOpen}
        tab={tab} setTab={setTab} onStartResize={startResize}
        issuesCount={issues.length}
        repoUrl={repoUrl} setRepoUrl={setRepoUrl} activeRepo={activeRepo}
        graph={graph} issues={issues} busy={busy} onIngest={handleIngest}
        filtered={filtered} selectedIssue={selectedIssue} onSelectIssue={selectIssue}
        q={q} setQ={setQ} sort={sort} setSort={setSort} diff={diff} setDiff={setDiff}
        user={user} flash={flash}
        labelF={labelF} setLabelF={setLabelF}
        groupFilter={groupFilter} setGroupFilter={setGroupFilter}
        onExplain={handleExplain}
        onFeedback={feedback}
        onFocusFile={setFocusedFile}
        health={health}
      />

      <div className="map-viewport">
        <RepoGraph2D
          graph={graph}
          selectedIssue={selectedIssue}
          onSelectIssue={selectIssue}
          issues={issues}
          focusedFilePath={focusedFile}
          activeRepo={activeRepo}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          theme={theme}
        />
      </div>

      <LoadingOverlay show={busy === "ingest"} stage={ingestStatus?.stage} progress={ingestStatus?.progress} theme={theme} />
      <Toast toast={toast} />
      <ExplainRepoModal
        open={explainOpen}
        loading={busy === "explain-repo"}
        text={repoExplanation}
        onClose={() => setExplainOpen(false)}
      />
    </div>
  );
}

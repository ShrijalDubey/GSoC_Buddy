import { useState } from "react";
import {
  Braces,
  CheckCircle2,
  CircleAlert,
  GitBranch,
  Share2,
} from "lucide-react";
import { api, exportContext } from "./utils/api";
import DiscoveryPanel from "./components/DiscoveryPanel";
import RepoGraph3D from "./components/RepoGraph3D";
import IssueSidebar from "./components/IssueSidebar";
import IssueDetail from "./components/IssueDetail";
import HealthPanel from "./components/HealthPanel";

const DEFAULT_DISCOVER = {
  language: "Python",
  topic: "",
  min_good_first: 1,
  activity: "active",
  size: "small",
};

const DEFAULT_ISSUE_FILTERS = {
  query: "",
  difficulty: "all",
  sort: "confidence",
  label: "",
  availableOnly: false,
};

export default function App() {
  const [discoverFilters, setDiscoverFilters] = useState(DEFAULT_DISCOVER);
  const [issueFilters, setIssueFilters] = useState(DEFAULT_ISSUE_FILTERS);
  const [repoUrl, setRepoUrl] = useState("");
  const [repos, setRepos] = useState([]);
  const [activeRepo, setActiveRepo] = useState(null);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [issues, setIssues] = useState([]);
  const [health, setHealth] = useState(null);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  function setFilter(key, value) {
    setDiscoverFilters((current) => ({ ...current, [key]: value }));
  }

  async function discover() {
    setBusy("discover");
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams();
      Object.entries(discoverFilters).forEach(([key, value]) => {
        if (value !== "" && value !== null) params.set(key, value);
      });
      const data = await api(`/api/discover?${params.toString()}`);
      setRepos(data);
      setNotice(`${data.length} repositories found`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function ingest(url) {
    const target = url || repoUrl;
    if (!target) return;
    setBusy("ingest");
    setError("");
    setNotice("");
    try {
      const repo = await api("/api/repos", {
        method: "POST",
        body: JSON.stringify({ url: target }),
      });
      setActiveRepo(repo);
      const [nextGraph, nextIssues, nextHealth] = await Promise.all([
        api(`/api/repos/${repo.id}/graph`),
        api(`/api/repos/${repo.id}/issues`),
        api(`/api/repos/${repo.id}/health`),
      ]);
      setGraph(nextGraph);
      setIssues(nextIssues);
      setHealth(nextHealth);
      setSelectedIssue(nextIssues[0] || null);
      setNotice(`Loaded ${repo.owner}/${repo.repo}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function explain(issue) {
    if (!activeRepo || !issue) return;
    setBusy(`explain-${issue.id}`);
    setError("");
    try {
      const data = await api(`/api/issues/${issue.id}/explain`, {
        method: "POST",
        body: JSON.stringify({ repo_id: activeRepo.id }),
      });
      setIssues((current) =>
        current.map((item) => (item.id === issue.id ? { ...item, explanation: data.explanation } : item))
      );
      setSelectedIssue((current) =>
        current?.id === issue.id ? { ...current, explanation: data.explanation } : current
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function submitFeedback(issue, filePath, feedbackType) {
    setError("");
    try {
      await api(`/api/mappings/${issue.id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ file_path: filePath, feedback_type: feedbackType }),
      });
      setNotice(`Feedback saved for ${filePath}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExport(format) {
    if (!activeRepo) return;
    setBusy(`export-${format}`);
    setError("");
    try {
      const payload = await exportContext(activeRepo.id, {
        scope: selectedIssue ? "issue" : "repo",
        issueId: selectedIssue?.id,
        format,
        share: true,
      });
      const text = format === "json" ? JSON.stringify(payload, null, 2) : payload;
      await navigator.clipboard.writeText(text);
      const shareNote = payload.share_link ? ` Share link: ${payload.share_link.url}` : "";
      setNotice(format === "json" ? `JSON copied to clipboard.${shareNote}` : "Markdown copied to clipboard.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <main className="app-shell">
      <aside className="left-rail">
        <div className="brand-block">
          <div className="brand-mark"><GitBranch size={20} /></div>
          <div>
            <h1>Meridian</h1>
            <p>Cartogram for OSS contributors</p>
          </div>
        </div>

        <DiscoveryPanel
          filters={discoverFilters}
          onFilterChange={setFilter}
          onDiscover={discover}
          repoUrl={repoUrl}
          onRepoUrlChange={setRepoUrl}
          onIngest={ingest}
          repos={repos}
          busy={busy}
        />
      </aside>

      <section className="workspace">
        <header className="top-bar">
          <div>
            <h2>{activeRepo ? `${activeRepo.owner}/${activeRepo.repo}` : "Repository map"}</h2>
            <p>{graph.nodes.length} files · {issues.length} issues · 3D dependency graph</p>
          </div>
          <div className="actions">
            <button
              type="button"
              className="export-button"
              onClick={() => handleExport("json")}
              disabled={!activeRepo || busy.startsWith("export")}
            >
              <Braces size={16} /> Share JSON
            </button>
            <button
              type="button"
              className="export-button accent"
              onClick={() => handleExport("md")}
              disabled={!activeRepo || busy.startsWith("export")}
            >
              <Share2 size={16} /> Share to AI
            </button>
          </div>
        </header>

        {(notice || error) && (
          <div className={`notice ${error ? "error" : "ok"}`}>
            {error ? <CircleAlert size={16} /> : <CheckCircle2 size={16} />}
            <span>{error || notice}</span>
          </div>
        )}

        <div className="main-grid">
          <RepoGraph3D
            graph={graph}
            selectedIssue={selectedIssue}
            onSelectIssue={setSelectedIssue}
            issues={issues}
          />
          <IssueSidebar
            issues={issues}
            selectedIssue={selectedIssue}
            onSelectIssue={setSelectedIssue}
            filters={issueFilters}
            onFiltersChange={setIssueFilters}
          />
        </div>
      </section>

      <aside className="right-rail">
        <IssueDetail
          issue={selectedIssue}
          graph={graph}
          busy={busy}
          onExplain={explain}
          onFeedback={submitFeedback}
        />
        <HealthPanel health={health} />
      </aside>
    </main>
  );
}

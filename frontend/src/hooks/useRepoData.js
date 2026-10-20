import { useState, useCallback } from "react";
import { api, exportContext } from "../utils/api";

export function useRepoData(flash) {
  const [repoUrl, setRepoUrl] = useState("");
  const [activeRepo, setActiveRepo] = useState(null);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [issues, setIssues] = useState([]);
  const [health, setHealth] = useState(null);
  const [ingestStatus, setIngestStatus] = useState({ stage: "queued", progress: 0 });
  const [busy, setBusy] = useState("");

  const ingest = useCallback(async (targetUrl = null) => {
    const url = (targetUrl || repoUrl).trim();
    if (!url) return null;
    setBusy("ingest");
    setIngestStatus({ stage: "queued", progress: 0 });
    try {
      const initRes = await api("/api/repos", { method: "POST", body: JSON.stringify({ url }) });
      
      // If async queued, poll status
      if (initRes.status === "queued") {
        let isDone = false;
        while (!isDone) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const status = await api(`/api/repos/ingest/status?url=${encodeURIComponent(url)}`);
          
          setIngestStatus({ stage: status.stage, progress: status.progress });
          
          if (status.stage === "completed") {
            isDone = true;
          } else if (status.stage === "failed") {
            throw new Error(status.error || "Ingestion failed.");
          }
        }
      }

      // Fetch completed repo payload from cache
      const repo = await api("/api/repos", { method: "POST", body: JSON.stringify({ url }) });
      setActiveRepo(repo);

      const [g, iss, h] = await Promise.all([
        api(`/api/repos/${repo.id}/graph`),
        api(`/api/repos/${repo.id}/issues`),
        api(`/api/repos/${repo.id}/health`),
      ]);
      setGraph(g);
      setIssues(iss);
      setHealth(h);
      setIngestStatus({ stage: "completed", progress: 100 });
      flash(`Loaded ${repo.owner}/${repo.repo}`);
      return { success: true, firstIssue: iss[0] || null, repo, graph: g, issues: iss, health: h };
    } catch (err) {
      flash(err.message, "error");
      return null;
    } finally {
      setBusy("");
    }
  }, [repoUrl, flash]);

  const explain = useCallback(
    async (issue, onDone) => {
      if (!issue) return;
      setBusy(`explain-${issue.id}`);
      try {
        const data = await api(`/api/issues/${issue.id}/explain`, {
          method: "POST",
          body: JSON.stringify({ repo_id: activeRepo.id }),
        });
        const patch = { explanation: data.explanation };
        setIssues((prev) => prev.map((i) => (i.id === issue.id ? { ...i, ...patch } : i)));
        onDone?.(patch);
      } catch (err) {
        flash(err.message, "error");
      } finally {
        setBusy("");
      }
    },
    [activeRepo, flash]
  );

  const [repoExplanation, setRepoExplanation] = useState(null);

  const explainRepo = useCallback(async () => {
    if (!activeRepo) return;
    setBusy("explain-repo");
    setRepoExplanation(null);
    try {
      const data = await api(`/api/repos/${activeRepo.id}/explain`, { method: "POST", body: JSON.stringify({}) });
      setRepoExplanation(data.explanation);
    } catch (err) {
      flash(err.message, "error");
    } finally {
      setBusy("");
    }
  }, [activeRepo, flash]);

  const feedback = useCallback(
    async (issue, filePath, type) => {
      try {
        await api(`/api/mappings/${issue.id}/feedback`, {
          method: "POST",
          body: JSON.stringify({ file_path: filePath, feedback_type: type }),
        });
        flash("Feedback saved");
      } catch (err) {
        flash(err.message, "error");
      }
    },
    [flash]
  );

  const doExport = useCallback(
    async (format, selectedIssue) => {
      if (!activeRepo) return;
      setBusy(`export-${format}`);
      try {
        const payload = await exportContext(activeRepo.id, {
          scope: selectedIssue ? "issue" : "repo",
          issueId: selectedIssue?.id,
          format,
          share: true,
        });
        const text = format === "json" ? JSON.stringify(payload, null, 2) : payload;
        await navigator.clipboard.writeText(text);
        flash(`Copied ${format.toUpperCase()} to clipboard`);
      } catch (err) {
        flash(err.message, "error");
      } finally {
        setBusy("");
      }
    },
    [activeRepo, flash]
  );

  return {
    repoUrl, setRepoUrl, activeRepo, graph, issues, setIssues, health, busy,
    ingest, explain, feedback, doExport,
    repoExplanation, explainRepo, clearRepoExplanation: () => setRepoExplanation(null),
    ingestStatus,
  };
}

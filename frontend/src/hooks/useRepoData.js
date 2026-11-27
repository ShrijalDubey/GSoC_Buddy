// Hook for loading repository metadata, issues, background sync, health audit, AI explanation, and exports.
import { useState, useCallback, useRef, useEffect } from "react";
import { api, exportContext } from "../utils/api";
import { getProfile } from "../utils/storage";

function hasProfilePreferences(profile) {
  if (!profile) return false;
  return (
    (profile.manual_languages?.length || 0) > 0 ||
    (profile.manual_topics?.length || 0) > 0 ||
    (profile.manual_files?.length || 0) > 0 ||
    (profile.domains?.length || 0) > 0
  );
}

export function useRepoData(flash) {
  const [repoUrl, setRepoUrl] = useState("");
  const [activeRepo, setActiveRepo] = useState(null);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [issues, setIssues] = useState([]);
  const [health, setHealth] = useState(null);
  const [ingestStatus, setIngestStatus] = useState({ stage: "queued", progress: 0 });
  const [busy, setBusy] = useState("");
  const [slowLoad, setSlowLoad] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const syncRunIdRef = useRef(0);

  useEffect(() => {
    api("/health")
      .then((data) => {
        if (typeof data?.ai_enabled === "boolean") {
          setAiEnabled(data.ai_enabled);
        }
      })
      .catch(() => {});
  }, []);

  const fetchIssuesForRepo = useCallback(async (repoId, profileOverride = null) => {
    const profile = profileOverride || getProfile();
    if (hasProfilePreferences(profile)) {
      return api(`/api/repos/${repoId}/issues/score`, {
        method: "POST",
        body: JSON.stringify(profile),
      });
    }
    return api(`/api/repos/${repoId}/issues`);
  }, []);

  const rescoreIssues = useCallback(
    async (profileOverride = null) => {
      if (!activeRepo?.id) return;
      try {
        const scored = await fetchIssuesForRepo(activeRepo.id, profileOverride);
        setIssues(scored);
      } catch {
        // ignore background rescore failures
      }
    },
    [activeRepo?.id, fetchIssuesForRepo]
  );

  const pollBackgroundSync = useCallback(
    async (repoId, runId) => {
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (syncRunIdRef.current !== runId) return;
        try {
          const st = await api(`/api/repos/${repoId}/sync/status`);
          if (syncRunIdRef.current !== runId) return;

          if (st.stage === "completed") {
            const [iss, h] = await Promise.all([
              fetchIssuesForRepo(repoId),
              api(`/api/repos/${repoId}/health`),
            ]);
            if (syncRunIdRef.current !== runId) return;
            setIssues(iss);
            setHealth(h);

            const sum = st.summary || {};
            setActiveRepo((prev) =>
              prev && prev.id === repoId
                ? {
                    ...prev,
                    ingested_at: sum.ingested_at || prev.ingested_at,
                    open_issue_count: sum.open_issue_count ?? iss.length,
                    issues_truncated: sum.issues_truncated ?? prev.issues_truncated,
                  }
                : prev
            );

            const added = sum.added || 0;
            const closed = sum.closed || 0;
            const updated = sum.updated || 0;
            if (added > 0 || closed > 0) {
              flash(`Updated: ${added} new, ${closed} closed`);
            } else if (updated > 0) {
              flash(`Updated ${updated} issue${updated === 1 ? "" : "s"}`);
            }
            return;
          }

          if (st.stage === "failed") {
            flash("Couldn't refresh issues right now", "error");
            return;
          }

          if (st.stage === "idle") return;
        } catch {
          if (syncRunIdRef.current !== runId) return;
          flash("Couldn't refresh issues right now", "error");
          return;
        }
      }
    },
    [flash, fetchIssuesForRepo]
  );

  const ingest = useCallback(
    async (targetUrl = null, forceRefresh = false) => {
      const url = (targetUrl || repoUrl).trim();
      if (!url) return null;
      syncRunIdRef.current += 1;
      const currentRunId = syncRunIdRef.current;

      setBusy("ingest");
      setSlowLoad(false);
      const slowTimer = setTimeout(() => setSlowLoad(true), 4000);
      setIngestStatus({ stage: "queued", progress: 0 });
      try {
        const initRes = await api("/api/repos", {
          method: "POST",
          body: JSON.stringify({ url, force_refresh: forceRefresh }),
        });

        let repo = initRes;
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
          repo = await api("/api/repos", { method: "POST", body: JSON.stringify({ url }) });
        }

        setActiveRepo(repo);

        const [g, iss, h] = await Promise.all([
          api(`/api/repos/${repo.id}/graph`),
          fetchIssuesForRepo(repo.id),
          api(`/api/repos/${repo.id}/health`),
        ]);
        setGraph(g);
        setIssues(iss);
        setHealth(h);
        setIngestStatus({ stage: "completed", progress: 100 });
        flash(`Loaded ${repo.owner}/${repo.repo}`);

        if (repo.sync_started || repo.sync_running) {
          pollBackgroundSync(repo.id, currentRunId);
        }

        return { success: true, firstIssue: iss[0] || null, repo, graph: g, issues: iss, health: h };
      } catch (err) {
        flash(err.message, "error");
        return null;
      } finally {
        clearTimeout(slowTimer);
        setSlowLoad(false);
        setBusy("");
      }
    },
    [repoUrl, flash, pollBackgroundSync, fetchIssuesForRepo]
  );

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
    repoUrl, setRepoUrl, activeRepo, graph, issues, setIssues, health, busy, slowLoad, aiEnabled,
    ingest, explain, rescoreIssues, doExport,
    repoExplanation, explainRepo, clearRepoExplanation: () => setRepoExplanation(null),
    ingestStatus,
  };
}

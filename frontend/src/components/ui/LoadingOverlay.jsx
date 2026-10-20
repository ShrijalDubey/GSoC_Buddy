import logo from "../../assets/logo.png";
import wLogo from "../../assets/wLogo.png";

export default function LoadingOverlay({ show, stage, progress, theme }) {
  if (!show) return null;

  const stageLabels = {
    "queued": "Queued for processing...",
    "fetching_metadata": "Fetching repository metadata...",
    "fetching_files": "Fetching repository file tree...",
    "downloading_contents": "Downloading prioritized file contents...",
    "building_graph": "Building dependency graph...",
    "mapping_issues": "Running issue-to-file mappings...",
    "calculating_signals": "Computing fit and difficulty signals...",
    "completed": "Finishing up...",
    "failed": "Ingestion failed."
  };

  const currentLabel = stageLabels[stage] || "Ingesting repository...";

  return (
    <div className="loading-overlay">
      <div className="loading-card">
        <img src={theme === "dark" ? wLogo : logo} className="loading-logo pulsing-logo" alt="Loading..." />
        <p>{currentLabel}</p>
        {progress !== undefined && progress > 0 && (
          <div style={{ width: "100%", background: "var(--border-strong)", height: "6px", borderRadius: "3px", overflow: "hidden", margin: "10px 0 15px 0" }}>
            <div style={{ width: `${progress}%`, background: "var(--accent-gradient)", height: "100%", transition: "width 0.3s ease" }} />
          </div>
        )}
        <small>Building graph · mapping issues · computing signals</small>
        <small className="loading-note">Please be patient. Larger repositories may take a little longer.</small>
      </div>
    </div>
  );
}

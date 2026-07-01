import { Activity, Clock3, FileCheck2 } from "lucide-react";
import { SafeText } from "../utils/SafeText";

function formatHours(hours) {
  if (hours == null) return "Unknown";
  if (hours < 24) return `${Math.round(hours)}h median response`;
  return `${Math.round(hours / 24)}d median response`;
}

export default function HealthPanel({ health }) {
  if (!health) {
    return (
      <section className="panel">
        <h2>Repo health</h2>
        <p className="muted">Load a repository to see maintainer signals.</p>
      </section>
    );
  }

  const responsiveness = health.responsiveness || {};

  return (
    <>
      <section className="panel health-panel">
        <div className="panel-title">
          <Activity size={16} />
          <h2>Health signals</h2>
        </div>
        <div className="health-grid">
          <div className="health-stat">
            <Clock3 size={16} />
            <div>
              <strong>{formatHours(responsiveness.median_first_response_hours)}</strong>
              <span>First response</span>
            </div>
          </div>
          <div className="health-stat">
            <Activity size={16} />
            <div>
              <strong>
                {responsiveness.merge_rate != null
                  ? `${Math.round(responsiveness.merge_rate * 100)}% merge rate`
                  : "Unknown merge rate"}
              </strong>
              <span>Maintainer throughput</span>
            </div>
          </div>
        </div>
        {health.setup_hint && (
          <p className="setup-hint">Setup: <SafeText value={health.setup_hint} /></p>
        )}
      </section>

      <section className="panel">
        <div className="panel-title">
          <FileCheck2 size={16} />
          <h2>Contribution guidelines</h2>
        </div>
        {health.guidelines?.length ? (
          <ul className="guidelines">
            {health.guidelines.map((item) => (
              <li key={item}><SafeText value={item} /></li>
            ))}
          </ul>
        ) : (
          <p className="muted">No checklist extracted from CONTRIBUTING docs.</p>
        )}
        {health.files_present?.length > 0 && (
          <p className="files-present">Found: {health.files_present.join(", ")}</p>
        )}
      </section>
    </>
  );
}

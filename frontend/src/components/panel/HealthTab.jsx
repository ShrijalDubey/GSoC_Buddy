import { Zap, Clock, ShieldCheck, Terminal } from "lucide-react";
import { SafeText } from "../../utils/SafeText";
import { fmtHours } from "../../utils/format";

export default function HealthTab({ health }) {
  if (!health) return <div className="empty-state">Load a repository to see health signals.</div>;
  const r = health.responsiveness || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="section-header"><Zap size={11} /> Responsiveness</div>
      <div className="health-grid">
        <div className="health-card">
          <Clock size={15} />
          <div className="health-card-info">
            <strong>{fmtHours(r.median_first_response_hours)}</strong>
            <span>First response</span>
          </div>
        </div>
        <div className="health-card">
          <ShieldCheck size={15} />
          <div className="health-card-info">
            <strong>{r.merge_rate != null ? `${Math.round(r.merge_rate * 100)}%` : "—"}</strong>
            <span>PR merge rate</span>
          </div>
        </div>
      </div>

      {health.setup_hint && (
        <>
          <div className="section-header"><Terminal size={11} /> Environment Setup</div>
          <div className="desc-box"><SafeText value={health.setup_hint} /></div>
        </>
      )}

      {health.guidelines?.length > 0 && (
        <>
          <div className="section-header"><ShieldCheck size={11} /> Contribution Guidelines</div>
          <ul className="guideline-list">
            {health.guidelines.map((g, i) => <li key={i}><SafeText value={g} /></li>)}
          </ul>
        </>
      )}
    </div>
  );
}

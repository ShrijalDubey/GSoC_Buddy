import { useState, useEffect } from "react";
import { Zap, Clock, ShieldCheck, Terminal, CheckCircle2 } from "lucide-react";
import { SafeText } from "../../utils/SafeText";
import { fmtHours } from "../../utils/format";

export default function HealthTab({ health, activeRepo }) {
  const [checkedItems, setCheckedItems] = useState({});

  useEffect(() => {
    if (!activeRepo) return;
    try {
      const saved = localStorage.getItem(`onboarding-${activeRepo.id}`);
      if (saved) setCheckedItems(JSON.parse(saved));
      else setCheckedItems({});
    } catch (e) {
      setCheckedItems({});
    }
  }, [activeRepo?.id]);

  const toggleCheck = (key) => {
    const next = { ...checkedItems, [key]: !checkedItems[key] };
    setCheckedItems(next);
    if (activeRepo) {
      localStorage.setItem(`onboarding-${activeRepo.id}`, JSON.stringify(next));
    }
  };

  if (!health) return <div className="empty-state">Load a repository to see health signals.</div>;
  const r = health.responsiveness || {};

  // Build checklist items
  const checklist = [];
  if (health.setup_hint) {
    checklist.push({
      key: "setup",
      label: `Environment Setup: ${health.setup_hint}`,
      type: "setup"
    });
  }
  if (health.guidelines && health.guidelines.length > 0) {
    health.guidelines.forEach((g, idx) => {
      checklist.push({
        key: `guide-${idx}`,
        label: g,
        type: "guide"
      });
    });
  }

  const completedCount = checklist.filter(item => checkedItems[item.key]).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="section-header"><Zap size={11} /> Responsiveness</div>
      <div className="health-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
        <div className="health-card" style={{ background: "var(--bg-tint)", border: "1px solid var(--green-200)", padding: "10px", borderRadius: "6px", display: "flex", alignItems: "center", gap: "8px" }}>
          <Clock size={15} style={{ color: "var(--accent-dark)" }} />
          <div className="health-card-info" style={{ display: "flex", flexDirection: "column" }}>
            <strong style={{ fontSize: "14px", color: "var(--text-primary)" }}>{fmtHours(r.median_first_response_hours)}</strong>
            <span style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>First response</span>
          </div>
        </div>
        <div className="health-card" style={{ background: "var(--bg-tint)", border: "1px solid var(--green-200)", padding: "10px", borderRadius: "6px", display: "flex", alignItems: "center", gap: "8px" }}>
          <ShieldCheck size={15} style={{ color: "var(--accent-dark)" }} />
          <div className="health-card-info" style={{ display: "flex", flexDirection: "column" }}>
            <strong style={{ fontSize: "14px", color: "var(--text-primary)" }}>{r.merge_rate != null ? `${Math.round(r.merge_rate * 100)}%` : "—"}</strong>
            <span style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>PR merge rate</span>
          </div>
        </div>
      </div>

      {checklist.length > 0 && (
        <>
          <div className="section-header" style={{ marginTop: "10px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><CheckCircle2 size={11} /> Onboarding Checklist</span>
            <span style={{ fontSize: "10px", color: "var(--text-accent)", fontWeight: "bold" }}>
              {completedCount} of {checklist.length} done
            </span>
          </div>
          
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {checklist.map((item) => {
              const isDone = !!checkedItems[item.key];
              return (
                <div 
                  key={item.key} 
                  onClick={() => toggleCheck(item.key)}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "10px 12px",
                    background: isDone ? "var(--green-50)" : "var(--bg-card)",
                    border: isDone ? "1px solid var(--green-150)" : "1px solid var(--border)",
                    borderRadius: "6px",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                    boxShadow: "var(--shadow-xs)"
                  }}
                >
                  <input 
                    type="checkbox" 
                    checked={isDone}
                    onChange={() => {}} // Handled by div onClick
                    style={{ 
                      marginTop: "3px", 
                      cursor: "pointer",
                      width: "14px",
                      height: "14px",
                      accentColor: "var(--accent)"
                    }}
                  />
                  <div style={{ 
                    flex: 1, 
                    fontSize: "12px", 
                    lineHeight: "1.4",
                    color: isDone ? "var(--text-muted)" : "var(--text-secondary)",
                    textDecoration: isDone ? "line-through" : "none",
                    fontFamily: item.type === "setup" ? "'JetBrains Mono', monospace" : "inherit"
                  }}>
                    <SafeText value={item.label} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

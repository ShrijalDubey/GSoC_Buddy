import { useState, useEffect } from "react";
import { Zap, Clock, ShieldCheck, Terminal, CheckCircle2, FileCheck, MessageSquare, Award, Copy, Check } from "lucide-react";
import { SafeText } from "../../utils/SafeText";
import { fmtHours } from "../../utils/format";

export default function HealthTab({ health, activeRepo }) {
  const [checkedItems, setCheckedItems] = useState({});
  const [copiedSetup, setCopiedSetup] = useState(false);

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

  const copySetupHint = () => {
    if (!health?.setup_hint) return;
    navigator.clipboard.writeText(health.setup_hint);
    setCopiedSetup(true);
    setTimeout(() => setCopiedSetup(false), 2000);
  };

  if (!health) {
    return <div className="empty-state">Load a repository to inspect its health signals and contributor readiness.</div>;
  }

  const r = health.responsiveness || {};
  const score = health.health_score ?? 75;
  const grade = health.health_grade ?? "B";
  const files = health.files_present || {};
  const breakdown = health.breakdown || [];

  // Build actionable checklist
  const checklist = [];
  if (health.setup_hint) {
    checklist.push({
      key: "setup",
      label: `Local Environment Setup: ${health.setup_hint}`,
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
  const progressPercent = checklist.length > 0 ? Math.round((completedCount / checklist.length) * 100) : 0;

  return (
    <div className="health-tab-container">
      {/* ── Top Grade & Score Banner ── */}
      <div className="health-score-banner">
        <div className="score-circle-wrap">
          <div className="score-circle">
            <span className="score-number">{score}</span>
            <span className="score-max">/100</span>
          </div>
        </div>

        <div className="score-meta">
          <div className="score-grade-row">
            <span className="score-label">GSoC Contributor Readiness</span>
            <span className={`grade-pill grade-${grade.toLowerCase().replace(/[^a-z]/g, "")}`}>
              Grade {grade}
            </span>
          </div>
          <p className="score-description">
            Evaluated on repository documentation, beginner-friendly issue backlog, community discussion, and local setup readiness.
          </p>
        </div>
      </div>

      {/* ── Core Health Metrics Grid ── */}
      <div className="health-grid">
        <div className="health-stat-card">
          <div className="stat-icon-wrap"><Clock size={16} /></div>
          <div className="stat-content">
            <span className="stat-val">
              {r.median_first_response_hours != null ? fmtHours(r.median_first_response_hours) : "Not enough data"}
            </span>
            <span className="stat-label">Avg First Response</span>
          </div>
        </div>

        <div className="health-stat-card">
          <div className="stat-icon-wrap"><ShieldCheck size={16} /></div>
          <div className="stat-content">
            <span className="stat-val">{r.merge_rate != null ? `${Math.round(r.merge_rate * 100)}%` : "Not enough data"}</span>
            <span className="stat-label">PR Merge Rate</span>
          </div>
        </div>

        <div className="health-stat-card">
          <div className="stat-icon-wrap"><Award size={16} /></div>
          <div className="stat-content">
            <span className="stat-val">{r.easy_issues ?? 0}</span>
            <span className="stat-label">Beginner Issues ({Math.round((r.easy_ratio || 0) * 100)}%)</span>
          </div>
        </div>

        <div className="health-stat-card">
          <div className="stat-icon-wrap"><MessageSquare size={16} /></div>
          <div className="stat-content">
            <span className="stat-val">{r.avg_comments != null ? `${r.avg_comments}` : "—"}</span>
            <span className="stat-label">Avg Comments / Issue</span>
          </div>
        </div>
      </div>

      {/* ── Documentation Files Audit ── */}
      <div className="health-section">
        <div className="health-section-head">
          <FileCheck size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
          <span>Documentation Audit</span>
        </div>
        <div className="docs-badge-grid">
          <div className={`doc-audit-chip ${files.readme ? "doc-chip-ok" : "doc-chip-missing"}`}>
            <span className="doc-dot" /> README
          </div>
          <div className={`doc-audit-chip ${files.contributing ? "doc-chip-ok" : "doc-chip-missing"}`}>
            <span className="doc-dot" /> CONTRIBUTING
          </div>
          <div className={`doc-audit-chip ${files.license ? "doc-chip-ok" : "doc-chip-missing"}`}>
            <span className="doc-dot" /> LICENSE
          </div>
          <div className={`doc-audit-chip ${files.code_of_conduct ? "doc-chip-ok" : "doc-chip-missing"}`}>
            <span className="doc-dot" /> CODE_OF_CONDUCT
          </div>
        </div>
      </div>

      {/* ── Category Breakdown ── */}
      {breakdown.length > 0 && (
        <div className="health-section">
          <div className="health-section-head">
            <Zap size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
            <span>Health Breakdown</span>
          </div>
          <div className="breakdown-list">
            {breakdown.map((b, idx) => {
              const pct = Math.round((b.score / b.max) * 100);
              return (
                <div key={idx} className="breakdown-item">
                  <div className="breakdown-item-header">
                    <span className="breakdown-category">{b.category}</span>
                    <span className="breakdown-score">{b.score}/{b.max} pts</span>
                  </div>
                  <div className="breakdown-bar-bg">
                    <div 
                      className="breakdown-bar-fill" 
                      style={{ width: `${pct}%`, background: pct >= 75 ? "var(--gsoc-yellow)" : pct >= 50 ? "#F59E0B" : "#DC2626" }} 
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Dev Environment Setup Hint ── */}
      {health.setup_hint && (
        <div className="setup-hint-card">
          <div className="setup-hint-head">
            <div className="setup-hint-title">
              <Terminal size={13} />
              <span>Recommended Dev Environment</span>
            </div>
            <button className="btn-copy-setup" onClick={copySetupHint} title="Copy setup command">
              {copiedSetup ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedSetup ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <code className="setup-hint-code">{health.setup_hint}</code>
        </div>
      )}

      {/* ── Interactive Onboarding Checklist ── */}
      {checklist.length > 0 && (
        <div className="health-section">
          <div className="health-section-head" style={{ justifyContent: "space-between" }}>
            <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <CheckCircle2 size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
              <span>Contributor Onboarding Checklist</span>
            </span>
            <span className="checklist-progress-badge">
              {completedCount} / {checklist.length} ({progressPercent}%)
            </span>
          </div>

          <div className="checklist-progress-bar">
            <div className="checklist-progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>

          <div className="checklist-items-wrap">
            {checklist.map((item) => {
              const isDone = !!checkedItems[item.key];
              return (
                <div 
                  key={item.key} 
                  onClick={() => toggleCheck(item.key)}
                  className={`checklist-item ${isDone ? "checklist-item-done" : ""}`}
                >
                  <input 
                    type="checkbox" 
                    checked={isDone}
                    onChange={() => {}} // Controlled via parent div onClick
                    className="checklist-checkbox"
                  />
                  <div className="checklist-label">
                    <SafeText value={item.label} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { X, Sparkles, Copy, Check, BookOpen, Layers } from "lucide-react";

export default function ExplainRepoModal({ open, loading, text, onClose, activeRepo }) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = () => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Basic formatted rendering of markdown-like text
  const renderFormattedText = (raw) => {
    if (!raw) return null;
    const lines = raw.split("\n");
    return lines.map((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("### ")) {
        return (
          <h4 key={idx} className="explain-h3">
            {trimmed.replace(/^###\s+/, "")}
          </h4>
        );
      }
      if (trimmed.startsWith("## ")) {
        return (
          <h3 key={idx} className="explain-h2">
            {trimmed.replace(/^##\s+/, "")}
          </h3>
        );
      }
      if (trimmed.startsWith("# ")) {
        return (
          <h2 key={idx} className="explain-h1">
            {trimmed.replace(/^#\s+/, "")}
          </h2>
        );
      }
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        return (
          <div key={idx} className="explain-bullet">
            <span className="explain-bullet-dot" />
            <span>{trimmed.replace(/^[-*]\s+/, "")}</span>
          </div>
        );
      }
      if (!trimmed) {
        return <div key={idx} style={{ height: "8px" }} />;
      }
      return (
        <p key={idx} className="explain-p">
          {trimmed}
        </p>
      );
    });
  };

  return (
    <div className="explain-overlay" onClick={onClose}>
      <div className="explain-modal" onClick={(e) => e.stopPropagation()}>
        <div className="explain-modal-head">
          <div className="explain-head-title">
            <span className="explain-icon-badge"><Sparkles size={14} /></span>
            <div>
              <span className="explain-title-text">Repository Architecture & GSoC Guide</span>
              {activeRepo && (
                <span className="explain-subtitle-text">
                  {activeRepo.owner}/{activeRepo.repo}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {text && !loading && (
              <button className="btn-explain-copy" onClick={handleCopy} title="Copy explanation to clipboard">
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            )}
            <button className="btn-modal-close" onClick={onClose} title="Close">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="explain-modal-body">
          {loading ? (
            <div className="explain-loading-skeleton">
              <div className="skeleton-pulse-header">
                <Sparkles size={16} className="spinning" style={{ color: "var(--gsoc-yellow-active)" }} />
                <span>Analyzing repository architecture and tech stack...</span>
              </div>
              <div className="skeleton-bar" style={{ width: "90%", height: "14px" }} />
              <div className="skeleton-bar" style={{ width: "100%", height: "14px" }} />
              <div className="skeleton-bar" style={{ width: "75%", height: "14px" }} />
              <div style={{ height: "12px" }} />
              <div className="skeleton-bar" style={{ width: "40%", height: "20px" }} />
              <div className="skeleton-bar" style={{ width: "95%", height: "14px" }} />
              <div className="skeleton-bar" style={{ width: "85%", height: "14px" }} />
            </div>
          ) : text ? (
            <div className="explain-content-formatted">
              {renderFormattedText(text)}
            </div>
          ) : (
            <div className="explain-empty">
              <BookOpen size={24} style={{ color: "var(--gray-400)", marginBottom: 8 }} />
              <p>No explanation generated yet. Click "Explain Repo" to generate an overview.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

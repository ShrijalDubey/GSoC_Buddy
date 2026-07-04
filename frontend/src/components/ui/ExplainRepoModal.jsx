import { X, Sparkles } from "lucide-react";

export default function ExplainRepoModal({ open, loading, text, onClose }) {
  if (!open) return null;
  return (
    <div className="explain-overlay" onClick={onClose}>
      <div className="explain-modal" onClick={(e) => e.stopPropagation()}>
        <div className="explain-modal-head">
          <span><Sparkles size={14} /> Repo Explainer</span>
          <button className="map-btn" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="explain-modal-body">
          {loading ? <p className="explain-loading">Reading the codebase…</p> : <p>{text}</p>}
        </div>
      </div>
    </div>
  );
}

import "./SkeletonLoader.css";

export default function SkeletonLoader({ type = "issues" }) {
  if (type === "issues") {
    return (
      <div className="skeleton-container">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton-card pulsing-skeleton">
            <div className="skeleton-row skeleton-header">
              <div className="skeleton-bar skeleton-small" />
              <div className="skeleton-bar skeleton-small" />
            </div>
            <div className="skeleton-bar skeleton-full" />
            <div className="skeleton-bar skeleton-med" />
            <div className="skeleton-row skeleton-footer">
              <div className="skeleton-bar skeleton-small" />
              <div className="skeleton-bar skeleton-small" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "detail") {
    return (
      <div className="skeleton-container">
        <div className="skeleton-card pulsing-skeleton" style={{ height: "120px" }}>
          <div className="skeleton-bar skeleton-small" />
          <div className="skeleton-bar skeleton-full" style={{ height: "24px" }} />
          <div className="skeleton-row">
            <div className="skeleton-bar skeleton-small" />
            <div className="skeleton-bar skeleton-small" />
          </div>
        </div>
        <div className="skeleton-row" style={{ marginTop: "16px" }}>
          <div className="skeleton-bar skeleton-full" />
        </div>
        <div className="skeleton-card pulsing-skeleton" style={{ height: "180px", marginTop: "16px" }}>
          <div className="skeleton-bar skeleton-med" />
          <div className="skeleton-bar skeleton-full" />
          <div className="skeleton-bar skeleton-full" />
          <div className="skeleton-bar skeleton-med" />
        </div>
      </div>
    );
  }

  if (type === "health") {
    return (
      <div className="skeleton-container" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <div className="skeleton-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div className="skeleton-card pulsing-skeleton" style={{ height: "54px" }} />
          <div className="skeleton-card pulsing-skeleton" style={{ height: "54px" }} />
        </div>
        <div className="skeleton-card pulsing-skeleton" style={{ height: "200px" }}>
          <div className="skeleton-bar skeleton-med" />
          <div className="skeleton-bar skeleton-full" />
          <div className="skeleton-bar skeleton-full" />
        </div>
      </div>
    );
  }

  return null;
}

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

  if (type === "projects") {
    return (
      <div className="skeleton-projects-grid">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="skeleton-project-card skeleton-shimmer">
            <div className="skeleton-row" style={{ marginBottom: "10px" }}>
              <div className="skeleton-bar" style={{ width: "75px", height: "18px", borderRadius: "4px" }} />
              <div className="skeleton-bar" style={{ width: "100px", height: "14px", borderRadius: "4px" }} />
            </div>
            <div className="skeleton-bar skeleton-full" style={{ height: "16px", marginBottom: "8px" }} />
            <div className="skeleton-bar" style={{ width: "70%", height: "14px", marginBottom: "12px" }} />
            <div className="skeleton-bar skeleton-full" style={{ height: "12px", marginBottom: "5px" }} />
            <div className="skeleton-bar" style={{ width: "88%", height: "12px", marginBottom: "16px" }} />
            <div className="skeleton-row">
              <div className="skeleton-bar" style={{ width: "130px", height: "26px", borderRadius: "4px" }} />
              <div className="skeleton-bar" style={{ width: "95px", height: "26px", borderRadius: "4px" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "orgs") {
    return (
      <div className="skeleton-container" style={{ gap: "8px" }}>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="skeleton-card skeleton-shimmer" style={{ padding: "10px 12px", flexDirection: "row", alignItems: "center", gap: "10px" }}>
            <div className="skeleton-bar" style={{ width: "28px", height: "28px", borderRadius: "6px", flexShrink: 0 }} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
              <div className="skeleton-bar skeleton-med" style={{ height: "12px" }} />
              <div className="skeleton-bar skeleton-small" style={{ height: "10px", width: "45%" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return null;
}

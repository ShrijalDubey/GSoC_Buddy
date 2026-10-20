import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an unhandled render error:", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div
          className="error-boundary-card"
          style={{
            padding: "20px",
            margin: "16px",
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: "8px",
            color: "#991B1B",
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, marginBottom: "8px" }}>
            <AlertTriangle size={18} color="#DC2626" />
            <span>Unable to render view</span>
          </div>
          <p style={{ fontSize: "12px", color: "#7F1D1D", marginBottom: "14px", whiteSpace: "pre-wrap" }}>
            {this.state.error?.message || "An unexpected error occurred while displaying this section."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 14px",
              background: "#1F1F1F",
              color: "#FEBD17",
              border: "1px solid #FEBD17",
              borderRadius: "6px",
              cursor: "pointer",
              fontWeight: 600,
              fontSize: "12px",
            }}
          >
            <RefreshCw size={12} /> Reload Section
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

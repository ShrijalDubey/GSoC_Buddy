import logo from "../../assets/logo.png";

export default function LoadingOverlay({ show }) {
  if (!show) return null;
  return (
    <div className="loading-overlay">
      <div className="loading-card">
        <img src={logo} className="loading-logo pulsing-logo" alt="Loading..." />
        <p>Ingesting repository...</p>
        <small>Building graph · mapping issues · computing signals</small>
        <small className="loading-note">Please be patient. Larger repositories may take a little longer.</small>
      </div>
    </div>
  );
}

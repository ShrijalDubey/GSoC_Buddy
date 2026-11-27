// Public landing page introducing GSoC Buddy's issue triage and repo explanation features.
import { ArrowRight, GitBranch, Map, Sparkles, ShieldCheck, ExternalLink } from "lucide-react";
import logo from "../assets/logo.png";
import "../styles/landing.css";

const PROJECT_REPO_URL = "https://github.com/ShrijalDubey/GSoC_Buddy";

const FEATURES = [
  { icon: <Map size={20} />, title: "Issue difficulty & fit scoring", text: "See clear difficulty ratings and first-PR confidence scores so you can pick issues matched to your experience." },
  { icon: <Sparkles size={20} />, title: "AI-mapped issues & repo guide", text: "Open issues are automatically matched to the files most likely to fix them, with plain-English repo explanations." },
  { icon: <ShieldCheck size={20} />, title: "Repo health signals", text: "Response time, merge rate, and setup instructions surface instantly so you know what you're getting into." },
];

export default function LandingPage({ onTryItOut }) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-brand">
          <img src={logo} alt="GSoC Buddy logo" className="landing-brand-logo" />
          <span>GSoC Buddy</span>
        </div>
        <a className="landing-nav-link" href={PROJECT_REPO_URL} target="_blank" rel="noreferrer">
          <ExternalLink size={15} /> GitHub
        </a>
      </header>

      <section className="landing-hero">
        <span className="landing-pill"><GitBranch size={12} /> Open source contribution, simplified</span>
        <h1>
          Find your first PR <span className="accent-text">without the guesswork</span>
        </h1>
        <p className="landing-sub">
          GSoC Buddy scores open issues by difficulty and first-PR confidence, maps them to the
          exact source files to edit, and explains any repository in seconds.
        </p>
        <div className="landing-cta-row">
          <button className="btn-try" onClick={onTryItOut}>
            Try it out <ArrowRight size={16} />
          </button>
          <span className="landing-cta-hint">No sign-up needed — paste a repo URL and go.</span>
        </div>

        <div className="landing-hero-visual">
          <div className="hero-node hero-node-mapped" style={{ top: "22%", left: "46%" }} />
          <div className="hero-node hero-node-neighbor" style={{ top: "55%", left: "30%" }} />
          <div className="hero-node hero-node-neighbor" style={{ top: "60%", left: "64%" }} />
          <div className="hero-node hero-node-default" style={{ top: "20%", left: "18%" }} />
          <div className="hero-node hero-node-default" style={{ top: "78%", left: "48%" }} />
          <svg className="hero-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
            <line x1="46" y1="22" x2="30" y2="55" />
            <line x1="46" y1="22" x2="64" y2="60" />
            <line x1="18" y1="20" x2="46" y2="22" />
            <line x1="30" y1="55" x2="48" y2="78" />
          </svg>
        </div>
      </section>

      <section className="landing-features">
        {FEATURES.map((f) => (
          <div className="feature-card" key={f.title}>
            <div className="feature-icon">{f.icon}</div>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </section>

      <section className="landing-bottom-cta">
        <h2>Ready to explore a codebase?</h2>
        <button className="btn-try" onClick={onTryItOut}>
          Try it out <ArrowRight size={16} />
        </button>
      </section>

      <footer className="landing-footer">Built for contributors, by contributors.</footer>
    </div>
  );
}

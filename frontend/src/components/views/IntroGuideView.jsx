import {
  Compass,
  Building2,
  FolderGit2,
  GitBranch,
  ListTodo,
  Layers,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  GitFork,
  BookOpen,
  CheckCircle2,
  Copy,
} from "lucide-react";
import logo from "../../assets/logo.png";

export default function IntroGuideView({ onBrowseOrgs, onLoadSample }) {
  const sampleRepos = [
    { label: "pallets/flask", desc: "Python lightweight WSGI web application framework" },
    { label: "fastapi/fastapi", desc: "Modern, high-performance web framework for Python APIs" },
    { label: "expressjs/express", desc: "Fast, unopinionated, minimalist web framework for Node.js" },
  ];

  return (
    <div className="intro-guide-wrapper">
      <div className="intro-guide-container">
        {/* Brand Hero Banner */}
        <div className="intro-hero-banner">
        <div className="intro-brand-block">
          <img src={logo} alt="GSoC Buddy logo" className="intro-logo-img" />
          <div>
            <div className="intro-brand-badge">Open Source Contributor Intelligence</div>
            <h1 className="intro-hero-title">GSoC Buddy</h1>
            <p className="intro-hero-subtitle">
              Your intelligent companion for navigating open source codebases, discovering beginner-friendly issues, and exploring Google Summer of Code organizations.
            </p>
          </div>
        </div>

        <div className="intro-hero-actions">
          <button
            type="button"
            className="btn-intro-primary"
            onClick={onBrowseOrgs}
          >
            <Building2 size={16} />
            <span>Explore GSoC Organizations (2016–2026)</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {/* Quick Start / Sample Repos */}
      <div className="intro-samples-section">
        <div className="intro-samples-header">
          <span className="intro-section-badge">Quick Start</span>
          <h3>Try a sample repository to see AST mapping & issue triage in action</h3>
        </div>
        <div className="intro-samples-grid">
          {sampleRepos.map((s, idx) => (
            <div
              key={idx}
              className="intro-sample-card"
              onClick={() => onLoadSample && onLoadSample(`https://github.com/${s.label}`)}
              role="button"
              tabIndex={0}
            >
              <div className="sample-card-top">
                <span className="sample-repo-name">{s.label}</span>
                <span className="sample-load-badge">
                  Load <ArrowRight size={11} />
                </span>
              </div>
              <p className="sample-repo-desc">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Key Functions / Features Grid */}
      <div className="intro-features-section">
        <h2 className="intro-section-title">
          <Sparkles size={16} />
          <span>Platform Capabilities & Features</span>
        </h2>

        <div className="intro-features-grid">
          <div className="intro-feature-card">
            <div className="feature-icon-wrap yellow">
              <GitFork size={18} style={{ transform: "rotate(90deg)" }} />
            </div>
            <h4>2D Interactive Architecture Graph</h4>
            <p>
              Parses the repository AST, imports, and calls to generate a live dependency graph. Identify entry points, module clusters, and file connectivity visually.
            </p>
          </div>

          <div className="intro-feature-card">
            <div className="feature-icon-wrap blue">
              <ListTodo size={18} />
            </div>
            <h4>First-PR Confidence & Issue Matching</h4>
            <p>
              Classifies issue complexity (Easy, Medium, Hard) and computes a personalized First-PR confidence score based on issue clarity, active assignees, and code locality.
            </p>
          </div>

          <div className="intro-feature-card">
            <div className="feature-icon-wrap amber">
              <ShieldAlert size={18} />
            </div>
            <h4>Blast Radius & Centrality Risk</h4>
            <p>
              Evaluates the degree and PageRank centrality of target files before you start coding, warning you when modifying a file might introduce breaking architectural regressions.
            </p>
          </div>

          <div className="intro-feature-card">
            <div className="feature-icon-wrap purple">
              <Layers size={18} />
            </div>
            <h4>Duplicate Issue Intelligence</h4>
            <p>
              Automatically groups duplicate and overlapping issues using Jaccard and cosine text similarity, helping you avoid redundant work and coordinate effectively.
            </p>
          </div>

          <div className="intro-feature-card">
            <div className="feature-icon-wrap green">
              <Building2 size={18} />
            </div>
            <h4>519 GSoC Orgs & 12,000+ Past Projects</h4>
            <p>
              Search all mentoring organizations from 2016 through 2026. Explore project proposals, guidance docs, and actual student code deliverables from previous years.
            </p>
          </div>

          <div className="intro-feature-card">
            <div className="feature-icon-wrap red">
              <CheckCircle2 size={18} />
            </div>
            <h4>Issue Claiming & Contributor History</h4>
            <p>
              Claim issues across repositories, generate git-safe branch names, track your active contributions in your account dashboard, and save your repository history.
            </p>
          </div>
        </div>
      </div>

      {/* How to Use Step-by-Step */}
      <div className="intro-steps-section">
        <h2 className="intro-section-title">
          <BookOpen size={16} />
          <span>How to Use GSoC Buddy (3 Steps)</span>
        </h2>

        <div className="intro-steps-row">
          <div className="intro-step-card">
            <div className="step-num-badge">1</div>
            <h4>Ingest a Codebase</h4>
            <p>
              Enter any public GitHub repository URL in the <strong>Load</strong> tab on the left, or browse the <strong>GSoC Orgs</strong> directory and click <em>Ingest Org Repo</em>.
            </p>
          </div>

          <div className="intro-step-card">
            <div className="step-num-badge">2</div>
            <h4>Triage Mapped Issues</h4>
            <p>
              View the open issues scored by First-PR confidence. Click any issue to view its targeted files, code context, and architectural blast radius right here in the main workspace.
            </p>
          </div>

          <div className="intro-step-card">
            <div className="step-num-badge">3</div>
            <h4>Analyze Architecture & Claim</h4>
            <p>
              Switch between the <strong>Issue Details</strong>, <strong>Repo Overview</strong>, and <strong>2D Architecture Graph</strong> at any time. When ready, click <em>Claim Issue</em> to start contributing!
            </p>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}

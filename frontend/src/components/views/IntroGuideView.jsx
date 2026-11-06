import { useState } from "react";
import {
  Building2,
  ArrowRight,
  TrendingUp,
  Layers,
  CheckCircle2,
  FolderGit2,
  Sparkles,
  Compass,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";
import mascotLogo from "../../assets/logo.png";

const GSOC_YEARLY = [
  { year: "2016", orgs: 178, projects: 1032 },
  { year: "2017", orgs: 201, projects: 1127 },
  { year: "2018", orgs: 212, projects: 1071 },
  { year: "2019", orgs: 206, projects: 1134 },
  { year: "2020", orgs: 199, projects: 1107 },
  { year: "2021", orgs: 202, projects: 1204 },
  { year: "2022", orgs: 202, projects: 1054 },
  { year: "2023", orgs: 168, projects: 908 },
  { year: "2024", orgs: 195, projects: 1127 },
  { year: "2025", orgs: 185, projects: 1191 },
  { year: "2026", orgs: 183, projects: 1140 },
];

// Step-by-step workflow guide explaining how to use the site in short
const HOW_TO_STEPS = [
  {
    step: "1",
    title: "Explore Mentoring Orgs",
    desc: "Browse 519 organizations across 11 editions (2016–2026). Filter by tech stacks, categories, and past student deliverables.",
  },
  {
    step: "2",
    title: "Load Any Repository",
    desc: "Paste any GitHub repo link or pick a quick-load repo to parse syntax trees and build 2D/3D AST dependency maps.",
  },
  {
    step: "3",
    title: "Triage Beginner Issues",
    desc: "Filter live open issues by beginner suitability, claim status, triage confidence, and maintainer merge signals.",
  },
  {
    step: "4",
    title: "Locate Exact Source Files",
    desc: "BM25 AST ranking pinpoints the exact 3–5 source files and functions needed to resolve each issue with blast-radius context.",
  },
];

const SAMPLE_REPOS = [
  "pallets/flask",
  "fastapi/fastapi",
  "expressjs/express",
];

// Helper to construct a smooth cubic Bezier path from a list of {x, y} points
function buildSmoothPath(points) {
  if (!points || points.length === 0) return "";
  let d = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX},${p0.y.toFixed(1)} ${midX},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}

// Helper to construct a closed area path for gradient fills
function buildAreaPath(points, bottomY) {
  if (!points || points.length === 0) return "";
  const curve = buildSmoothPath(points);
  const firstX = points[0].x.toFixed(1);
  const lastX = points[points.length - 1].x.toFixed(1);
  return `${curve} L ${lastX},${bottomY.toFixed(1)} L ${firstX},${bottomY.toFixed(1)} Z`;
}

export default function IntroGuideView({ onBrowseOrgs, onLoadSample }) {
  const [chartMode, setChartMode] = useState("both"); // "both" | "projects" | "orgs"
  const [hoveredIndex, setHoveredIndex] = useState(null); // Initially nothing is selected

  // Chart dimensions calibrated for clarity
  const svgWidth = 940;
  const svgHeight = 290;
  const chartLeft = 65;
  const chartRight = 905;
  const chartBottom = 230;
  const chartTop = 40;
  const chartHeight = chartBottom - chartTop;
  const maxOrgs = 240;
  const maxProjects = 1350;

  const availableWidth = chartRight - chartLeft;

  // Calculate coordinates for all 11 years
  const projectPoints = GSOC_YEARLY.map((d, i) => {
    const x = chartLeft + (i / (GSOC_YEARLY.length - 1)) * availableWidth;
    const y = chartBottom - (d.projects / maxProjects) * chartHeight;
    return { x, y, data: d, index: i };
  });

  const orgPoints = GSOC_YEARLY.map((d, i) => {
    const x = chartLeft + (i / (GSOC_YEARLY.length - 1)) * availableWidth;
    const y = chartBottom - (d.orgs / maxOrgs) * chartHeight;
    return { x, y, data: d, index: i };
  });

  const projAreaPath = buildAreaPath(projectPoints, chartBottom);
  const projLinePath = buildSmoothPath(projectPoints);

  const orgAreaPath = buildAreaPath(orgPoints, chartBottom);
  const orgLinePath = buildSmoothPath(orgPoints);

  const activeData = hoveredIndex !== null ? GSOC_YEARLY[hoveredIndex] : null;
  const activeProjPoint = hoveredIndex !== null ? projectPoints[hoveredIndex] : null;
  const activeOrgPoint = hoveredIndex !== null ? orgPoints[hoveredIndex] : null;

  return (
    <div className="intro-guide-wrapper">
      {/* Translucent mascot image in background using logo.png */}
      <div className="intro-mascot-bg-wrap" aria-hidden="true">
        <img src={mascotLogo} alt="" className="intro-mascot-bg" />
      </div>

      <div className="intro-guide-container">
        {/* Top Header Bar with Proper Small Description of the App */}
        <header className="intro-top-banner">
          <div className="intro-top-info">
            <div className="intro-brand-row">
              <h1 className="intro-top-title">GSoC Buddy</h1>
              <span className="intro-brand-badge">Google Summer of Code</span>
            </div>
            <p className="intro-top-subtitle">
              An intelligent open-source contributor copilot for Google Summer of Code. Discover beginner-friendly issues,
              localize exact source files with BM25 AST ranking, and explore 11 years of mentoring organizations and past deliverables.
            </p>
          </div>

          <div className="intro-top-cta">
            <button
              type="button"
              className="btn-intro-primary"
              onClick={onBrowseOrgs}
            >
              <Building2 size={18} />
              <span>Explore 519 Organizations</span>
              <ArrowRight size={15} />
            </button>

            {/* Original Black and White GitHub Icon Button */}
            <a
              href="https://github.com/ShrijalDubey/Atlo"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-prominent-github"
              title="View GSoC Buddy on GitHub"
              aria-label="View GSoC Buddy on GitHub"
            >
              <GithubIcon size={20} />
            </a>
          </div>
        </header>

        {/* Quick Demo Repos Bar */}
        <div className="intro-quick-bar">
          <span className="intro-quick-label">
            <FolderGit2 size={16} /> Quick Load Repo:
          </span>
          <div className="intro-quick-chips">
            {SAMPLE_REPOS.map((repo) => (
              <button
                key={repo}
                type="button"
                className="intro-quick-chip"
                onClick={() => onLoadSample && onLoadSample(`https://github.com/${repo}`)}
                title={`Load https://github.com/${repo}`}
              >
                <span>{repo}</span>
                <ArrowRight size={13} />
              </button>
            ))}
          </div>
        </div>

        {/* How to Use GSoC Buddy in Short (Replacing Features Numbers Box) */}
        <section className="intro-how-card">
          <div className="intro-how-header">
            <div className="intro-how-icon-box">
              <Compass size={22} />
            </div>
            <div className="intro-how-title-wrap">
              <h2 className="intro-how-title">How to Use GSoC Buddy</h2>
              <p className="intro-how-subtitle">Your step-by-step copilot from organization exploration to opening your first pull request</p>
            </div>
          </div>

          <div className="intro-how-grid">
            {HOW_TO_STEPS.map((s) => (
              <div className="intro-how-step" key={s.step}>
                <div className="how-step-num-badge">{s.step}</div>
                <h3 className="how-step-title">{s.title}</h3>
                <p className="how-step-desc">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Smooth Area Chart (Light Yellow Area Fill) */}
        <section className="intro-chart-card">
          <div className="intro-chart-header">
            <div className="intro-chart-heading-group">
              <div className="intro-chart-title-wrap">
                <Sparkles size={19} className="intro-chart-icon" />
                <h3>GSoC Annual Distribution & Trends (2016–2026 Area Chart)</h3>
              </div>
              <div className="intro-chart-active-tag">
                {activeData ? (
                  <>
                    <span className="active-tag-year">{activeData.year}</span>
                    <span className="active-tag-divider">·</span>
                    {(chartMode === "both" || chartMode === "projects") && (
                      <span className="active-tag-projects">
                        <Layers size={14} style={{ display: "inline", verticalAlign: "middle", marginRight: "3px" }} />
                        {activeData.projects.toLocaleString()} Projects
                      </span>
                    )}
                    {chartMode === "both" && <span className="active-tag-divider">·</span>}
                    {(chartMode === "both" || chartMode === "orgs") && (
                      <span className="active-tag-orgs">
                        <Building2 size={14} style={{ display: "inline", verticalAlign: "middle", marginRight: "3px" }} />
                        {activeData.orgs} Orgs
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: "var(--text-muted)" }}>Hover any year to view stats</span>
                )}
              </div>
            </div>

            <div className="intro-chart-controls">
              <button
                type="button"
                className={`chart-mode-pill ${chartMode === "both" ? "active" : ""}`}
                onClick={() => setChartMode("both")}
              >
                Both Area Fills
              </button>
              <button
                type="button"
                className={`chart-mode-pill ${chartMode === "projects" ? "active" : ""}`}
                onClick={() => setChartMode("projects")}
              >
                Projects ({GSOC_YEARLY.reduce((a, b) => a + b.projects, 0).toLocaleString()})
              </button>
              <button
                type="button"
                className={`chart-mode-pill ${chartMode === "orgs" ? "active" : ""}`}
                onClick={() => setChartMode("orgs")}
              >
                Organizations (519 Total)
              </button>
            </div>
          </div>

          {/* SVG Area Chart Viewport */}
          <div className="intro-chart-viewport" onMouseLeave={() => setHoveredIndex(null)}>
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="intro-chart-svg"
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                {/* Light Yellow Area Gradient for Projects */}
                <linearGradient id="areaGradYellow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.85" />
                  <stop offset="50%" stopColor="#FEF9C3" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.05" />
                </linearGradient>

                {/* Soft Light Yellow Gradient for Organizations */}
                <linearGradient id="areaGradAmber" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.75" />
                  <stop offset="50%" stopColor="#FEF3C7" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.05" />
                </linearGradient>

                {/* Subtle Glow Filter for Curve Lines */}
                <filter id="areaGlow" x="-10%" y="-10%" width="120%" height="120%">
                  <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#FACC15" floodOpacity="0.35" />
                </filter>
              </defs>

              {/* Y-Axis Horizontal Gridlines & Tick Labels */}
              {[
                { valP: "1,200", valO: "210", pct: 1.0 },
                { valP: "900", valO: "160", pct: 0.75 },
                { valP: "600", valO: "110", pct: 0.5 },
                { valP: "300", valO: "55", pct: 0.25 },
                { valP: "0", valO: "0", pct: 0.0 },
              ].map((tick) => {
                const y = chartBottom - tick.pct * chartHeight;
                return (
                  <g key={tick.valP} opacity="0.85">
                    <line
                      x1={chartLeft}
                      y1={y}
                      x2={chartRight}
                      y2={y}
                      stroke="var(--border)"
                      strokeWidth={tick.pct === 0 ? "1.5" : "1"}
                      strokeDasharray={tick.pct === 0 ? "none" : "4 4"}
                    />
                    <text
                      x={chartLeft - 10}
                      y={y + 4}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="11.5"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {chartMode === "orgs" ? tick.valO : tick.valP}
                    </text>
                  </g>
                );
              })}

              {/* Interactive Vertical Cursor Line for Hovered Year */}
              {activeProjPoint && (
                <line
                  x1={activeProjPoint.x}
                  y1={chartTop - 10}
                  x2={activeProjPoint.x}
                  y2={chartBottom}
                  stroke="#EAB308"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  opacity="0.8"
                />
              )}

              {/* Projects Area & Line */}
              {(chartMode === "both" || chartMode === "projects") && (
                <g className="chart-projects-area-layer">
                  {/* Closed Gradient Area Fill */}
                  <path
                    d={projAreaPath}
                    fill="url(#areaGradYellow)"
                  />
                  {/* Smooth Bezier Curve Stroke */}
                  <path
                    d={projLinePath}
                    fill="none"
                    stroke="#EAB308"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#areaGlow)"
                  />
                </g>
              )}

              {/* Organizations Area & Line */}
              {(chartMode === "both" || chartMode === "orgs") && (
                <g className="chart-orgs-area-layer">
                  {/* Closed Gradient Area Fill */}
                  <path
                    d={orgAreaPath}
                    fill="url(#areaGradAmber)"
                  />
                  {/* Smooth Bezier Curve Stroke */}
                  <path
                    d={orgLinePath}
                    fill="none"
                    stroke="#D97706"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              )}

              {/* Circular Data Markers & Invisible Hover Hit Targets for Each Year */}
              {GSOC_YEARLY.map((d, i) => {
                const ptP = projectPoints[i];
                const ptO = orgPoints[i];
                const isHovered = hoveredIndex === i;
                const slotWidth = availableWidth / GSOC_YEARLY.length;

                return (
                  <g
                    key={d.year}
                    className="chart-point-group"
                    onMouseEnter={() => setHoveredIndex(i)}
                    style={{ cursor: "pointer" }}
                  >
                    {/* Invisible full-height hit area for comfortable hover interaction */}
                    <rect
                      x={ptP.x - slotWidth / 2}
                      y={chartTop - 20}
                      width={slotWidth}
                      height={chartBottom - chartTop + 55}
                      fill="transparent"
                    />

                    {/* Project Marker Dot */}
                    {(chartMode === "both" || chartMode === "projects") && (
                      <circle
                        cx={ptP.x}
                        cy={ptP.y}
                        r={isHovered ? 6.5 : 4}
                        fill={isHovered ? "#FACC15" : "#FFFFFF"}
                        stroke="#CA8A04"
                        strokeWidth={isHovered ? 2.5 : 2}
                        filter={isHovered ? "url(#areaGlow)" : "none"}
                        style={{ transition: "r 0.15s ease" }}
                      />
                    )}

                    {/* Org Marker Dot */}
                    {(chartMode === "both" || chartMode === "orgs") && (
                      <circle
                        cx={ptO.x}
                        cy={ptO.y}
                        r={isHovered ? 5.5 : 3.5}
                        fill={isHovered ? "#D97706" : "#FFFFFF"}
                        stroke="#B45309"
                        strokeWidth={isHovered ? 2.5 : 1.8}
                        style={{ transition: "r 0.15s ease" }}
                      />
                    )}

                    {/* Year Label Below Baseline */}
                    {isHovered ? (
                      <g>
                        <rect
                          x={ptP.x - 24}
                          y={chartBottom + 7}
                          width="48"
                          height="23"
                          rx="6"
                          fill="#1E293B"
                        />
                        <text
                          x={ptP.x}
                          y={chartBottom + 23}
                          textAnchor="middle"
                          fill="#FACC15"
                          fontSize="13"
                          fontWeight="800"
                        >
                          {d.year}
                        </text>
                      </g>
                    ) : (
                      <text
                        x={ptP.x}
                        y={chartBottom + 22}
                        textAnchor="middle"
                        fill="var(--text-secondary)"
                        fontSize="12.5"
                        fontWeight="700"
                      >
                        {d.year}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Hover Floating Tooltip on the Active Year */}
              {activeProjPoint && activeData && (
                <g>
                  {chartMode === "both" && (
                    <g>
                      <rect
                        x={activeProjPoint.x - 52}
                        y={Math.min(activeProjPoint.y, activeOrgPoint.y) - 30}
                        width="104"
                        height="24"
                        rx="6"
                        fill="#1E293B"
                        stroke="#FACC15"
                        strokeWidth="1.2"
                      />
                      <text
                        x={activeProjPoint.x}
                        y={Math.min(activeProjPoint.y, activeOrgPoint.y) - 14}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="11.5"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="700"
                      >
                        <tspan fill="#FACC15">{activeData.projects}p</tspan>
                        <tspan fill="#CBD5E1"> · </tspan>
                        <tspan fill="#FDE047">{activeData.orgs}o</tspan>
                      </text>
                    </g>
                  )}

                  {chartMode === "projects" && (
                    <g>
                      <rect
                        x={activeProjPoint.x - 42}
                        y={activeProjPoint.y - 28}
                        width="84"
                        height="22"
                        rx="6"
                        fill="#1E293B"
                        stroke="#FACC15"
                        strokeWidth="1.2"
                      />
                      <text
                        x={activeProjPoint.x}
                        y={activeProjPoint.y - 13}
                        textAnchor="middle"
                        fill="#FACC15"
                        fontSize="12"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="800"
                      >
                        {activeData.projects} Projects
                      </text>
                    </g>
                  )}

                  {chartMode === "orgs" && (
                    <g>
                      <rect
                        x={activeOrgPoint.x - 36}
                        y={activeOrgPoint.y - 28}
                        width="72"
                        height="22"
                        rx="6"
                        fill="#1E293B"
                        stroke="#F59E0B"
                        strokeWidth="1.2"
                      />
                      <text
                        x={activeOrgPoint.x}
                        y={activeOrgPoint.y - 13}
                        textAnchor="middle"
                        fill="#FDE047"
                        fontSize="12"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="800"
                      >
                        {activeData.orgs} Orgs
                      </text>
                    </g>
                  )}
                </g>
              )}
            </svg>
          </div>

          {/* Chart Legend & Aggregates Strip */}
          <div className="intro-chart-footer">
            <div className="intro-chart-legend">
              {(chartMode === "both" || chartMode === "projects") && (
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#FACC15", boxShadow: "0 0 6px #FACC15" }} />
                  <span>Projects Curve & Light Yellow Fill (12,095 Total)</span>
                </span>
              )}
              {(chartMode === "both" || chartMode === "orgs") && (
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#D97706" }} />
                  <span>Organizations Curve & Fill (519 Total)</span>
                </span>
              )}
            </div>

            <div className="intro-chart-stat-strip">
              <div className="chart-stat-item">
                <TrendingUp size={15} style={{ color: "var(--accent-darker)" }} />
                <span>11 Consecutive Editions (2016–2026)</span>
              </div>
              <div className="chart-stat-item">
                <CheckCircle2 size={15} style={{ color: "#CA8A04" }} />
                <span>Annual Average: ~1,100 Projects</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

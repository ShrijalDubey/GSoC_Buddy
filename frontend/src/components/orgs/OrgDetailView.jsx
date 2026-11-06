import { useState, useEffect, useMemo } from "react";
import {
  Building2,
  ExternalLink,
  Sparkles,
  Compass,
  FileCode,
  Tag,
  MessageSquare,
  Globe,
  Calendar,
  FolderGit2,
  Award,
  Layers,
  CheckCircle2,
  Search,
  ChevronDown,
  ChevronUp,
  User,
  X,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";
import SkeletonLoader from "../ui/SkeletonLoader";
import mascotLogo from "../../assets/logo.png";

// Helper to construct a smooth cubic Bezier path for points
function buildSmoothPath(points) {
  if (!points || points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x},${points[0].y}`;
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
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x - 20},${p.y} L ${p.x + 20},${p.y} L ${p.x + 20},${bottomY} L ${p.x - 20},${bottomY} Z`;
  }
  const curve = buildSmoothPath(points);
  const firstX = points[0].x.toFixed(1);
  const lastX = points[points.length - 1].x.toFixed(1);
  return `${curve} L ${lastX},${bottomY.toFixed(1)} L ${firstX},${bottomY.toFixed(1)} Z`;
}

export default function OrgDetailView({ org, onInspectRepo, busy }) {
  const [imgError, setImgError] = useState(false);
  const [fullOrgData, setFullOrgData] = useState(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectYearFilter, setProjectYearFilter] = useState("all");
  const [projectSearch, setProjectSearch] = useState("");
  const [expandedProjects, setExpandedProjects] = useState({});
  const [visibleProjectCount, setVisibleProjectCount] = useState(25);
  const [hoveredChartYear, setHoveredChartYear] = useState(null);

  // Reset pagination when year or search filter changes
  useEffect(() => {
    setVisibleProjectCount(25);
  }, [projectYearFilter, projectSearch]);

  // Reset states when selected org changes
  useEffect(() => {
    setImgError(false);
    setProjectYearFilter("all");
    setProjectSearch("");
    setExpandedProjects({});
    setVisibleProjectCount(25);
    setHoveredChartYear(null);

    if (!org) {
      setFullOrgData(null);
      return;
    }

    // Check if org already has projects loaded
    const hasProjects =
      org.years &&
      Object.values(org.years).some((y) => y.projects && y.projects.length > 0);

    if (hasProjects) {
      setFullOrgData(org);
      return;
    }

    // If org has 0 total projects recorded, no need to fetch
    if (org.total_projects === 0) {
      setFullOrgData(org);
      return;
    }

    // Otherwise fetch full details including past projects
    setLoadingProjects(true);
    fetch(`/api/gsoc/organizations/${encodeURIComponent(org.slug || org.name)}`)
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error("Failed to load details");
      })
      .then((data) => {
        if (data) setFullOrgData(data);
        else setFullOrgData(org);
      })
      .catch((e) => {
        console.warn("Falling back to org data:", e);
        setFullOrgData(org);
      })
      .finally(() => setLoadingProjects(false));
  }, [org?.slug, org?.name]);

  const activeOrg = fullOrgData || org;

  const toggleProjectExpand = (idx) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  };

  // Compile all past projects
  const allProjects = useMemo(() => {
    if (!activeOrg?.years) return [];
    const list = [];
    const sortedYears = Object.keys(activeOrg.years).sort((a, b) => Number(b) - Number(a));
    for (const yr of sortedYears) {
      const yrData = activeOrg.years[yr];
      for (const p of yrData.projects || []) {
        list.push({
          ...p,
          year: yr,
          projects_url: yrData.projects_url,
        });
      }
    }
    return list;
  }, [activeOrg]);

  // Compute yearly project statistics for the interactive area chart
  const orgYearStats = useMemo(() => {
    if (!activeOrg) return [];
    const years = (
      activeOrg.years_participated ||
      Object.keys(activeOrg.years || activeOrg.years_data || {})
    )
      .slice()
      .sort((a, b) => Number(a) - Number(b));

    return years.map((yr) => {
      let pCount = 0;
      if (activeOrg.years?.[yr]?.projects) {
        pCount = activeOrg.years[yr].projects.length;
      } else if (activeOrg.years?.[yr]?.num_projects) {
        pCount = activeOrg.years[yr].num_projects;
      } else if (activeOrg.years_data?.[yr]?.num_projects) {
        pCount = activeOrg.years_data[yr].num_projects;
      } else if (Array.isArray(activeOrg.years_data?.[yr])) {
        pCount = activeOrg.years_data[yr].length;
      }
      return { year: yr, count: pCount };
    });
  }, [activeOrg]);

  const maxOrgProjects = useMemo(() => {
    if (!orgYearStats.length) return 10;
    const maxVal = Math.max(...orgYearStats.map((s) => s.count), 1);
    return Math.max(maxVal + 2, 6);
  }, [orgYearStats]);

  // Filtered projects by selected year and search query
  const filteredProjects = useMemo(() => {
    return allProjects.filter((p) => {
      if (projectYearFilter !== "all" && p.year !== projectYearFilter) {
        return false;
      }
      if (projectSearch.trim()) {
        const q = projectSearch.trim().toLowerCase();
        const inTitle = (p.title || "").toLowerCase().includes(q);
        const inStudent = (p.student_name || "").toLowerCase().includes(q);
        const inDesc = (p.short_description || p.description || "").toLowerCase().includes(q);
        return inTitle || inStudent || inDesc;
      }
      return true;
    });
  }, [allProjects, projectYearFilter, projectSearch]);

  if (!org) {
    return (
      <div className="org-detail-empty">
        {/* Translucent mascot in background */}
        <div className="org-mascot-bg-wrap" aria-hidden="true">
          <img src={mascotLogo} alt="" className="org-mascot-bg" />
        </div>
        <div className="org-empty-card">
          <Building2 size={54} className="org-empty-icon" />
          <h2>Select a GSoC Organization</h2>
          <div className="org-empty-numbers">
            <span className="org-empty-num-badge"><strong>519</strong> Organizations</span>
            <span className="org-empty-num-badge"><strong>12,095</strong> Projects</span>
            <span className="org-empty-num-badge"><strong>2016–2026</strong></span>
          </div>
          <p>
            Choose any mentoring organization on the left to explore project ideas, past code deliverables, and ingest repositories.
          </p>
        </div>
      </div>
    );
  }

  const initials = (activeOrg.name || "Org")
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const isGithubSource = activeOrg.source_code && activeOrg.source_code.includes("github.com");
  const yearsParticipated =
    activeOrg.years_participated ||
    Object.keys(activeOrg.years || {}).sort((a, b) => Number(b) - Number(a));
  const has2026 = yearsParticipated.includes("2026");
  const techList = activeOrg.tech_tags || activeOrg.technologies || [];
  const catList = (activeOrg.categories || [activeOrg.category]).filter(Boolean);

  // All communication and contact channels
  const allContacts = [];
  const seenValues = new Set();
  const rawContacts = [
    ...(activeOrg.contact_links || []),
    ...(activeOrg.direct_comm_methods || []),
    ...(activeOrg.social_comm_methods || []),
  ];

  if (activeOrg.contact_email) {
    const em = activeOrg.contact_email.replace("mailto:", "").trim();
    rawContacts.unshift({ name: "Email", value: em });
  }
  if (activeOrg.mailing_list) {
    rawContacts.unshift({ name: "Mailing List", value: activeOrg.mailing_list });
  }
  if (activeOrg.irc_channel) {
    rawContacts.unshift({ name: "IRC / Chat", value: activeOrg.irc_channel });
  }

  for (const c of rawContacts) {
    if (c?.value && !seenValues.has(c.value.toLowerCase())) {
      seenValues.add(c.value.toLowerCase());
      allContacts.push(c);
    }
  }

  // Calculate coordinates for organization Area Chart
  const chartSvgWidth = 880;
  const chartSvgHeight = 165;
  const chartLeft = 55;
  const chartRight = 835;
  const chartBottom = 130;
  const chartTop = 22;
  const chartHeight = chartBottom - chartTop;
  const availableChartW = chartRight - chartLeft;

  const chartPoints = orgYearStats.map((stat, i) => {
    const x = orgYearStats.length === 1
      ? (chartLeft + chartRight) / 2
      : chartLeft + (i / (orgYearStats.length - 1)) * availableChartW;
    const y = chartBottom - (stat.count / maxOrgProjects) * chartHeight;
    return { x, y, stat, index: i };
  });

  const orgAreaPath = buildAreaPath(chartPoints, chartBottom);
  const orgLinePath = buildSmoothPath(chartPoints);

  return (
    <div className="org-detail-container">
      {/* Translucent mascot image in background using logo.png */}
      <div className="org-mascot-bg-wrap" aria-hidden="true">
        <img src={mascotLogo} alt="" className="org-mascot-bg" />
      </div>

      {/* Hero Header */}
      <div className="org-detail-hero">
        <div className="org-hero-main">
          <div className="org-hero-avatar-wrap">
            {activeOrg.logo_url && !imgError ? (
              <img
                src={activeOrg.logo_url}
                alt={activeOrg.name}
                className="org-hero-logo"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="org-hero-fallback-avatar">{initials}</div>
            )}
          </div>

          <div className="org-hero-meta">
            <div className="org-hero-badges">
              {has2026 ? (
                <span className="org-badge-year active-year">GSoC 2026</span>
              ) : (
                <span className="org-badge-year past-year">
                  GSoC {yearsParticipated[0]}
                </span>
              )}

              {activeOrg.total_projects > 0 && (
                <span className="org-badge-projects">
                  <Award size={14} />
                  {activeOrg.total_projects} projects completed
                </span>
              )}

              {activeOrg.license && (
                <span className="org-badge-license">
                  <FileCode size={13} />
                  {activeOrg.license}
                </span>
              )}

              {catList.map((cat, i) => (
                <span key={i} className="org-badge-category">
                  {cat}
                </span>
              ))}
            </div>

            <h1 className="org-hero-title">{activeOrg.name}</h1>

            {activeOrg.tagline && <p className="org-hero-tagline">{activeOrg.tagline}</p>}
          </div>
        </div>

        {/* Primary CTA & Quick Links with Prominent GitHub Link */}
        <div className="org-hero-cta-bar">
          <div className="org-cta-primary-group">
            {activeOrg.ideas_link && (
              <a
                href={activeOrg.ideas_link}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-hero-ideas"
                title="View GSoC Project Ideas List"
              >
                <Sparkles size={16} />
                <span>Project Ideas</span>
                <ExternalLink size={14} />
              </a>
            )}

            {/* Prominent GitHub Button in Hero */}
            {activeOrg.source_code && (
              <a
                href={activeOrg.source_code}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-prominent-github hero-github-btn"
                title="Open Source Code Repository on GitHub"
              >
                <GithubIcon size={16} />
                <span>GitHub Repository</span>
                <ExternalLink size={13} />
              </a>
            )}
          </div>

          <div className="org-hero-links">
            {activeOrg.contributor_guidance_url && (
              <a
                href={activeOrg.contributor_guidance_url}
                target="_blank"
                rel="noopener noreferrer"
                className="org-quick-link"
                title="Contributor Guidance / Guidelines"
              >
                <Compass size={15} />
                <span>Contributor Guide</span>
              </a>
            )}
            {activeOrg.website_url && (
              <a
                href={activeOrg.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="org-quick-link"
                title="Official Website"
              >
                <Globe size={15} />
                <span>Website</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Executive Number-First Metrics Dashboard */}
      <div className="org-num-stats-strip">
        <div className="org-num-stat-card">
          <div className="org-num-stat-val">
            {activeOrg.total_projects || allProjects.length || 0}
          </div>
          <div className="org-num-stat-label">Past Projects</div>
          <div className="org-num-stat-sub">Completed Deliverables</div>
        </div>

        <div className="org-num-stat-card">
          <div className="org-num-stat-val">{yearsParticipated.length}</div>
          <div className="org-num-stat-label">GSoC Editions</div>
          <div className="org-num-stat-sub">
            {yearsParticipated[yearsParticipated.length - 1]}–{yearsParticipated[0]}
          </div>
        </div>

        <div className="org-num-stat-card">
          <div className="org-num-stat-val">{techList.length}</div>
          <div className="org-num-stat-label">Technologies</div>
          <div className="org-num-stat-sub">Languages & Stacks</div>
        </div>

        <div className="org-num-stat-card">
          <div className="org-num-stat-val">{catList.length || 1}</div>
          <div className="org-num-stat-label">Categories</div>
          <div className="org-num-stat-sub">Domains & Topics</div>
        </div>
      </div>

      {/* Interactive Annual Projects Area Chart (Replacing Bar Graph) */}
      {orgYearStats.length > 0 && (
        <section className="org-chart-card">
          <div className="org-chart-header">
            <div className="org-chart-heading">
              <Sparkles size={18} style={{ color: "var(--accent-darker)" }} />
              <h3>Projects Completed by Year ({yearsParticipated.length} Editions Area Chart)</h3>
            </div>
            <div className="org-chart-active-tag">
              {hoveredChartYear ? (
                <>
                  <span className="active-tag-year">{hoveredChartYear.year}</span>
                  <span className="active-tag-divider">·</span>
                  <span className="active-tag-projects">
                    {hoveredChartYear.count} {hoveredChartYear.count === 1 ? "Project" : "Projects"}
                  </span>
                </>
              ) : projectYearFilter !== "all" ? (
                <>
                  <span className="active-tag-year">{projectYearFilter}</span>
                  <span className="active-tag-divider">·</span>
                  <span className="active-tag-projects">Year Filter Active</span>
                </>
              ) : (
                <span style={{ color: "var(--text-muted)" }}>Hover or click any point to filter projects</span>
              )}
            </div>
          </div>

          <div className="org-chart-svg-wrap">
            <svg
              viewBox={`0 0 ${chartSvgWidth} ${chartSvgHeight}`}
              className="org-chart-svg"
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                {/* Light Yellow Area Gradient Fill */}
                <linearGradient id="orgAreaGradYellow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FACC15" stopOpacity="0.55" />
                  <stop offset="65%" stopColor="#FEF08A" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#FEFCE8" stopOpacity="0.01" />
                </linearGradient>

                {/* Glow Filter */}
                <filter id="orgAreaGlow" x="-10%" y="-10%" width="120%" height="120%">
                  <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#FACC15" floodOpacity="0.4" />
                </filter>
              </defs>

              {/* Baseline */}
              <line x1={chartLeft} y1={chartBottom} x2={chartRight} y2={chartBottom} stroke="var(--border)" strokeWidth="1.5" />

              {/* Gridlines */}
              {[0.25, 0.5, 0.75, 1.0].map((pct) => {
                const y = chartBottom - pct * chartHeight;
                return (
                  <line
                    key={pct}
                    x1={chartLeft}
                    y1={y}
                    x2={chartRight}
                    y2={y}
                    stroke="var(--border)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                    opacity="0.6"
                  />
                );
              })}

              {/* Smooth Area Path */}
              {chartPoints.length > 0 && (
                <path
                  d={orgAreaPath}
                  fill="url(#orgAreaGradYellow)"
                />
              )}

              {/* Smooth Bezier Line Path */}
              {chartPoints.length > 0 && (
                <path
                  d={orgLinePath}
                  fill="none"
                  stroke="#EAB308"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#orgAreaGlow)"
                />
              )}

              {/* Interactive Data Points and Year Labels */}
              {chartPoints.map((pt) => {
                const isSelected = projectYearFilter === pt.stat.year;
                const isHovered = hoveredChartYear?.year === pt.stat.year;

                return (
                  <g
                    key={pt.stat.year}
                    onMouseEnter={() => setHoveredChartYear(pt.stat)}
                    onMouseLeave={() => setHoveredChartYear(null)}
                    onClick={() => {
                      setProjectYearFilter((prev) => (prev === pt.stat.year ? "all" : pt.stat.year));
                      const el = document.getElementById("past-projects-section");
                      if (el) el.scrollIntoView({ behavior: "smooth" });
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    {/* Hover Hit Target */}
                    <rect
                      x={pt.x - 22}
                      y={chartTop}
                      width={44}
                      height={chartBottom - chartTop + 30}
                      fill="transparent"
                    />

                    {/* Interactive Marker Circle */}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected || isHovered ? 6.5 : 4}
                      fill={isSelected || isHovered ? "#FACC15" : "#FFFFFF"}
                      stroke={isSelected || isHovered ? "#B45309" : "#EAB308"}
                      strokeWidth={isSelected || isHovered ? 2.5 : 2}
                      filter={isSelected || isHovered ? "url(#orgAreaGlow)" : "none"}
                    />

                    {/* Count label above point */}
                    {pt.stat.count > 0 && (
                      <text
                        x={pt.x}
                        y={pt.y - 8}
                        textAnchor="middle"
                        fill={isSelected || isHovered ? "var(--text-primary)" : "var(--text-muted)"}
                        fontSize={isSelected || isHovered ? "12" : "10.5"}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={isSelected || isHovered ? "800" : "600"}
                      >
                        {pt.stat.count}
                      </text>
                    )}

                    {/* Year Label */}
                    <text
                      x={pt.x}
                      y={chartBottom + 19}
                      textAnchor="middle"
                      fill={isSelected || isHovered ? "#B45309" : "var(--text-secondary)"}
                      fontSize="12"
                      fontWeight={isSelected || isHovered ? "800" : "600"}
                    >
                      {pt.stat.year}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>
      )}

      {/* Participation Years Banner */}
      <div className="org-years-strip">
        <span className="org-years-label">
          <Calendar size={15} />
          <span>Filter by Year ({yearsParticipated.length}):</span>
        </span>
        <div className="org-years-pills">
          <button
            type="button"
            className={`org-year-pill ${projectYearFilter === "all" ? "active" : ""}`}
            onClick={() => setProjectYearFilter("all")}
          >
            All Years
          </button>
          {yearsParticipated.map((yr) => (
            <button
              key={yr}
              type="button"
              className={`org-year-pill ${projectYearFilter === yr ? "active" : ""}`}
              onClick={() => {
                setProjectYearFilter((prev) => (prev === yr ? "all" : yr));
                const el = document.getElementById("past-projects-section");
                if (el) el.scrollIntoView({ behavior: "smooth" });
              }}
              title={`View ${yr} projects`}
            >
              {yr}
              {activeOrg.years?.[yr]?.num_projects ? ` (${activeOrg.years[yr].num_projects})` : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Technologies & Tech Stack */}
      {techList.length > 0 && (
        <div className="org-detail-section">
          <h2 className="org-section-title">
            <FileCode size={18} />
            <span>Technologies & Languages ({techList.length})</span>
          </h2>
          <div className="org-tech-grid">
            {techList.map((tag, idx) => (
              <span key={idx} className="org-tech-chip">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Topics & Domains */}
      {((activeOrg.topic_tags || activeOrg.topics) || []).length > 0 && (
        <div className="org-detail-section">
          <h2 className="org-section-title">
            <Tag size={18} />
            <span>Topics & Domains</span>
          </h2>
          <div className="org-topic-grid">
            {(activeOrg.topic_tags || activeOrg.topics).map((topic, idx) => (
              <span key={idx} className="org-topic-chip">
                #{topic}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Communication & Contact Channels */}
      {allContacts.length > 0 && (
        <div className="org-detail-section">
          <h2 className="org-section-title">
            <MessageSquare size={18} />
            <span>Contact & Community Channels</span>
          </h2>
          <div className="org-contact-grid">
            {allContacts.map((contact, idx) => {
              const isUrl =
                contact.value.startsWith("http://") ||
                contact.value.startsWith("https://");
              const isEmail =
                contact.value.includes("@") && !contact.value.includes("/");
              const linkHref = isEmail ? `mailto:${contact.value}` : contact.value;

              return (
                <div key={idx} className="org-contact-card">
                  <div className="org-contact-name">
                    {contact.name || "Contact"}
                  </div>
                  {isUrl || isEmail ? (
                    <a
                      href={linkHref}
                      target={isUrl ? "_blank" : undefined}
                      rel={isUrl ? "noopener noreferrer" : undefined}
                      className="org-contact-val-link"
                    >
                      <span>{contact.value}</span>
                      <ExternalLink size={13} />
                    </a>
                  ) : (
                    <div className="org-contact-val-text">{contact.value}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Past Projects Section: Clearly Separated Cards with Aligned Search & Prominent GitHub Links */}
      <div className="org-detail-section" id="past-projects-section">
        <div className="org-projects-header">
          <div className="org-projects-title-wrap">
            <FolderGit2 size={20} className="org-projects-title-icon" />
            <h2 className="org-section-title-inline">
              Past Projects
              <span className="org-projects-count-badge">
                {filteredProjects.length} of {allProjects.length}
              </span>
            </h2>
          </div>

          {/* Perfectly Aligned Search Bar with Icon and Clear Button */}
          <div className="org-projects-search-bar">
            <Search size={16} className="org-search-icon" />
            <input
              type="text"
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
              placeholder="Search past projects by title, student..."
              className="org-search-input"
            />
            {projectSearch && (
              <button
                type="button"
                className="org-search-clear-btn"
                onClick={() => setProjectSearch("")}
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {loadingProjects ? (
          <div style={{ padding: "14px 0" }}>
            <SkeletonLoader type="issues" />
          </div>
        ) : filteredProjects.length > 0 ? (
          <div className="org-projects-list">
            {filteredProjects.slice(0, visibleProjectCount).map((proj, idx) => {
              const isExpanded = expandedProjects[idx];
              const desc = proj.short_description || proj.description || "";
              const shouldTruncate = desc.length > 220;

              // GitHub link priority: direct code URL -> org GitHub repo
              const ghUrl = proj.code_url || (isGithubSource ? activeOrg.source_code : null);

              return (
                <div key={idx} className="org-project-card">
                  <div className="org-project-card-header">
                    <div className="org-project-headline">
                      <span className="org-project-year-badge">
                        <Calendar size={12} />
                        <span>{proj.year}</span>
                      </span>
                      <h4 className="org-project-title">{proj.title}</h4>
                    </div>

                    {/* Prominent GitHub Button in Card Header */}
                    {ghUrl && (
                      <a
                        href={ghUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-prominent-github"
                        title={proj.code_url ? "View deliverable code on GitHub" : "View organization repository on GitHub"}
                      >
                        <GithubIcon size={15} />
                        <span>{proj.code_url ? "GitHub Code" : "GitHub Repo"}</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {proj.student_name && (
                    <div className="org-project-contributor">
                      <User size={14} />
                      <span>Contributor: <strong>{proj.student_name}</strong></span>
                    </div>
                  )}

                  {desc && (
                    <p className="org-project-desc">
                      {isExpanded || !shouldTruncate
                        ? desc
                        : `${desc.slice(0, 220)}...`}
                    </p>
                  )}

                  <div className="org-project-card-bottom">
                    {shouldTruncate && (
                      <button
                        type="button"
                        className="btn-expand-project"
                        onClick={() => toggleProjectExpand(idx)}
                      >
                        {isExpanded ? (
                          <>Show less <ChevronUp size={13} /></>
                        ) : (
                          <>Read full description <ChevronDown size={13} /></>
                        )}
                      </button>
                    )}

                    {!ghUrl && proj.projects_url && (
                      <a
                        href={proj.projects_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-prominent-github"
                        title="View project details on GSoC archive"
                      >
                        <Globe size={14} />
                        <span>GSoC Archive</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredProjects.length > visibleProjectCount && (
              <button
                type="button"
                className="btn-projects-more"
                onClick={() => setVisibleProjectCount((prev) => prev + 25)}
              >
                Load More Projects (+25 of {filteredProjects.length - visibleProjectCount} remaining)
              </button>
            )}
          </div>
        ) : (
          <div className="empty-state" style={{ padding: "32px 16px", textAlign: "center" }}>
            <FolderGit2 size={36} style={{ color: "var(--text-muted)", margin: "0 auto 10px" }} />
            <h4>No projects found for {projectYearFilter !== "all" ? `year ${projectYearFilter}` : "this organization"}</h4>
            <p>Try clearing your search query or switching the year filter above.</p>
          </div>
        )}
      </div>
    </div>
  );
}

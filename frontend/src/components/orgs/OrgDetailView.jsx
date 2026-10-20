import { useState, useEffect, useMemo } from "react";
import {
  Building2,
  ExternalLink,
  Sparkles,
  Compass,
  FileCode,
  Tag,
  MessageSquare,
  Mail,
  Share2,
  Check,
  Globe,
  Radio,
  Calendar,
  FolderGit2,
  Award,
  User,
  Search,
  ChevronDown,
  ChevronUp,
  Hash,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";
import SkeletonLoader from "../ui/SkeletonLoader";

export default function OrgDetailView({ org, onInspectRepo, busy }) {
  const [imgError, setImgError] = useState(false);
  const [fullOrgData, setFullOrgData] = useState(null);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectYearFilter, setProjectYearFilter] = useState("all");
  const [projectSearch, setProjectSearch] = useState("");
  const [expandedProjects, setExpandedProjects] = useState({});
  const [visibleProjectCount, setVisibleProjectCount] = useState(20);

  // Reset pagination when year or search filter changes
  useEffect(() => {
    setVisibleProjectCount(20);
  }, [projectYearFilter, projectSearch]);

  // Reset states when selected org changes
  useEffect(() => {
    setImgError(false);
    setProjectYearFilter("all");
    setProjectSearch("");
    setExpandedProjects({});
    setVisibleProjectCount(20);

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
    // Sort years descending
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
        <div className="org-empty-card">
          <Building2 size={48} className="org-empty-icon" />
          <h2>Select a GSoC Organization</h2>
          <p>
            Choose any mentoring organization from the left list to explore its project ideas,
            past projects, contributor guidance, tech stack, and directly ingest its repository into GSoC Buddy.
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
  const yearsParticipated = activeOrg.years_participated || Object.keys(activeOrg.years || {}).sort((a, b) => Number(b) - Number(a));
  const has2026 = yearsParticipated.includes("2026");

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

  return (
    <div className="org-detail-container">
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
                  <Award size={11} />
                  {activeOrg.total_projects} projects completed
                </span>
              )}

              {activeOrg.license && (
                <span className="org-badge-license">
                  <FileCode size={11} />
                  {activeOrg.license}
                </span>
              )}

              {(activeOrg.categories || [activeOrg.category]).filter(Boolean).map((cat, i) => (
                <span key={i} className="org-badge-category">
                  {cat}
                </span>
              ))}
            </div>

            <h1 className="org-hero-title">{activeOrg.name}</h1>

            {activeOrg.tagline && <p className="org-hero-tagline">{activeOrg.tagline}</p>}
          </div>
        </div>

        {/* Primary CTA & Quick Links */}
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
                <Sparkles size={14} />
                <span>Project Ideas</span>
                <ExternalLink size={12} />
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
                title="Contributor Guidance / Contributing Guidelines"
              >
                <Compass size={13} />
                <span>Contributor Guide</span>
              </a>
            )}
            {activeOrg.source_code && (
              <a
                href={activeOrg.source_code}
                target="_blank"
                rel="noopener noreferrer"
                className="org-quick-link"
                title="Source Code Repository"
              >
                <GithubIcon size={13} />
                <span>Source Code</span>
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
                <Globe size={13} />
                <span>Website</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Participation Years Banner */}
      <div className="org-years-strip">
        <span className="org-years-label">
          <Calendar size={13} />
          <span>GSoC Participation ({yearsParticipated.length} {yearsParticipated.length === 1 ? "year" : "years"}):</span>
        </span>
        <div className="org-years-pills">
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

      {/* Project Ideas Highlight Banner (if 2026 ideas list is available) */}
      {activeOrg.ideas_link && (
        <div className="org-ideas-callout">
          <div className="org-ideas-callout-icon">
            <Sparkles size={18} />
          </div>
          <div className="org-ideas-callout-content">
            <h3>Google Summer of Code Project Ideas</h3>
            <p>
              Explore project proposals, suggested skill requirements, and designated mentors for {activeOrg.name}.
            </p>
          </div>
          <a
            href={activeOrg.ideas_link}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ideas-callout"
          >
            <span>Open Ideas List</span>
            <ExternalLink size={13} />
          </a>
        </div>
      )}

      {/* About Section */}
      <div className="org-detail-section">
        <h2 className="org-section-title">
          <Building2 size={16} />
          <span>About {activeOrg.name}</span>
        </h2>
        <div className="org-description-body">
          {(activeOrg.description || "")
            .split("\n")
            .filter((p) => p.trim())
            .map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
        </div>
      </div>

      {/* Technologies & Tech Stack */}
      {((activeOrg.tech_tags || activeOrg.technologies) || []).length > 0 && (
        <div className="org-detail-section">
          <h2 className="org-section-title">
            <FileCode size={16} />
            <span>Technologies & Programming Languages</span>
          </h2>
          <div className="org-tech-grid">
            {(activeOrg.tech_tags || activeOrg.technologies).map((tag, idx) => (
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
            <Tag size={16} />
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
            <MessageSquare size={16} />
            <span>Communication & Contact Channels</span>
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
                      <ExternalLink size={11} />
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

      {/* Past Projects Section */}
      <div className="org-detail-section" id="past-projects-section">
        <div className="org-projects-header">
          <h2 className="org-section-title" style={{ borderBottom: "none", paddingBottom: 0 }}>
            <FolderGit2 size={16} />
            <span>Past GSoC Projects ({allProjects.length})</span>
          </h2>

          <div className="org-projects-controls">
            {/* Project Search */}
            <div className="org-projects-search-wrap">
              <Search size={12} />
              <input
                type="text"
                placeholder="Search past projects, contributors, topics..."
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Year Filter Tabs */}
        <div className="org-projects-year-tabs">
          <button
            type="button"
            className={`org-proj-tab ${projectYearFilter === "all" ? "active" : ""}`}
            onClick={() => setProjectYearFilter("all")}
          >
            All Years ({allProjects.length})
          </button>
          {yearsParticipated.map((yr) => {
            const count = allProjects.filter((p) => p.year === yr).length;
            return (
              <button
                key={yr}
                type="button"
                className={`org-proj-tab ${projectYearFilter === yr ? "active" : ""}`}
                onClick={() => setProjectYearFilter(yr)}
              >
                {yr} {count > 0 ? `(${count})` : ""}
              </button>
            );
          })}
        </div>

        {/* Projects List */}
        {loadingProjects ? (
          <SkeletonLoader type="projects" />
        ) : filteredProjects.length > 0 ? (
          <>
            <div className="org-projects-grid data-fade-in">
              {filteredProjects.slice(0, visibleProjectCount).map((proj, idx) => {
                const isExpanded = !!expandedProjects[idx];
                const desc = proj.short_description || proj.description || "";
                const hasLongDesc = desc.length > 180;
                const displayDesc = isExpanded || !hasLongDesc ? desc : `${desc.slice(0, 180)}...`;
                const hasGithubLink = proj.code_url && proj.code_url.toLowerCase().includes("github.com");

                return (
                  <div key={idx} className="org-project-card">
                    <div className="org-project-top">
                      <span className="org-project-year-badge">GSoC {proj.year}</span>
                      {proj.student_name && (
                        <span className="org-project-contributor">
                          <User size={11} />
                          {proj.student_name}
                        </span>
                      )}
                    </div>

                    <h3 className="org-project-title">{proj.title}</h3>

                    {desc && (
                      <div className="org-project-desc">
                        <p>{displayDesc}</p>
                        {hasLongDesc && (
                          <button
                            type="button"
                            className="btn-project-expand"
                            onClick={() => toggleProjectExpand(idx)}
                          >
                            {isExpanded ? (
                              <>
                                Show less <ChevronUp size={11} />
                              </>
                            ) : (
                              <>
                                Read more <ChevronDown size={11} />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="org-project-actions">
                      {proj.code_url && (
                        <a
                          href={proj.code_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-proj-link code"
                          title="View Project Code / Repository / Deliverables"
                        >
                          <GithubIcon size={12} />
                          <span>Deliverables</span>
                        </a>
                      )}
                      {hasGithubLink && onInspectRepo && (
                        <button
                          type="button"
                          className="btn-proj-link inspect"
                          onClick={() => onInspectRepo(proj.code_url)}
                          disabled={busy === "ingest"}
                          title={busy === "ingest" ? "Another repository is currently loading in background" : "Ingest this project repository into GSoC Buddy"}
                        >
                          <Compass size={12} />
                          <span>Ingest Repo</span>
                        </button>
                      )}
                      {proj.project_url && (
                        <a
                          href={proj.project_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-proj-link archive"
                          title="View Project on Official GSoC Archive"
                        >
                          <ExternalLink size={12} />
                          <span>GSoC Archive</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Load More Button for Pagination */}
            {filteredProjects.length > visibleProjectCount && (
              <div className="org-projects-load-more">
                <button
                  type="button"
                  className="btn-load-more-projects"
                  onClick={() => setVisibleProjectCount((prev) => prev + 20)}
                >
                  <ChevronDown size={14} />
                  <span>
                    Load More Projects ({filteredProjects.length - visibleProjectCount} remaining)
                  </span>
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="org-projects-empty">
            <FolderGit2 size={32} style={{ color: "var(--text-muted)", marginBottom: 8 }} />
            <h4>
              {allProjects.length === 0
                ? "No Archived Projects"
                : "No Projects Match Your Filter"}
            </h4>
            <p>
              {allProjects.length === 0
                ? "No completed projects are currently recorded in the GSoC archive for this organization."
                : "Try switching to another year or clearing your project search query."}
            </p>
            {projectYearFilter !== "all" && allProjects.length > 0 && (
              <button
                type="button"
                className="btn-secondary"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setProjectYearFilter("all");
                  setProjectSearch("");
                }}
              >
                Show All Years
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

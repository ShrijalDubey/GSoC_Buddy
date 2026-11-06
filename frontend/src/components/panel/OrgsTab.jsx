import { useState, useMemo, useEffect } from "react";
import {
  Building2,
  Search,
  ExternalLink,
  Sparkles,
  Compass,
  FileCode,
  Tag,
  RefreshCw,
  ChevronRight,
  Calendar,
  Award,
} from "lucide-react";
import SkeletonLoader from "../ui/SkeletonLoader";

const YEARS = [
  "All",
  "2026",
  "2025",
  "2024",
  "2023",
  "2022",
  "2021",
  "2020",
  "2019",
  "2018",
  "2017",
  "2016",
];

const POPULAR_LANGUAGES = [
  "All",
  "Python",
  "JavaScript",
  "C++",
  "C",
  "Java",
  "TypeScript",
  "Rust",
  "Go",
  "Kotlin",
  "PHP",
  "Flutter",
  "Android",
  "React",
  "AI",
];

const CATEGORIES = [
  "All",
  "Artificial Intelligence",
  "Science and medicine",
  "Web",
  "Security",
  "Development tools",
  "Operating systems",
  "Data",
  "Infrastructure and cloud",
  "Programming languages",
  "End user applications",
  "Media",
  "Social and communication",
];

let cachedOrgs = null;

export default function OrgsTab({ selectedOrg, onSelectOrg, onInspectRepo, flash }) {
  const [orgs, setOrgs] = useState(cachedOrgs || []);
  const [loading, setLoading] = useState(!cachedOrgs);
  const [search, setSearch] = useState("");
  const [selectedYear, setSelectedYear] = useState("All");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedLang, setSelectedLang] = useState("All");
  const [visibleCount, setVisibleCount] = useState(35);

  // Load organizations on mount (from cache or API)
  useEffect(() => {
    if (cachedOrgs && cachedOrgs.length > 0) {
      if (!selectedOrg && onSelectOrg) {
        onSelectOrg(cachedOrgs[0]);
      }
      return;
    }

    let isMounted = true;
    async function fetchOrgs() {
      setLoading(true);
      try {
        const res = await fetch("/api/gsoc/organizations");
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.organizations && data.organizations.length > 0) {
            cachedOrgs = data.organizations;
            setOrgs(data.organizations);
            if (!selectedOrg && onSelectOrg) {
              onSelectOrg(data.organizations[0]);
            }
            return;
          }
        }
      } catch (e) {
        console.warn("API load failed, trying public summary data...", e);
      }

      try {
        const res2 = await fetch("/data/gsoc_organizations_summary.json");
        if (res2.ok) {
          const list = await res2.json();
          if (isMounted && Array.isArray(list) && list.length > 0) {
            cachedOrgs = list;
            setOrgs(list);
            if (!selectedOrg && onSelectOrg) {
              onSelectOrg(list[0]);
            }
          }
        }
      } catch (e) {
        console.warn("Static fallback failed", e);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchOrgs();
    return () => {
      isMounted = false;
    };
  }, [selectedOrg, onSelectOrg]);

  // Reset pagination when any filter changes
  useEffect(() => {
    setVisibleCount(35);
  }, [search, selectedYear, selectedCategory, selectedLang]);

  // Optional live refresh from API
  const handleRefresh = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/gsoc/organizations");
      if (res.ok) {
        const data = await res.json();
        if (data.organizations && data.organizations.length > 0) {
          cachedOrgs = data.organizations;
          setOrgs(data.organizations);
          if (flash) flash(`Refreshed ${data.organizations.length} GSoC organizations`);
        }
      }
    } catch (e) {
      console.warn("Using bundled organizations data:", e);
    } finally {
      setLoading(false);
    }
  };

  // Filtered organizations
  const filteredOrgs = useMemo(() => {
    return orgs.filter((org) => {
      // Year filter
      if (selectedYear !== "All") {
        const hasYear =
          (org.years_participated || []).includes(selectedYear) ||
          (org.years && selectedYear in org.years) ||
          (org.years_data && selectedYear in org.years_data);
        if (!hasYear) return false;
      }

      // Category filter
      if (selectedCategory !== "All") {
        const catLower = selectedCategory.toLowerCase();
        const cats = org.categories || (org.category ? [org.category] : []);
        const hasCat = cats.some((c) => c.toLowerCase().includes(catLower));
        if (!hasCat) return false;
      }

      // Tech/Language filter
      if (selectedLang !== "All") {
        const langLower = selectedLang.toLowerCase();
        const techList = org.tech_tags || org.technologies || [];
        const hasLang = techList.some((t) => {
          const tLower = t.toLowerCase();
          if (langLower === "ai") {
            return (
              tLower === "ai" ||
              tLower.includes("artificial") ||
              tLower.includes("machine learning")
            );
          }
          if (langLower === "flutter") {
            return tLower.includes("flutter") || tLower.includes("dart");
          }
          if (langLower === "c++") {
            return tLower.includes("c++") || tLower.includes("cpp");
          }
          if (langLower === "c") {
            return tLower === "c" || tLower === "c language" || tLower.startsWith("c/");
          }
          return tLower.includes(langLower);
        });
        if (!hasLang) return false;
      }

      // Search query filter
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const inName = (org.name || "").toLowerCase().includes(q);
        const inTagline = (org.tagline || "").toLowerCase().includes(q);
        const inDesc = (org.description || "").toLowerCase().includes(q);
        const inTech = (org.tech_tags || org.technologies || []).some((t) =>
          t.toLowerCase().includes(q)
        );
        const inTopics = (org.topic_tags || org.topics || []).some((t) =>
          t.toLowerCase().includes(q)
        );
        return inName || inTagline || inDesc || inTech || inTopics;
      }

      return true;
    });
  }, [orgs, search, selectedYear, selectedCategory, selectedLang]);

  // Auto-select first org if none selected or if selected filtered out
  useEffect(() => {
    if (
      (!selectedOrg || !filteredOrgs.some((o) => o.slug === selectedOrg.slug)) &&
      filteredOrgs.length > 0
    ) {
      if (onSelectOrg) onSelectOrg(filteredOrgs[0]);
    }
  }, [filteredOrgs, selectedOrg, onSelectOrg]);

  const visibleOrgs = useMemo(() => {
    return filteredOrgs.slice(0, visibleCount);
  }, [filteredOrgs, visibleCount]);

  return (
    <div className="orgs-tab">
      {/* Header with Title & Refresh */}
      <div className="orgs-header">
        <div className="orgs-header-top">
          <div className="oht-title-wrap">
            <h3 className="section-title">GSoC Organizations</h3>
            <span className="orgs-count-pill">
              {filteredOrgs.length} of {orgs.length}
            </span>
          </div>
          <button
            type="button"
            className="claims-refresh-btn"
            onClick={handleRefresh}
            title="Refresh organizations data"
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "spin-icon" : ""} />
          </button>
        </div>
        <div className="orgs-meta-numbers">
          <span><strong>519</strong> Organizations</span>
          <span className="dot">·</span>
          <span><strong>12,095</strong> Projects</span>
          <span className="dot">·</span>
          <span><strong>2016–2026</strong></span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="orgs-toolbar">
        <div className="search-wrap">
          <Search size={16} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search organizations, languages, tags..."
          />
        </div>

        {/* 3 Dropdown Filters: Year, Category, Tech */}
        <div className="orgs-filters-grid-3">
          <div className="orgs-select-wrap">
            <label className="orgs-select-label">Year</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="claims-select"
            >
              {YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  {yr === "All" ? "All Years (2016-2026)" : `GSoC ${yr}`}
                </option>
              ))}
            </select>
          </div>

          <div className="orgs-select-wrap">
            <label className="orgs-select-label">Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="claims-select"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === "All" ? "All Categories" : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="orgs-select-wrap">
            <label className="orgs-select-label">Technology</label>
            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              className="claims-select"
            >
              {POPULAR_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang === "All" ? "All Languages" : lang}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Year Filter Chips */}
        <div className="orgs-chips-row">
          <span className="chips-row-label">Years:</span>
          {["All", "2026", "2025", "2024", "2023", "2022", "2021", "2020"].map((yr) => (
            <button
              key={yr}
              type="button"
              className={`org-chip ${selectedYear === yr ? "org-chip-active" : ""}`}
              onClick={() => setSelectedYear(yr)}
            >
              {yr === "All" ? "All" : yr}
            </button>
          ))}
        </div>
      </div>

      {/* Organizations List (Master List) */}
      <div className="orgs-list">
        {loading && orgs.length === 0 ? (
          <div style={{ padding: "8px 4px" }}>
            <SkeletonLoader type="orgs" />
          </div>
        ) : visibleOrgs.length > 0 ? (
          visibleOrgs.map((org) => {
            const isSelected = selectedOrg?.slug === org.slug;
            const initials = (org.name || "Org")
              .split(" ")
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase();

            const has2026 = (org.years_participated || []).includes("2026");
            const yrsCount = (org.years_participated || []).length;
            const cats = org.categories || (org.category ? [org.category] : []);
            const techs = org.tech_tags || org.technologies || [];

            return (
              <div
                key={org.slug || org.name}
                className={`org-list-item ${isSelected ? "selected" : ""}`}
                onClick={() => onSelectOrg && onSelectOrg(org)}
                role="button"
                tabIndex={0}
              >
                <div className="org-item-avatar-wrap">
                  {org.logo_url ? (
                    <img
                      src={org.logo_url}
                      alt={`${org.name} logo`}
                      className="org-item-logo"
                      loading="lazy"
                      onError={(e) => {
                        e.target.style.display = "none";
                        if (e.target.nextSibling) {
                          e.target.nextSibling.style.display = "flex";
                        }
                      }}
                    />
                  ) : null}
                  <div
                    className="org-item-fallback"
                    style={{ display: org.logo_url ? "none" : "flex" }}
                  >
                    {initials}
                  </div>
                </div>

                <div className="org-item-body">
                  <div className="org-item-top">
                    <h4 className="org-item-name">{org.name}</h4>
                    {selectedYear !== "All" ? (
                      <span className="org-item-year">{selectedYear}</span>
                    ) : has2026 ? (
                      <span className="org-item-year">2026</span>
                    ) : (
                      <span className="org-item-year past">{yrsCount} yrs</span>
                    )}
                  </div>

                  {org.tagline && (
                    <p className="org-item-tagline">{org.tagline}</p>
                  )}

                  <div className="org-item-tags">
                    {org.total_projects > 0 && (
                      <span className="org-item-proj-pill" title="Total completed projects">
                        <Award size={13} /> {org.total_projects}
                      </span>
                    )}
                    {cats[0] && (
                      <span className="org-item-cat-pill">
                        {cats[0]}
                      </span>
                    )}
                    {techs.slice(0, 2).map((tech, i) => (
                      <span key={i} className="org-item-tech-pill">
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="org-item-arrow">
                  <ChevronRight size={17} />
                </div>
              </div>
            );
          })
        ) : (
          <div className="empty-state">
            <Building2 size={38} className="empty-state-icon" />
            <h4>No organizations match your filters</h4>
            <p>Try switching to another year, language, or resetting your filters.</p>
            <button
              type="button"
              className="btn-secondary"
              style={{ marginTop: 8 }}
              onClick={() => {
                setSearch("");
                setSelectedYear("All");
                setSelectedCategory("All");
                setSelectedLang("All");
              }}
            >
              Reset Filters
            </button>
          </div>
        )}

        {/* Pagination: Show more */}
        {filteredOrgs.length > visibleCount && (
          <button
            type="button"
            className="btn-orgs-more"
            onClick={() => setVisibleCount((prev) => prev + 35)}
          >
            Show More Organizations (+35 of {filteredOrgs.length - visibleCount} remaining)
          </button>
        )}
      </div>
    </div>
  );
}

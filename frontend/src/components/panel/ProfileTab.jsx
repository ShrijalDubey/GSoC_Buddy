import { useState, useEffect, useMemo } from "react";
import {
  Sparkles,
  Save,
  BookmarkCheck,
  Plus,
  X,
  RefreshCw,
  Code2,
  Tag,
  FolderGit2,
  ExternalLink,
  RotateCcw,
  Loader2,
  Compass,
  Users,
  Award,
  Clock,
  Building2,
  Layers,
  Check,
  BookOpen,
  Briefcase,
  Heart,
  FileText,
  TestTube2,
  Palette,
  Languages,
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";

const PRESET_LANGUAGES = [
  "Python",
  "JavaScript",
  "TypeScript",
  "Go",
  "Rust",
  "C++",
  "C",
  "Java",
  "Kotlin",
  "Swift",
  "Dart",
  "Ruby",
  "PHP",
  "C#",
];

const PRESET_TOPICS = [
  "Docker",
  "API",
  "React",
  "FastAPI",
  "CLI",
  "Kubernetes",
  "GraphQL",
  "Machine Learning",
];

const PRESET_PATHS = ["backend/", "frontend/", "src/", "api/", "tests/", "docs/"];

const DOMAIN_OPTIONS = [
  { id: "web", label: "Web Development" },
  { id: "ml", label: "Machine Learning & AI" },
  { id: "security", label: "Security & Cryptography" },
  { id: "devops", label: "DevOps & Cloud" },
  { id: "mobile", label: "Mobile Apps" },
  { id: "embedded", label: "Embedded & IoT" },
  { id: "education", label: "Education & Learning" },
  { id: "science", label: "Science & Data Analysis" },
  { id: "blockchain", label: "Blockchain & Web3" },
  { id: "os", label: "Operating Systems & Kernels" },
  { id: "devtools", label: "Developer Tools & Compilers" },
  { id: "gaming", label: "Gaming & Graphics" },
];

const EXPERIENCE_OPTIONS = [
  { id: "beginner", label: "Beginner (New to open source)" },
  { id: "intermediate", label: "Intermediate (Merged a few PRs)" },
  { id: "experienced", label: "Experienced (Regular contributor / maintainer)" },
];

const GOAL_OPTIONS = [
  { id: "gsoc", label: "GSoC 2026 Application", icon: Award },
  { id: "learning", label: "Learning & Skill Growth", icon: BookOpen },
  { id: "portfolio", label: "Building a Portfolio", icon: Briefcase },
  { id: "giving_back", label: "Giving Back to Open Source", icon: Heart },
];

const HOURS_OPTIONS = [
  { id: "<5", label: "< 5 hrs/week" },
  { id: "5-10", label: "5–10 hrs/week" },
  { id: "10-20", label: "10–20 hrs/week" },
  { id: "20+", label: "20+ hrs/week" },
];

const TIMELINE_OPTIONS = [
  { id: "3_months", label: "Applying in 3 months (GSoC 2026)" },
  { id: "next_year", label: "Exploring for next year" },
  { id: "ongoing", label: "Flexible & Ongoing" },
];

const ORG_SIZE_OPTIONS = [
  { id: "small", label: "Small Friendly Projects" },
  { id: "large", label: "Large Foundations (Apache, CNCF, etc.)" },
  { id: "any", label: "Any / No Preference" },
];

const ROLE_OPTIONS = [
  { id: "code", label: "Code & Features", icon: Code2 },
  { id: "docs", label: "Documentation", icon: FileText },
  { id: "testing", label: "Testing & QA", icon: TestTube2 },
  { id: "design", label: "UI / UX Design", icon: Palette },
  { id: "translation", label: "Translation & i18n", icon: Languages },
];

export default function ProfileTab({ user, flash, onSelectTab, onMockLogin }) {
  const [profile, setProfile] = useState({
    languages: [],
    topics: [],
    manual_languages: [],
    manual_topics: [],
    manual_files: [],
    domains: [],
    experience: "beginner",
    goal: "gsoc",
    hours_per_week: "5-10",
    timeline: "3_months",
    org_size: "any",
    roles: ["code"],
  });

  const [savedProfile, setSavedProfile] = useState(null);
  const [claimsCount, setClaimsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [newLang, setNewLang] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [newFile, setNewFile] = useState("");

  // Load profile and claims on mount
  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    Promise.all([
      fetch("/api/user/profile", { credentials: "include" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch("/api/user/claims", { credentials: "include" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([profData, claimsData]) => {
        if (profData) {
          const sanitized = {
            languages: Array.isArray(profData.languages) ? profData.languages : [],
            topics: Array.isArray(profData.topics) ? profData.topics : [],
            manual_languages: Array.isArray(profData.manual_languages) ? profData.manual_languages : [],
            manual_topics: Array.isArray(profData.manual_topics) ? profData.manual_topics : [],
            manual_files: Array.isArray(profData.manual_files) ? profData.manual_files : [],
            domains: Array.isArray(profData.domains) ? profData.domains : [],
            experience: profData.experience || "beginner",
            goal: profData.goal || "gsoc",
            hours_per_week: profData.hours_per_week || "5-10",
            timeline: profData.timeline || "3_months",
            org_size: profData.org_size || "any",
            roles: Array.isArray(profData.roles) ? profData.roles : ["code"],
          };
          setProfile(sanitized);
          setSavedProfile(JSON.parse(JSON.stringify(sanitized)));
        }
        if (claimsData?.claims) {
          setClaimsCount(claimsData.claims.length);
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [user]);

  // Dirty check between current edits and last saved profile
  const isDirty = useMemo(() => {
    if (!savedProfile) return false;
    return (
      JSON.stringify(profile.manual_languages) !== JSON.stringify(savedProfile.manual_languages) ||
      JSON.stringify(profile.manual_topics) !== JSON.stringify(savedProfile.manual_topics) ||
      JSON.stringify(profile.manual_files) !== JSON.stringify(savedProfile.manual_files) ||
      JSON.stringify(profile.domains) !== JSON.stringify(savedProfile.domains) ||
      profile.experience !== savedProfile.experience ||
      profile.goal !== savedProfile.goal ||
      profile.hours_per_week !== savedProfile.hours_per_week ||
      profile.timeline !== savedProfile.timeline ||
      profile.org_size !== savedProfile.org_size ||
      JSON.stringify(profile.roles) !== JSON.stringify(savedProfile.roles)
    );
  }, [profile, savedProfile]);

  // Add manual tags (supports comma-separated values)
  const addManual = (type, rawInput, setter) => {
    if (!rawInput.trim()) return;
    const tokens = rawInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) return;

    setProfile((prev) => {
      const existingLower = new Set((prev[type] || []).map((x) => x.toLowerCase()));
      const toAdd = tokens.filter((t) => !existingLower.has(t.toLowerCase()));
      if (toAdd.length === 0) return prev;
      return {
        ...prev,
        [type]: [...(prev[type] || []), ...toAdd],
      };
    });
    setter("");
  };

  // Remove tag
  const removeManual = (type, val) => {
    setProfile((prev) => ({
      ...prev,
      [type]: (prev[type] || []).filter((item) => item !== val),
    }));
  };

  // Add preset directly
  const addPreset = (type, presetVal) => {
    setProfile((prev) => {
      const exists = (prev[type] || []).some((x) => x.toLowerCase() === presetVal.toLowerCase());
      if (exists) return prev;
      return {
        ...prev,
        [type]: [...(prev[type] || []), presetVal],
      };
    });
  };

  // Toggle domain
  const toggleDomain = (domainId) => {
    setProfile((prev) => {
      const list = prev.domains || [];
      const updated = list.includes(domainId)
        ? list.filter((d) => d !== domainId)
        : [...list, domainId];
      return { ...prev, domains: updated };
    });
  };

  // Toggle role
  const toggleRole = (roleId) => {
    setProfile((prev) => {
      const list = prev.roles || [];
      const updated = list.includes(roleId)
        ? (list.length > 1 ? list.filter((r) => r !== roleId) : list)
        : [...list, roleId];
      return { ...prev, roles: updated };
    });
  };

  // Discard changes
  const handleDiscard = () => {
    if (savedProfile) {
      setProfile(JSON.parse(JSON.stringify(savedProfile)));
      if (flash) flash("Restored saved profile preferences");
    }
  };

  // Save profile to PostgreSQL
  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          manual_languages: profile.manual_languages,
          manual_topics: profile.manual_topics,
          manual_files: profile.manual_files,
          domains: profile.domains,
          experience: profile.experience,
          goal: profile.goal,
          hours_per_week: profile.hours_per_week,
          timeline: profile.timeline,
          org_size: profile.org_size,
          roles: profile.roles,
        }),
      });

      if (res.ok) {
        setSavedProfile(JSON.parse(JSON.stringify(profile)));
        if (flash) flash("Your preferences have been saved");
      } else {
        if (flash) flash("Failed to save preferences", "error");
      }
    } catch {
      if (flash) flash("Network error while saving profile", "error");
    } finally {
      setSaving(false);
    }
  };

  // Re-scan GitHub skills
  const handleRefreshSkills = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/user/profile/refresh", {
        method: "POST",
        credentials: "include",
      });

      if (res.ok) {
        const data = await res.json();
        setProfile((prev) => ({
          ...prev,
          languages: data.languages || [],
          topics: data.topics || [],
        }));
        setSavedProfile((prev) => ({
          ...(prev || {}),
          languages: data.languages || [],
          topics: data.topics || [],
        }));
        if (flash) flash("Skills refreshed from your GitHub profile!");
      } else {
        if (flash) flash("Could not refresh skills from GitHub", "error");
      }
    } catch {
      if (flash) flash("Network error while refreshing skills", "error");
    } finally {
      setRefreshing(false);
    }
  };

  // Unauthenticated view
  if (!user) {
    return (
      <div className="profile-tab">
        <div className="profile-unauth-card">
          <div className="profile-unauth-icon-wrap">
            <Sparkles size={28} />
          </div>
          <h3 className="profile-unauth-title">Contributor Skill Profile</h3>
          <p className="profile-unauth-desc">
            Sign in with GitHub to automatically analyze your public repositories, extract your language
            and framework proficiencies, and tune issue match recommendations to fit your experience.
          </p>
          <div className="profile-unauth-actions">
            <button
              type="button"
              className="btn-profile-github-login"
              onClick={onMockLogin || (() => { window.location.href = "/api/auth/github/login"; })}
            >
              <GithubIcon size={14} />
              <span>Sign in with GitHub</span>
            </button>
            {onMockLogin && (
              <button
                type="button"
                className="btn-profile-mock-login"
                onClick={onMockLogin}
              >
                Demo Contributor Login
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-tab">
      {/* ── Contributor Identity Hero Card ── */}
      <div className="profile-hero-card">
        <div className="profile-hero-left">
          <div className="profile-avatar-wrap">
            <img
              src={user.avatar_url || "https://github.com/ghost.png"}
              alt={user.login}
              className="profile-avatar-img"
            />
            <div className="profile-avatar-badge" title="Active Contributor" />
          </div>

          <div className="profile-user-info">
            <div className="profile-user-name-row">
              <span className="profile-display-name">{user.name || user.login}</span>
              <span className="profile-handle-badge">@{user.login}</span>
            </div>
            <a
              href={`https://github.com/${user.login}`}
              target="_blank"
              rel="noopener noreferrer"
              className="profile-github-link"
              title="View public GitHub Profile"
            >
              <GithubIcon size={12} />
              <span>View GitHub Profile</span>
              <ExternalLink size={10} />
            </a>
          </div>
        </div>

        <div className="profile-hero-right">
          <div className="profile-scoring-badge" title="AI Issue Fit Scoring Active">
            <Sparkles size={13} style={{ color: "var(--gsoc-yellow-active)" }} />
            <span>AI Fit Scoring Active</span>
          </div>

          <div className="profile-claims-shortcut" title="Claimed issues across all repositories">
            <div className="pcs-count-wrap">
              <BookmarkCheck size={14} style={{ color: "var(--gsoc-yellow-active)" }} />
              <span>{claimsCount} Claimed</span>
            </div>
            {onSelectTab && (
              <button
                type="button"
                className="btn-pcs-open"
                onClick={() => onSelectTab("claims")}
              >
                View Claims
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Informational Explainer Banner ── */}
      <div className="profile-info-banner">
        <Sparkles size={15} />
        <div>
          <strong>Personalized Issue &amp; Org Recommendations:</strong> Specific details are optional and can be updated anytime, but help us prioritize the most motivating open-source projects for you.
        </div>
      </div>

      {/* ── Card 1: GitHub Detected Skills (Auto-Analyzed) ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap">
              <GithubIcon size={14} />
            </div>
            <div>
              <h4 className="pch-title">GitHub Detected Skills</h4>
              <p className="pch-desc">Analyzed automatically from your public repositories and commits</p>
            </div>
          </div>

          <button
            type="button"
            className="btn-refresh-skills"
            onClick={handleRefreshSkills}
            disabled={refreshing}
            title="Re-scan your GitHub profile for recent repositories and languages"
          >
            <RefreshCw size={11} className={refreshing ? "spin-icon" : ""} />
            <span>{refreshing ? "Re-scanning..." : "Refresh Skills"}</span>
          </button>
        </div>

        {/* Sub-section: Languages */}
        <div className="profile-sub-section">
          <span className="pss-label">Detected Languages</span>
          {profile.languages.length === 0 ? (
            <span className="empty-text">No languages detected yet. Add your preferred languages below.</span>
          ) : (
            <div className="badge-cloud">
              {profile.languages.map((lang) => (
                <span key={lang} className="badge badge-derived" title="Extracted from your GitHub repositories">
                  <Code2 size={11} style={{ color: "var(--text-muted)" }} />
                  <span>{lang}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Sub-section: Topics */}
        <div className="profile-sub-section">
          <span className="pss-label">Detected Topics &amp; Frameworks</span>
          {profile.topics.length === 0 ? (
            <span className="empty-text">No repository topics detected yet. Specify interested topics below.</span>
          ) : (
            <div className="badge-cloud">
              {profile.topics.map((top) => (
                <span key={top} className="badge badge-derived" title="Extracted from your GitHub repositories">
                  <Tag size={10} style={{ color: "var(--text-muted)" }} />
                  <span>{top}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Card 2: Preferred Languages (Custom Overrides) ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Code2 size={14} />
            </div>
            <div>
              <h4 className="pch-title">Preferred Languages</h4>
              <p className="pch-desc">Issues containing files written in these languages will be prioritized</p>
            </div>
          </div>
        </div>

        <div className="manual-input-row">
          <input
            type="text"
            placeholder="Type language (e.g. Python, TypeScript, Rust) and press Enter..."
            value={newLang}
            onChange={(e) => setNewLang(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addManual("manual_languages", newLang, setNewLang)}
          />
          <button
            type="button"
            className="btn-add-manual"
            onClick={() => addManual("manual_languages", newLang, setNewLang)}
            disabled={!newLang.trim()}
          >
            <Plus size={13} />
            <span>Add</span>
          </button>
        </div>

        {/* Preset Quick Chips */}
        <div className="profile-presets-row">
          <span className="presets-label">Popular:</span>
          {PRESET_LANGUAGES.map((preset) => {
            const isAdded = (profile.manual_languages || []).some(
              (l) => l.toLowerCase() === preset.toLowerCase()
            );
            return (
              <button
                key={preset}
                type="button"
                className={`btn-preset-chip ${isAdded ? "active" : ""}`}
                onClick={() => addPreset("manual_languages", preset)}
                disabled={isAdded}
                title={isAdded ? "Already added" : `Add ${preset}`}
              >
                {!isAdded && <Plus size={9} />}
                <span>{preset}</span>
              </button>
            );
          })}
        </div>

        {/* Active manual languages */}
        <div className="badge-cloud">
          {(!profile.manual_languages || profile.manual_languages.length === 0) ? (
            <span className="empty-text">No custom languages added yet. Click a suggestion above or enter one.</span>
          ) : (
            profile.manual_languages.map((l) => (
              <span key={l} className="badge badge-manual">
                <span>{l}</span>
                <button
                  type="button"
                  className="tag-remove-btn"
                  onClick={() => removeManual("manual_languages", l)}
                  title={`Remove ${l}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))
          )}
        </div>
      </div>

      {/* ── Card 3: Interests & Domains ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Compass size={14} />
            </div>
            <div>
              <h4 className="pch-title">Interests &amp; Domains</h4>
              <p className="pch-desc">Skills say what you can do — interests say what you will stay motivated to work on!</p>
            </div>
          </div>
        </div>

        <div className="ob-chips-grid">
          {DOMAIN_OPTIONS.map((dom) => {
            const isSel = (profile.domains || []).includes(dom.id);
            return (
              <button
                key={dom.id}
                type="button"
                className={`ob-chip ${isSel ? "selected" : ""}`}
                onClick={() => toggleDomain(dom.id)}
              >
                {isSel && <Check size={11} className="chip-check" />}
                <span>{dom.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Card 4: Open Source Experience & Primary Goal ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Award size={14} />
            </div>
            <div>
              <h4 className="pch-title">Experience &amp; Primary Goal</h4>
              <p className="pch-desc">A GSoC applicant needs orgs with accepted project records, while a learner needs beginner-friendly issues</p>
            </div>
          </div>
        </div>

        <div className="ob-split-row">
          <div className="ob-sub-group">
            <span className="ob-sub-label">Open Source Experience</span>
            <div className="ob-chips-col">
              {EXPERIENCE_OPTIONS.map((exp) => {
                const isSel = profile.experience === exp.id;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                    onClick={() => setProfile((p) => ({ ...p, experience: exp.id }))}
                  >
                    <span className="sc-label">{exp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ob-sub-group">
            <span className="ob-sub-label">Primary Goal</span>
            <div className="ob-chips-col">
              {GOAL_OPTIONS.map((g) => {
                const isSel = profile.goal === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                    onClick={() => setProfile((p) => ({ ...p, goal: g.id }))}
                  >
                    <span className="sc-label">{g.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ── Card 5: Commitment & Organization Preferences ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Clock size={14} />
            </div>
            <div>
              <h4 className="pch-title">Availability &amp; Organization Preferences</h4>
              <p className="pch-desc">Decides whether to suggest big multi-week projects or bite-sized first issues</p>
            </div>
          </div>
        </div>

        <div className="ob-split-row">
          <div className="ob-sub-group">
            <span className="ob-sub-label">Hours available per week</span>
            <div className="ob-chips-col">
              {HOURS_OPTIONS.map((h) => {
                const isSel = profile.hours_per_week === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                    onClick={() => setProfile((p) => ({ ...p, hours_per_week: h.id }))}
                  >
                    <span className="sc-label">{h.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ob-sub-group">
            <span className="ob-sub-label">Target timeline</span>
            <div className="ob-chips-col">
              {TIMELINE_OPTIONS.map((t) => {
                const isSel = profile.timeline === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                    onClick={() => setProfile((p) => ({ ...p, timeline: t.id }))}
                  >
                    <span className="sc-label">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <span className="ob-sub-label">Organization Size &amp; Type Preference</span>
          <div className="ob-chips-col" style={{ marginTop: 6 }}>
            {ORG_SIZE_OPTIONS.map((opt) => {
              const isSel = profile.org_size === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                  onClick={() => setProfile((p) => ({ ...p, org_size: opt.id }))}
                >
                  <span className="sc-label">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Card 6: Role Preferences ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Layers size={14} />
            </div>
            <div>
              <h4 className="pch-title">Role Preferences</h4>
              <p className="pch-desc">Many repositories need non-code help to thrive</p>
            </div>
          </div>
        </div>

        <div className="ob-chips-grid">
          {ROLE_OPTIONS.map((r) => {
            const isSel = (profile.roles || []).includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                className={`ob-chip ${isSel ? "selected" : ""}`}
                onClick={() => toggleRole(r.id)}
              >
                {isSel && <Check size={11} className="chip-check" />}
                <span>{r.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Card 7: Preferred Paths & Directories ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <FolderGit2 size={14} />
            </div>
            <div>
              <h4 className="pch-title">Focused Directories &amp; File Patterns</h4>
              <p className="pch-desc">Prioritize issues mapped to specific codebase modules or folder paths</p>
            </div>
          </div>
        </div>

        <div className="manual-input-row">
          <input
            type="text"
            placeholder="Type path (e.g. backend/, src/api/, tests/) and press Enter..."
            value={newFile}
            onChange={(e) => setNewFile(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addManual("manual_files", newFile, setNewFile)}
          />
          <button
            type="button"
            className="btn-add-manual"
            onClick={() => addManual("manual_files", newFile, setNewFile)}
            disabled={!newFile.trim()}
          >
            <Plus size={13} />
            <span>Add</span>
          </button>
        </div>

        {/* Preset Quick Chips */}
        <div className="profile-presets-row">
          <span className="presets-label">Common:</span>
          {PRESET_PATHS.map((preset) => {
            const isAdded = (profile.manual_files || []).some(
              (f) => f.toLowerCase() === preset.toLowerCase()
            );
            return (
              <button
                key={preset}
                type="button"
                className={`btn-preset-chip ${isAdded ? "active" : ""}`}
                onClick={() => addPreset("manual_files", preset)}
                disabled={isAdded}
                title={isAdded ? "Already added" : `Add ${preset}`}
              >
                {!isAdded && <Plus size={9} />}
                <span>{preset}</span>
              </button>
            );
          })}
        </div>

        {/* Active manual files */}
        <div className="badge-cloud">
          {(!profile.manual_files || profile.manual_files.length === 0) ? (
            <span className="empty-text">No path patterns added yet. Use common patterns above to focus on backend, frontend, or tests.</span>
          ) : (
            profile.manual_files.map((f) => (
              <span key={f} className="badge badge-manual">
                <span>{f}</span>
                <button
                  type="button"
                  className="tag-remove-btn"
                  onClick={() => removeManual("manual_files", f)}
                  title={`Remove ${f}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))
          )}
        </div>
      </div>

      {/* ── Bottom Action & Save Bar ── */}
      <div className="profile-action-bar">
        <div className="pab-status">
          {saving ? (
            <span className="pab-status-unsaved">
              <Loader2 size={13} className="spin-icon" />
              <span>Saving...</span>
            </span>
          ) : isDirty ? (
            <span className="pab-status-unsaved">
              <span className="unsaved-dot" />
              <span>Unsaved profile changes</span>
            </span>
          ) : null}
        </div>

        <div className="pab-buttons">
          {isDirty && (
            <button
              type="button"
              className="btn-discard-profile"
              onClick={handleDiscard}
              disabled={saving}
              title="Discard unsaved changes"
            >
              <RotateCcw size={12} />
              <span>Discard</span>
            </button>
          )}

          <button
            type="button"
            className="btn-save-profile"
            onClick={handleSave}
            disabled={saving || !isDirty}
            title={isDirty ? "Save preferences" : "All changes currently saved"}
          >
            {saving ? <Loader2 size={13} className="spin-icon" /> : <Save size={13} />}
            <span>{saving ? "Saving..." : "Save Preferences"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

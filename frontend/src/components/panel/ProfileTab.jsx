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
} from "lucide-react";
import GithubIcon from "../ui/GithubIcon";

const PRESET_LANGUAGES = ["Python", "TypeScript", "JavaScript", "Go", "Rust", "C++", "Java", "C#"];
const PRESET_TOPICS = ["Docker", "API", "React", "FastAPI", "CLI", "Kubernetes", "GraphQL", "Machine Learning"];
const PRESET_PATHS = ["backend/", "frontend/", "src/", "api/", "tests/", "docs/"];

export default function ProfileTab({ user, flash, onSelectTab, onMockLogin }) {
  const [profile, setProfile] = useState({
    languages: [],
    topics: [],
    manual_languages: [],
    manual_topics: [],
    manual_files: [],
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
      JSON.stringify(profile.manual_files) !== JSON.stringify(savedProfile.manual_files)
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
      const existingLower = new Set(prev[type].map((x) => x.toLowerCase()));
      const toAdd = tokens.filter((t) => !existingLower.has(t.toLowerCase()));
      if (toAdd.length === 0) return prev;
      return {
        ...prev,
        [type]: [...prev[type], ...toAdd],
      };
    });
    setter("");
  };

  // Remove tag
  const removeManual = (type, val) => {
    setProfile((prev) => ({
      ...prev,
      [type]: prev[type].filter((item) => item !== val),
    }));
  };

  // Add preset directly
  const addPreset = (type, presetVal) => {
    setProfile((prev) => {
      const exists = prev[type].some((x) => x.toLowerCase() === presetVal.toLowerCase());
      if (exists) return prev;
      return {
        ...prev,
        [type]: [...prev[type], presetVal],
      };
    });
  };

  // Discard changes
  const handleDiscard = () => {
    if (savedProfile) {
      setProfile(JSON.parse(JSON.stringify(savedProfile)));
      if (flash) flash("Restored saved profile overrides");
    }
  };

  // Save manual overrides to PostgreSQL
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
        }),
      });

      if (res.ok) {
        setSavedProfile(JSON.parse(JSON.stringify(profile)));
        if (flash) flash("Profile preferences saved to PostgreSQL!");
      } else {
        if (flash) flash("Failed to save profile preferences", "error");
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

  // If user is not authenticated, show welcoming prompt matching ClaimsTab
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
          <strong>Personalized Issue Ranking:</strong> GSoC Buddy compares your detected languages and
          manual preferences against each repository&apos;s AST-mapped files to prioritize the most relevant issues for your skill set.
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
          <span className="pss-label">Detected Topics & Frameworks</span>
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
              <p className="pch-desc">Issues containing files written in these languages will receive higher match scores</p>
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
            const isAdded = profile.manual_languages.some(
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
          {profile.manual_languages.length === 0 ? (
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

      {/* ── Card 3: Interested Topics & Tech ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <Tag size={14} />
            </div>
            <div>
              <h4 className="pch-title">Interested Topics & Technologies</h4>
              <p className="pch-desc">Issues with labels or descriptions mentioning these topics will be boosted</p>
            </div>
          </div>
        </div>

        <div className="manual-input-row">
          <input
            type="text"
            placeholder="Type topic (e.g. Docker, GraphQL, Kubernetes) and press Enter..."
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addManual("manual_topics", newTopic, setNewTopic)}
          />
          <button
            type="button"
            className="btn-add-manual"
            onClick={() => addManual("manual_topics", newTopic, setNewTopic)}
            disabled={!newTopic.trim()}
          >
            <Plus size={13} />
            <span>Add</span>
          </button>
        </div>

        {/* Preset Quick Chips */}
        <div className="profile-presets-row">
          <span className="presets-label">Popular:</span>
          {PRESET_TOPICS.map((preset) => {
            const isAdded = profile.manual_topics.some(
              (t) => t.toLowerCase() === preset.toLowerCase()
            );
            return (
              <button
                key={preset}
                type="button"
                className={`btn-preset-chip ${isAdded ? "active" : ""}`}
                onClick={() => addPreset("manual_topics", preset)}
                disabled={isAdded}
                title={isAdded ? "Already added" : `Add ${preset}`}
              >
                {!isAdded && <Plus size={9} />}
                <span>{preset}</span>
              </button>
            );
          })}
        </div>

        {/* Active manual topics */}
        <div className="badge-cloud">
          {profile.manual_topics.length === 0 ? (
            <span className="empty-text">No custom topics added yet. Click a suggestion above or enter one.</span>
          ) : (
            profile.manual_topics.map((t) => (
              <span key={t} className="badge badge-manual">
                <span>{t}</span>
                <button
                  type="button"
                  className="tag-remove-btn"
                  onClick={() => removeManual("manual_topics", t)}
                  title={`Remove ${t}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))
          )}
        </div>
      </div>

      {/* ── Card 4: Preferred Paths & Directories ── */}
      <div className="profile-card">
        <div className="profile-card-header">
          <div className="pch-title-group">
            <div className="pch-icon-wrap" style={{ color: "var(--gsoc-yellow-active)" }}>
              <FolderGit2 size={14} />
            </div>
            <div>
              <h4 className="pch-title">Focused Directories & File Patterns</h4>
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
            const isAdded = profile.manual_files.some(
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
          {profile.manual_files.length === 0 ? (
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
            title={isDirty ? "Save preferences to PostgreSQL" : "All changes currently saved"}
          >
            {saving ? <Loader2 size={13} className="spin-icon" /> : <Save size={13} />}
            <span>{saving ? "Saving..." : "Save Preferences"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

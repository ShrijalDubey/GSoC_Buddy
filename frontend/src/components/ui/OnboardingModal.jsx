import { useState } from "react";
import {
  Sparkles,
  Code2,
  Compass,
  Clock,
  Building2,
  Users,
  Check,
  ArrowRight,
  ArrowLeft,
  Layers,
  Award,
  BookOpen,
  Briefcase,
  Heart,
  FileText,
  TestTube2,
  Palette,
  Languages,
  User,
} from "lucide-react";
import { getName, setName, setProfile, sanitizeName, getDisplayName } from "../../utils/storage";

const ALL_LANGUAGES = [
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
  "Scala",
  "Shell",
  "HTML/CSS",
  "Solidity",
];

const ALL_DOMAINS = [
  { id: "web", label: "Web Development", desc: "Frontends, backends, APIs & web apps" },
  { id: "ml", label: "Machine Learning & AI", desc: "Data models, LLMs & computer vision" },
  { id: "security", label: "Security & Cryptography", desc: "Vulnerability analysis, auth & crypto" },
  { id: "devops", label: "DevOps & Cloud", desc: "CI/CD, Docker, Kubernetes & cloud infra" },
  { id: "mobile", label: "Mobile Apps", desc: "Android, iOS, Flutter & React Native" },
  { id: "embedded", label: "Embedded & IoT", desc: "Microcontrollers, firmware & robotics" },
  { id: "education", label: "Education & Learning", desc: "Interactive teaching tools & platforms" },
  { id: "science", label: "Science & Data Analysis", desc: "Scientific computing, bio & physics" },
  { id: "blockchain", label: "Blockchain & Web3", desc: "Smart contracts & decentralized tech" },
  { id: "os", label: "Operating Systems & Kernels", desc: "Low-level drivers, virtualization & UNIX" },
  { id: "devtools", label: "Developer Tools & Compilers", desc: "Linters, debuggers, AST & editors" },
  { id: "gaming", label: "Gaming & Computer Graphics", desc: "Game engines, shaders & 3D graphics" },
];

const EXPERIENCE_OPTIONS = [
  {
    id: "beginner",
    title: "Beginner",
    desc: "First time contributing to open source — looking for beginner-friendly issues and guidance.",
  },
  {
    id: "intermediate",
    title: "Intermediate",
    desc: "Have contributed a few PRs — comfortable with git workflow, branching, and code reviews.",
  },
  {
    id: "experienced",
    title: "Experienced",
    desc: "Regular contributor or maintainer — looking for complex architecture tasks and mentorship roles.",
  },
];

const GOAL_OPTIONS = [
  {
    id: "gsoc",
    title: "GSoC 2026 Application",
    desc: "Prepare a winning application and discover organizations with strong acceptance records.",
    icon: Award,
  },
  {
    id: "learning",
    title: "Learning & Skill Growth",
    desc: "Level up coding abilities on real-world production codebases with mentor feedback.",
    icon: BookOpen,
  },
  {
    id: "portfolio",
    title: "Building a Portfolio",
    desc: "Build verifiable proof of work and impactful merged pull requests to show employers.",
    icon: Briefcase,
  },
  {
    id: "giving_back",
    title: "Giving Back to Open Source",
    desc: "Support open source libraries you use and help communities triage issues.",
    icon: Heart,
  },
];

const HOURS_OPTIONS = [
  { id: "<5", label: "< 5 hrs/week", desc: "Light exploration" },
  { id: "5-10", label: "5–10 hrs/week", desc: "Steady progress" },
  { id: "10-20", label: "10–20 hrs/week", desc: "Dedicated preparation" },
  { id: "20+", label: "20+ hrs/week", desc: "Intensive focus" },
];

const TIMELINE_OPTIONS = [
  { id: "3_months", label: "Applying in 3 months", desc: "GSoC 2026 contributor timeline" },
  { id: "next_year", label: "Exploring for next year", desc: "Long-term preparation" },
  { id: "ongoing", label: "Flexible & Ongoing", desc: "Continuous casual contribution" },
];

const ORG_SIZE_OPTIONS = [
  {
    id: "small",
    title: "Small Friendly Projects",
    desc: "Closer mentor interaction, faster PR reviews, and a tight-knit community.",
  },
  {
    id: "large",
    title: "Large Established Foundations",
    desc: "Big names like Apache, Linux Foundation, CNCF, and Mozilla with extensive ecosystems.",
  },
  {
    id: "any",
    title: "Any / No Preference",
    desc: "Open to all verified organizations and high-impact beginner-friendly repositories.",
  },
];

const ROLE_OPTIONS = [
  { id: "code", label: "Code & Implementation", icon: Code2, desc: "Bug fixes & new features" },
  { id: "docs", label: "Documentation & Guides", icon: FileText, desc: "Tutorials, API docs & fixes" },
  { id: "testing", label: "Testing & QA", icon: TestTube2, desc: "Unit tests & CI pipeline fixes" },
  { id: "design", label: "UI / UX & Design", icon: Palette, desc: "Visual design & accessible flows" },
  { id: "translation", label: "Translation & i18n", icon: Languages, desc: "Localization into languages" },
];

export default function OnboardingModal({ open, onClose, onComplete }) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);

  // Form State
  const [contributorName, setContributorName] = useState(() => getName());
  const [selectedLanguages, setSelectedLanguages] = useState(["Python", "JavaScript"]);
  const [selectedDomains, setSelectedDomains] = useState(["web", "devtools"]);
  const [experience, setExperience] = useState("beginner");
  const [goal, setGoal] = useState("gsoc");
  const [hoursPerWeek, setHoursPerWeek] = useState("5-10");
  const [timeline, setTimeline] = useState("3_months");
  const [orgSize, setOrgSize] = useState("any");
  const [selectedRoles, setSelectedRoles] = useState(["code"]);

  if (!open) return null;

  const toggleLanguage = (lang) => {
    setSelectedLanguages((prev) =>
      prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]
    );
  };

  const toggleDomain = (domainId) => {
    setSelectedDomains((prev) =>
      prev.includes(domainId) ? prev.filter((d) => d !== domainId) : [...prev, domainId]
    );
  };

  const toggleRole = (roleId) => {
    setSelectedRoles((prev) =>
      prev.includes(roleId) ? (prev.length > 1 ? prev.filter((r) => r !== roleId) : prev) : [...prev, roleId]
    );
  };

  const handleFinish = (skip = false) => {
    setSaving(true);
    const savedName = skip ? getName() : setName(contributorName);
    const payload = skip
      ? { onboarding_completed: true }
      : {
          manual_languages: selectedLanguages,
          domains: selectedDomains,
          experience,
          goal,
          hours_per_week: hoursPerWeek,
          timeline,
          org_size: orgSize,
          roles: selectedRoles,
          onboarding_completed: true,
        };

    const savedProfile = setProfile(payload);
    if (onComplete) onComplete(savedProfile, savedName);
    setSaving(false);
    onClose();
  };

  return (
    <div className="onboarding-overlay" onClick={() => handleFinish(true)}>
      <div className="onboarding-modal" onClick={(e) => e.stopPropagation()}>
        {/* Top Header */}
        <div className="onboarding-head">
          <div className="onboarding-head-left">
            <div className="onboarding-badge-icon">
              <Sparkles size={16} />
            </div>
            <div>
              <h2 className="onboarding-title">
                Welcome to GSoC Buddy{sanitizeName(contributorName) ? `, ${getDisplayName(contributorName)}` : ""}!
              </h2>
              <p className="onboarding-subtitle">
                Personalize your contributor profile to get matched with the best beginner-friendly issues.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-onboarding-skip"
            onClick={() => handleFinish(true)}
            title="Skip onboarding for now"
          >
            Skip for now
          </button>
        </div>

        {/* Informational Note */}
        <div className="onboarding-notice">
          <Sparkles size={13} style={{ color: "var(--gsoc-yellow-active)", flexShrink: 0 }} />
          <span>
            <strong>Optional &amp; Customizable:</strong> All details can be changed anytime in your Contributor Profile, but help us deliver tailored issue and organization recommendations for you.
          </span>
        </div>

        {/* Step Progress Tracker */}
        <div className="onboarding-step-tracker">
          <div className={`step-item ${step >= 1 ? "active" : ""} ${step === 1 ? "current" : ""}`}>
            <span className="step-circle">1</span>
            <span className="step-label">Languages &amp; Domains</span>
          </div>
          <div className="step-divider" />
          <div className={`step-item ${step >= 2 ? "active" : ""} ${step === 2 ? "current" : ""}`}>
            <span className="step-circle">2</span>
            <span className="step-label">Experience &amp; Goals</span>
          </div>
          <div className="step-divider" />
          <div className={`step-item ${step >= 3 ? "active" : ""} ${step === 3 ? "current" : ""}`}>
            <span className="step-circle">3</span>
            <span className="step-label">Commitment &amp; Roles</span>
          </div>
        </div>

        {/* Modal Body: Steps */}
        <div className="onboarding-body">
          {/* ── STEP 1: Name, Languages & Domains ── */}
          {step === 1 && (
            <div className="onboarding-step-content">
              {/* Optional Contributor Name */}
              <div className="ob-question-group" style={{ marginBottom: 20 }}>
                <div className="ob-q-header">
                  <User size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">What should we call you? (Optional)</h3>
                    <p className="ob-q-desc">Saved only in this browser — never sent to any server.</p>
                  </div>
                </div>
                <input
                  type="text"
                  maxLength={50}
                  value={contributorName}
                  onChange={(e) => setContributorName(e.target.value)}
                  placeholder="Enter your name or leave blank..."
                  style={{
                    width: "100%",
                    maxWidth: 360,
                    padding: "8px 12px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--border)",
                    background: "var(--bg-card)",
                    color: "var(--text-primary)",
                    fontSize: 13,
                  }}
                />
              </div>

              {/* Question 1: Languages */}
              <div className="ob-question-group">
                <div className="ob-q-header">
                  <Code2 size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Languages you code in</h3>
                    <p className="ob-q-desc">Select all programming languages you are comfortable with or learning.</p>
                  </div>
                </div>

                <div className="ob-chips-grid">
                  {ALL_LANGUAGES.map((lang) => {
                    const isSel = selectedLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        className={`ob-chip ${isSel ? "selected" : ""}`}
                        onClick={() => toggleLanguage(lang)}
                      >
                        {isSel && <Check size={12} className="chip-check" />}
                        <span>{lang}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question 2: Domains & Interests */}
              <div className="ob-question-group" style={{ marginTop: 22 }}>
                <div className="ob-q-header">
                  <Compass size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Interests &amp; Domains</h3>
                    <p className="ob-q-desc">
                      Skills say what you can do — interests say what you will stay motivated to work on!
                    </p>
                  </div>
                </div>

                <div className="ob-domains-grid">
                  {ALL_DOMAINS.map((dom) => {
                    const isSel = selectedDomains.includes(dom.id);
                    return (
                      <div
                        key={dom.id}
                        className={`ob-domain-card ${isSel ? "selected" : ""}`}
                        onClick={() => toggleDomain(dom.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="ob-domain-top">
                          <span className="ob-domain-name">{dom.label}</span>
                          <div className={`ob-domain-checkbox ${isSel ? "checked" : ""}`}>
                            {isSel && <Check size={11} />}
                          </div>
                        </div>
                        <p className="ob-domain-desc">{dom.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 2: Experience & Primary Goal ── */}
          {step === 2 && (
            <div className="onboarding-step-content">
              {/* Question 3: Open Source Experience */}
              <div className="ob-question-group">
                <div className="ob-q-header">
                  <Users size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Your Open Source Experience</h3>
                    <p className="ob-q-desc">Helps calibrate repository difficulty signals and setup hints for you.</p>
                  </div>
                </div>

                <div className="ob-cards-list">
                  {EXPERIENCE_OPTIONS.map((opt) => {
                    const isSel = experience === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className={`ob-select-card ${isSel ? "selected" : ""}`}
                        onClick={() => setExperience(opt.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="ob-radio-dot-wrap">
                          <div className={`ob-radio-dot ${isSel ? "checked" : ""}`} />
                        </div>
                        <div className="ob-card-text">
                          <span className="ob-card-title">{opt.title}</span>
                          <p className="ob-card-desc">{opt.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Question 4: Primary Goal */}
              <div className="ob-question-group" style={{ marginTop: 22 }}>
                <div className="ob-q-header">
                  <Award size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Primary Goal</h3>
                    <p className="ob-q-desc">
                      A GSoC applicant needs orgs with a record of accepted projects, while a learner needs bite-sized beginner issues.
                    </p>
                  </div>
                </div>

                <div className="ob-goals-grid">
                  {GOAL_OPTIONS.map((g) => {
                    const isSel = goal === g.id;
                    const IconComponent = g.icon;
                    return (
                      <div
                        key={g.id}
                        className={`ob-goal-card ${isSel ? "selected" : ""}`}
                        onClick={() => setGoal(g.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="ob-goal-head">
                          <div className="ob-goal-icon-wrap">
                            <IconComponent size={16} />
                          </div>
                          <div className={`ob-radio-dot ${isSel ? "checked" : ""}`} />
                        </div>
                        <span className="ob-goal-title">{g.title}</span>
                        <p className="ob-goal-desc">{g.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 3: Commitment, Org & Role Preferences ── */}
          {step === 3 && (
            <div className="onboarding-step-content">
              {/* Question 5: Time available & Timeline */}
              <div className="ob-question-group">
                <div className="ob-q-header">
                  <Clock size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Time Commitment &amp; Timeline</h3>
                    <p className="ob-q-desc">
                      Decides whether to suggest a large multi-week project or a small first issue.
                    </p>
                  </div>
                </div>

                <div className="ob-split-row">
                  <div className="ob-sub-group">
                    <span className="ob-sub-label">Hours available per week</span>
                    <div className="ob-chips-col">
                      {HOURS_OPTIONS.map((h) => {
                        const isSel = hoursPerWeek === h.id;
                        return (
                          <button
                            key={h.id}
                            type="button"
                            className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                            onClick={() => setHoursPerWeek(h.id)}
                          >
                            <span className="sc-label">{h.label}</span>
                            <span className="sc-sub">{h.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="ob-sub-group">
                    <span className="ob-sub-label">Your target timeline</span>
                    <div className="ob-chips-col">
                      {TIMELINE_OPTIONS.map((t) => {
                        const isSel = timeline === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`ob-select-chip-row ${isSel ? "selected" : ""}`}
                            onClick={() => setTimeline(t.id)}
                          >
                            <span className="sc-label">{t.label}</span>
                            <span className="sc-sub">{t.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Question 6: Organization Size Preference */}
              <div className="ob-question-group" style={{ marginTop: 22 }}>
                <div className="ob-q-header">
                  <Building2 size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Organization Size &amp; Type Preference</h3>
                    <p className="ob-q-desc">Small friendly projects versus large established foundations.</p>
                  </div>
                </div>

                <div className="ob-cards-list">
                  {ORG_SIZE_OPTIONS.map((opt) => {
                    const isSel = orgSize === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className={`ob-select-card ${isSel ? "selected" : ""}`}
                        onClick={() => setOrgSize(opt.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="ob-radio-dot-wrap">
                          <div className={`ob-radio-dot ${isSel ? "checked" : ""}`} />
                        </div>
                        <div className="ob-card-text">
                          <span className="ob-card-title">{opt.title}</span>
                          <p className="ob-card-desc">{opt.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Question 7: Role Preference */}
              <div className="ob-question-group" style={{ marginTop: 22 }}>
                <div className="ob-q-header">
                  <Layers size={16} className="ob-q-icon" />
                  <div>
                    <h3 className="ob-q-title">Role Preferences</h3>
                    <p className="ob-q-desc">Many repositories need non-code help. Select what you would like to contribute to.</p>
                  </div>
                </div>

                <div className="ob-roles-grid">
                  {ROLE_OPTIONS.map((r) => {
                    const isSel = selectedRoles.includes(r.id);
                    const IconComponent = r.icon;
                    return (
                      <div
                        key={r.id}
                        className={`ob-role-card ${isSel ? "selected" : ""}`}
                        onClick={() => toggleRole(r.id)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="ob-role-head">
                          <IconComponent size={15} style={{ color: isSel ? "var(--gsoc-yellow-active)" : "var(--text-muted)" }} />
                          <div className={`ob-domain-checkbox ${isSel ? "checked" : ""}`}>
                            {isSel && <Check size={11} />}
                          </div>
                        </div>
                        <span className="ob-role-name">{r.label}</span>
                        <p className="ob-role-desc">{r.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="onboarding-foot">
          <div className="onboarding-foot-left">
            {step > 1 && (
              <button
                type="button"
                className="btn-onboarding-back"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={13} />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="onboarding-foot-right">
            {step < 3 ? (
              <button
                type="button"
                className="btn-onboarding-next"
                onClick={() => setStep((s) => Math.min(3, s + 1))}
              >
                <span>Next: {step === 1 ? "Goals & Experience" : "Preferences"}</span>
                <ArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-onboarding-finish"
                onClick={() => handleFinish(false)}
                disabled={saving}
              >
                <Sparkles size={14} />
                <span>{saving ? "Saving Preferences..." : "Finish & Get Matches"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

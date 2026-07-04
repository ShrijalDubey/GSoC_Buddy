import { useState, useEffect } from "react";
import { Plus, X, Save } from "lucide-react";

export default function ProfileTab({ user, flash }) {
  const [profile, setProfile] = useState({
    languages: [],
    topics: [],
    manual_languages: [],
    manual_topics: [],
    manual_files: []
  });
  
  const [newLang, setNewLang] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [newFile, setNewFile] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/user/profile")
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error("Failed to load profile");
      })
      .then((data) => setProfile(data))
      .catch((e) => console.error(e));
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manual_languages: profile.manual_languages,
          manual_topics: profile.manual_topics,
          manual_files: profile.manual_files
        })
      });
      if (res.ok) {
        flash("Profile overrides saved successfully");
      } else {
        flash("Failed to save profile overrides", "error");
      }
    } catch (e) {
      flash("Error saving profile", "error");
    } finally {
      setSaving(false);
    }
  }

  function addManual(type, value, setter) {
    if (!value.trim()) return;
    const val = value.trim();
    if (profile[type].includes(val)) return;
    setProfile(prev => ({
      ...prev,
      [type]: [...prev[type], val]
    }));
    setter("");
  }

  function removeManual(type, value) {
    setProfile(prev => ({
      ...prev,
      [type]: prev[type].filter(item => item !== value)
    }));
  }

  return (
    <div className="profile-tab panel-tab-content">
      <div className="profile-header">
        <h3 className="section-title">Developer Profile</h3>
        <p className="section-desc">Customize your preferences to personalize issue scoring and match recommendations.</p>
      </div>

      <div className="profile-section">
        <h4 className="section-subtitle">Auto-Derived Skills (GitHub)</h4>
        <div className="skills-group">
          <h5>Detected Languages</h5>
          {profile.languages.length === 0 ? <span className="empty-text">None detected</span> : (
            <div className="badge-cloud">
              {profile.languages.map(l => <span key={l} className="badge badge-derived">{l}</span>)}
            </div>
          )}
        </div>
        <div className="skills-group" style={{ marginTop: "12px" }}>
          <h5>Detected Topics & Interests</h5>
          {profile.topics.length === 0 ? <span className="empty-text">None detected</span> : (
            <div className="badge-cloud">
              {profile.topics.map(t => <span key={t} className="badge badge-derived">{t}</span>)}
            </div>
          )}
        </div>
      </div>

      <div className="profile-section" style={{ borderTop: "1px solid var(--border)", paddingTop: "16px", marginTop: "16px" }}>
        <h4 className="section-subtitle">Manual Profile Overrides</h4>

        {/* Manual Languages */}
        <div className="manual-group">
          <h5>Preferred Languages</h5>
          <div className="manual-input-row">
            <input 
              type="text" 
              placeholder="e.g. Python, Go" 
              value={newLang}
              onChange={e => setNewLang(e.target.value)}
              onKeyDown={e => e.key === "Enter" && addManual("manual_languages", newLang, setNewLang)}
            />
            <button className="btn-add-manual" onClick={() => addManual("manual_languages", newLang, setNewLang)}>
              <Plus size={14} />
            </button>
          </div>
          <div className="badge-cloud">
            {profile.manual_languages.map(l => (
              <span key={l} className="badge badge-manual">
                {l} <X size={10} className="icon-remove" onClick={() => removeManual("manual_languages", l)} />
              </span>
            ))}
          </div>
        </div>

        {/* Manual Topics */}
        <div className="manual-group" style={{ marginTop: "16px" }}>
          <h5>Interested Topics</h5>
          <div className="manual-input-row">
            <input 
              type="text" 
              placeholder="e.g. Docker, OAuth" 
              value={newTopic}
              onChange={e => setNewTopic(e.target.value)}
              onKeyDown={e => e.key === "Enter" && addManual("manual_topics", newTopic, setNewTopic)}
            />
            <button className="btn-add-manual" onClick={() => addManual("manual_topics", newTopic, setNewTopic)}>
              <Plus size={14} />
            </button>
          </div>
          <div className="badge-cloud">
            {profile.manual_topics.map(t => (
              <span key={t} className="badge badge-manual">
                {t} <X size={10} className="icon-remove" onClick={() => removeManual("manual_topics", t)} />
              </span>
            ))}
          </div>
        </div>

        {/* Preferred Files */}
        <div className="manual-group" style={{ marginTop: "16px" }}>
          <h5>Preferred Files or Folders</h5>
          <div className="manual-input-row">
            <input 
              type="text" 
              placeholder="e.g. backend/app, api" 
              value={newFile}
              onChange={e => setNewFile(e.target.value)}
              onKeyDown={e => e.key === "Enter" && addManual("manual_files", newFile, setNewFile)}
            />
            <button className="btn-add-manual" onClick={() => addManual("manual_files", newFile, setNewFile)}>
              <Plus size={14} />
            </button>
          </div>
          <div className="badge-cloud">
            {profile.manual_files.map(f => (
              <span key={f} className="badge badge-manual">
                {f} <X size={10} className="icon-remove" onClick={() => removeManual("manual_files", f)} />
              </span>
            ))}
          </div>
        </div>
      </div>

      <button className="btn-save-profile" onClick={handleSave} disabled={saving} style={{ marginTop: "24px" }}>
        <Save size={14} /> {saving ? "Saving…" : "Save Profile"}
      </button>
    </div>
  );
}

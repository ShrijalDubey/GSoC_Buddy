// Centralized localStorage module for GSoC Buddy (account-free, browser-only state).
// All reads and writes are wrapped in try/catch to handle corrupted JSON or storage quota errors.

export const STORAGE_KEYS = {
  NAME: "gsoc_buddy:v1:name",
  PROFILE: "gsoc_buddy:v1:profile",
  CLAIMS: "gsoc_buddy:v1:claims",
  PREFERENCES: "gsoc_buddy:v1:preferences",
  HISTORY: "gsoc_buddy:v1:history",
  CHECKLIST_PREFIX: "gsoc_buddy:v1:checklist:",
};

export const DEFAULT_PROFILE = {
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
  onboarding_completed: false,
};

export const DEFAULT_PREFERENCES = {
  diff: "all",
  sort: "confidence",
  rightViewMode: "overview",
  darkMode: false,
};

export function sanitizeName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, 50);
}

export function getDisplayName(name) {
  const cleaned = sanitizeName(name);
  return cleaned || "Contributor";
}

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function getName() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.NAME);
    return sanitizeName(raw || "");
  } catch {
    return "";
  }
}

export function setName(name) {
  const cleaned = sanitizeName(name);
  try {
    window.localStorage.setItem(STORAGE_KEYS.NAME, cleaned);
    return cleaned;
  } catch {
    return cleaned;
  }
}

export function getProfile() {
  const stored = readJson(STORAGE_KEYS.PROFILE, null);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return { ...DEFAULT_PROFILE };
  }
  return {
    manual_languages: Array.isArray(stored.manual_languages) ? stored.manual_languages : [],
    manual_topics: Array.isArray(stored.manual_topics) ? stored.manual_topics : [],
    manual_files: Array.isArray(stored.manual_files) ? stored.manual_files : [],
    domains: Array.isArray(stored.domains) ? stored.domains : [],
    experience: typeof stored.experience === "string" ? stored.experience : "beginner",
    goal: typeof stored.goal === "string" ? stored.goal : "gsoc",
    hours_per_week: typeof stored.hours_per_week === "string" ? stored.hours_per_week : "5-10",
    timeline: typeof stored.timeline === "string" ? stored.timeline : "3_months",
    org_size: typeof stored.org_size === "string" ? stored.org_size : "any",
    roles: Array.isArray(stored.roles) && stored.roles.length ? stored.roles : ["code"],
    onboarding_completed: Boolean(stored.onboarding_completed),
  };
}

export function setProfile(profile) {
  const next = {
    ...DEFAULT_PROFILE,
    ...(profile && typeof profile === "object" ? profile : {}),
  };
  writeJson(STORAGE_KEYS.PROFILE, next);
  return next;
}

export function getClaims() {
  const stored = readJson(STORAGE_KEYS.CLAIMS, []);
  return Array.isArray(stored) ? stored : [];
}

export function isIssueClaimed(issueId) {
  return getClaims().some((c) => c.issue_id === issueId);
}

export function addClaim(snapshot) {
  if (!snapshot || !snapshot.issue_id) return getClaims();
  const current = getClaims().filter((c) => c.issue_id !== snapshot.issue_id);
  const entry = {
    issue_id: snapshot.issue_id,
    repo_owner: snapshot.repo_owner || "",
    repo_name: snapshot.repo_name || "",
    issue_number: snapshot.issue_number || null,
    issue_title: snapshot.issue_title || "Untitled issue",
    issue_url: snapshot.issue_url || "",
    difficulty: snapshot.difficulty || "medium",
    first_pr_confidence: snapshot.first_pr_confidence ?? 0,
    claimed_at: snapshot.claimed_at || new Date().toISOString(),
  };
  const next = [entry, ...current];
  writeJson(STORAGE_KEYS.CLAIMS, next);
  return next;
}

export function removeClaim(issueId) {
  const next = getClaims().filter((c) => c.issue_id !== issueId);
  writeJson(STORAGE_KEYS.CLAIMS, next);
  return next;
}

export function getPreferences() {
  const stored = readJson(STORAGE_KEYS.PREFERENCES, null);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    return { ...DEFAULT_PREFERENCES };
  }
  return {
    diff: typeof stored.diff === "string" ? stored.diff : "all",
    sort: typeof stored.sort === "string" ? stored.sort : "confidence",
    rightViewMode: typeof stored.rightViewMode === "string" ? stored.rightViewMode : "overview",
    darkMode: Boolean(stored.darkMode),
  };
}

export function setPreferences(partial) {
  const next = {
    ...getPreferences(),
    ...(partial && typeof partial === "object" ? partial : {}),
  };
  writeJson(STORAGE_KEYS.PREFERENCES, next);
  return next;
}

export function getHistory() {
  const stored = readJson(STORAGE_KEYS.HISTORY, []);
  return Array.isArray(stored) ? stored : [];
}

export function addHistoryEntry(entry) {
  if (!entry || !entry.url) return getHistory();
  const current = getHistory().filter((h) => h.url !== entry.url);
  const next = [
    {
      url: entry.url,
      owner: entry.owner || "",
      repo: entry.repo || "",
      loaded_at: entry.loaded_at || new Date().toISOString(),
      files_count: entry.files_count ?? null,
      issues_count: entry.issues_count ?? null,
    },
    ...current,
  ].slice(0, 20);
  writeJson(STORAGE_KEYS.HISTORY, next);
  return next;
}

export function removeHistoryEntry(url) {
  const next = getHistory().filter((h) => h.url !== url);
  writeJson(STORAGE_KEYS.HISTORY, next);
  return next;
}

export function getRepoChecklist(repoId) {
  if (!repoId) return {};
  const stored = readJson(`${STORAGE_KEYS.CHECKLIST_PREFIX}${repoId}`, {});
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

export function setRepoChecklist(repoId, data) {
  if (!repoId) return;
  writeJson(`${STORAGE_KEYS.CHECKLIST_PREFIX}${repoId}`, data || {});
}

export function clearAllData() {
  try {
    const toDelete = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith("gsoc_buddy:v1:") || k === "atlo_dark_mode")) {
        toDelete.push(k);
      }
    }
    toDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export function exportLocalData() {
  return {
    version: 1,
    exported_at: new Date().toISOString(),
    name: getName(),
    profile: getProfile(),
    claims: getClaims(),
    preferences: getPreferences(),
    history: getHistory(),
  };
}

export function importLocalData(jsonString) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error("Invalid JSON file.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid backup format.");
  }

  if (typeof parsed.name === "string") setName(parsed.name);
  if (parsed.profile && typeof parsed.profile === "object") setProfile(parsed.profile);
  if (Array.isArray(parsed.claims)) writeJson(STORAGE_KEYS.CLAIMS, parsed.claims);
  if (parsed.preferences && typeof parsed.preferences === "object") setPreferences(parsed.preferences);
  if (Array.isArray(parsed.history)) writeJson(STORAGE_KEYS.HISTORY, parsed.history);

  return exportLocalData();
}

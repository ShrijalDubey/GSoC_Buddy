import test from "node:test";
import assert from "node:assert/strict";

// Minimal in-memory localStorage mock for Node test runner
const store = new Map();
globalThis.window = {
  localStorage: {
    get length() {
      return store.size;
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
  },
};

const {
  STORAGE_KEYS,
  getName,
  setName,
  getDisplayName,
  getProfile,
  setProfile,
  getClaims,
  addClaim,
  removeClaim,
  exportLocalData,
  importLocalData,
  clearAllData,
} = await import("../utils/storage.js");

test("name save, trim, max-50 limit, and fallback", () => {
  clearAllData();
  assert.equal(getDisplayName(getName()), "Contributor");
  const longName = "   " + "A".repeat(70) + "   ";
  const saved = setName(longName);
  assert.equal(saved.length, 50);
  assert.equal(getName(), "A".repeat(50));
  assert.equal(getDisplayName(saved), "A".repeat(50));
});

test("profile and claims save, edit, and clear", () => {
  clearAllData();
  const prof = setProfile({ manual_languages: ["Python", "Go"], onboarding_completed: true });
  assert.deepEqual(getProfile().manual_languages, ["Python", "Go"]);
  assert.equal(prof.onboarding_completed, true);

  addClaim({
    issue_id: 101,
    repo_owner: "pallets",
    repo_name: "click",
    issue_number: 42,
    issue_title: "Fix CLI help",
    difficulty: "easy",
  });
  assert.equal(getClaims().length, 1);
  assert.equal(getClaims()[0].repo_name, "click");

  removeClaim(101);
  assert.equal(getClaims().length, 0);
});

test("corrupted JSON falls back cleanly to defaults", () => {
  clearAllData();
  window.localStorage.setItem(STORAGE_KEYS.PROFILE, "{bad json");
  window.localStorage.setItem(STORAGE_KEYS.CLAIMS, "not-an-array");
  assert.deepEqual(getProfile().manual_languages, []);
  assert.deepEqual(getClaims(), []);
});

test("export and import backup roundtrip", () => {
  clearAllData();
  setName("Sam");
  setProfile({ manual_languages: ["Rust"] });
  const json = JSON.stringify(exportLocalData());

  clearAllData();
  assert.equal(getName(), "");

  const restored = importLocalData(json);
  assert.equal(restored.name, "Sam");
  assert.deepEqual(getProfile().manual_languages, ["Rust"]);
});

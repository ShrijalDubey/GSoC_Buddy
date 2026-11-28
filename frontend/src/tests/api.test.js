import test from "node:test";
import assert from "node:assert/strict";

const { api } = await import("../utils/api.js");

function mockResponse({ ok, status, contentType = "application/json", body }) {
  return {
    ok,
    status,
    headers: {
      get: (name) => (name.toLowerCase() === "content-type" ? contentType : null),
    },
    json: async () => body,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

test("api parses JSON responses cleanly", async () => {
  globalThis.fetch = async () => mockResponse({ ok: true, status: 200, body: { status: "ok" } });
  const data = await api("/health");
  assert.deepEqual(data, { status: "ok" });
});

test("api formats 404, 429 rate-limit, and size-limit errors clearly", async () => {
  globalThis.fetch = async () => mockResponse({ ok: false, status: 404, body: { detail: "Not found" } });
  await assert.rejects(() => api("/api/repos/999"), /not found/i);

  globalThis.fetch = async () =>
    mockResponse({ ok: false, status: 429, body: { detail: "GitHub API rate limit exceeded" } });
  await assert.rejects(() => api("/api/repos"), /github api rate limit/i);

  globalThis.fetch = async () =>
    mockResponse({ ok: false, status: 400, body: { detail: "Repository exceeds the size limit" } });
  await assert.rejects(() => api("/api/repos"), /too large|size limit/i);
});

test("api surfaces unreachable backend error cleanly", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(() => api("/health"), /Could not reach the GSoC Buddy API/i);
});

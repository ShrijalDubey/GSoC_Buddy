const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");

export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
  } catch (error) {
    throw new Error(
      `Could not reach the GSoC Buddy API. Make sure the backend is running on http://127.0.0.1:8000. ${error.message}`
    );
  }

  if (!response.ok) {
    let message = "Request failed";
    try {
      const bodyText = await response.text();
      try {
        const data = JSON.parse(bodyText);
        message = data.detail || message;
      } catch {
        message = bodyText || message;
      }
    } catch {
      // fallback if reading text fails
    }
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return response.json();
  return response.text();
}

export async function exportContext(repoId, { scope, issueId, format, share }) {
  const params = new URLSearchParams({ scope, format });
  if (share) params.set("share", "true");
  if (issueId) params.set("issue_id", issueId);
  return api(`/api/repos/${repoId}/export?${params.toString()}`);
}

export async function getCurrentUser() {
  try {
    return await api("/api/auth/me");
  } catch (e) {
    return null;
  }
}

export async function doMockLogin() {
  return api("/api/auth/mock-login", { method: "POST" });
}

export async function doLogout() {
  return api("/api/auth/logout", { method: "POST" });
}

const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

export async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });

  if (!response.ok) {
    let message = "Request failed";
    try {
      const data = await response.json();
      message = data.detail || message;
    } catch {
      message = await response.text();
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

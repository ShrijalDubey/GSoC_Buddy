const API_BASE = (import.meta.env?.VITE_API_BASE || "").replace(/\/$/, "");

function formatApiError(status, rawMessage) {
  const msg = typeof rawMessage === "string" ? rawMessage : JSON.stringify(rawMessage);
  const lower = msg.toLowerCase();

  if (status === 429) {
    if (lower.includes("github") || lower.includes("rate limit")) {
      return "GitHub API rate limit reached. Please wait a bit and try again.";
    }
    return msg || "Demo rate limit reached. Please wait a minute before trying again.";
  }
  if (status === 404 || lower.includes("not found")) {
    return "Repository or resource not found. Double-check the GitHub URL.";
  }
  if (lower.includes("size limit") || lower.includes("too large") || lower.includes("max allowed")) {
    return msg || "Repository is too large for the public demo limit.";
  }
  return msg || "Request failed";
}

export async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
  } catch (error) {
    throw new Error(
      `Could not reach the GSoC Buddy API. Make sure the backend is running. ${error.message}`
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
    throw new Error(formatApiError(response.status, message));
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

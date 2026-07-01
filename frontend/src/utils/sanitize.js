const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPE_MAP[char] || char);
}

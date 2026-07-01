import { escapeText } from "./sanitize";

export function SafeText({ value, className }) {
  return <span className={className}>{escapeText(value)}</span>;
}

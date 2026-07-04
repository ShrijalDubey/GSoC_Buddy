export const fmtHours = (h) => (h == null ? "—" : h < 24 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);

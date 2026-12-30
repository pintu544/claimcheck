export const SOURCE_MAX_LENGTH = 2000;

function isPrivateHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h.includes(":") && (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80") || h.startsWith("::ffff:"))) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127);
}

export function parseSourceUrl(value, { allowPrivate = false } = {}) {
  if (typeof value !== "string" || value.length > SOURCE_MAX_LENGTH) return null;
  const parsed = URL.parse(value.trim());
  return parsed && ["http:", "https:"].includes(parsed.protocol)
    && !parsed.username && !parsed.password && (allowPrivate || !isPrivateHost(parsed.hostname)) ? parsed : null;
}

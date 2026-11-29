export const SOURCE_MAX_LENGTH = 2000;

export function parseSourceUrl(value) {
  if (typeof value !== "string" || value.length > SOURCE_MAX_LENGTH) return null;
  const parsed = URL.parse(value.trim());
  return parsed && ["http:", "https:"].includes(parsed.protocol)
    && !parsed.username && !parsed.password ? parsed : null;
}

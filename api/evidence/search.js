// ClaimCheck-funded evidence search (Exa), used only when the visitor has
// no Otari key configured. Returns the same receipt shape as Otari search.
import { EXA_BASE, fundedGate, readJsonBody, sendJson, sendText } from "../_funded.js";

export default async function handler(req, res) {
  if (!fundedGate(req, res, "search", 40)) return;
  if (req.method !== "POST") return sendText(req, res, 405, "POST only.");
  const key = process.env.EXA_API_KEY;
  if (!key) return sendText(req, res, 503, "Funded evidence search is not configured.");
  const body = await readJsonBody(req, 16 * 1024);
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 500) return sendText(req, res, 400, "Enter a search query of 1-500 characters.");

  let upstream;
  try {
    upstream = await fetch(`${EXA_BASE}/search`, {
      method: "POST",
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ query, numResults: 5, contents: { highlights: true } }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    return sendText(req, res, 502, "Funded evidence search could not be reached.");
  }
  if (!upstream.ok) return sendText(req, res, 502, `Funded evidence search failed (HTTP ${upstream.status}).`);
  const payload = await upstream.json().catch(() => null);
  const results = (Array.isArray(payload?.results) ? payload.results : [])
    .slice(0, 5)
    .map((hit) => ({
      title: String(hit?.title || "").slice(0, 500),
      url: String(hit?.url || ""),
      snippet: String((Array.isArray(hit?.highlights) ? hit.highlights.join(" ") : hit?.highlights) || hit?.text || "").slice(0, 800),
    }))
    .filter((hit) => hit.title && hit.url && hit.snippet);
  return sendJson(req, res, 200, { results, source: "exa" });
}

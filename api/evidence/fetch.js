// ClaimCheck-funded source retrieval (Exa contents), used when the visitor
// has no Otari key and the page cannot be read directly from the browser.
import { EXA_BASE, fundedGate, readJsonBody, sendJson, sendText } from "../_funded.js";

export default async function handler(req, res) {
  if (!fundedGate(req, res, "fetch", 40)) return;
  if (req.method !== "POST") return sendText(req, res, 405, "POST only.");
  const key = process.env.EXA_API_KEY;
  if (!key) return sendText(req, res, 503, "Funded source retrieval is not configured.");
  const body = await readJsonBody(req, 16 * 1024);
  let url;
  try {
    url = new URL(String(body?.url || ""));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
  } catch {
    return sendText(req, res, 400, "Use an absolute HTTP or HTTPS source URL without credentials.");
  }

  let upstream;
  try {
    upstream = await fetch(`${EXA_BASE}/contents`, {
      method: "POST",
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ urls: [url.href], text: { maxCharacters: 8000 } }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    return sendText(req, res, 502, "Funded source retrieval could not be reached.");
  }
  if (!upstream.ok) return sendText(req, res, 502, `Funded source retrieval failed (HTTP ${upstream.status}).`);
  const payload = await upstream.json().catch(() => null);
  const hit = (Array.isArray(payload?.results) ? payload.results : [])[0];
  const text = String(hit?.text || "").replace(/\s+/g, " ").trim().slice(0, 8000);
  if (!text) return sendText(req, res, 404, "No readable text was returned for that source.");
  return sendJson(req, res, 200, {
    url: String(hit?.url || url.href),
    title: String(hit?.title || "").slice(0, 500),
    text,
    source: "exa",
  });
}

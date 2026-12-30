// ClaimCheck-funded ("zero-key judge") server helpers.
//
// The browser runtime points at /byok/v1 as a publisher-funded router
// (agent-manifest.json llm_router.publisher_funded). Inference is paid by
// ClaimCheck through Nebius Token Factory; evidence search/fetch fall back
// to Exa. Keys live only in Vercel env vars (NEBIUS_API_KEY, EXA_API_KEY),
// set from Doppler. They are never sent to the browser.
//
// Guardrails so the funded allowance lasts through judging: allowlisted
// origins only, per-IP hourly caps, allowlisted model mapping, bounded
// request size and output tokens. Rate state is in-memory per function
// instance — a friction cap, not a hard global budget.

export const NEBIUS_BASE = "https://api.tokenfactory.nebius.com/v1";
export const EXA_BASE = "https://api.exa.ai";

// The network declares Otari-style model names (claimcheck.hocon). On the
// funded route each maps to a distinct Nebius model, so the three checkers
// still run three different models. Verified tool-calling 27 Dec 2026.
export const MODEL_MAP = {
  "alibaba/qwen3.8-flash": "Qwen/Qwen3-30B-A3B-Instruct-2507",
  "deepseek/deepseek-v4-flash": "deepseek-ai/DeepSeek-V4.1-Flash-1017-fast",
  "amazon/nova-lite": "zai-org/GLM-5.3-Flash",
};
export const FUNDED_MODELS = [...new Set(Object.values(MODEL_MAP))];

export const ALLOWED_ORIGINS = new Set([
  "https://getclaimcheck.tech",
  "https://www.getclaimcheck.tech",
  "https://claimcheck-demo-peer.vercel.app",
  "http://127.0.0.1:8080",
  "http://localhost:8080",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
]);

export function mapModel(requested) {
  const name = String(requested || "").trim();
  if (Object.hasOwn(MODEL_MAP, name)) return MODEL_MAP[name];
  if (FUNDED_MODELS.includes(name)) return name;
  return null;
}

export function originAllowed(req) {
  const origin = req.headers?.origin || "";
  if (origin) return ALLOWED_ORIGINS.has(origin);
  const referer = req.headers?.referer || "";
  try { return ALLOWED_ORIGINS.has(new URL(referer).origin); } catch { return false; }
}

export function corsHeaders(req) {
  const origin = req.headers?.origin || "";
  if (!ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Expose-Headers": "X-Nsdeploy-LLM-Route",
    Vary: "Origin",
  };
}

const buckets = new Map();
export function rateLimited(req, kind, limit, windowMs = 60 * 60 * 1000, now = Date.now()) {
  const ip = String(req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
    .split(",")[0].trim();
  const key = `${kind}:${ip}`;
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) { buckets.set(key, hits); return true; }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear();
  return false;
}

export function sendText(req, res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders(req) });
  res.end(text);
}

export function sendJson(req, res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", ...corsHeaders(req) });
  res.end(JSON.stringify(body));
}

export async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return null; }
}

// Build the exact Nebius chat body from a runtime request, or return
// {error} with a visitor-readable refusal. Nothing else is forwarded.
export function sanitizeChatBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Invalid request." };
  const model = mapModel(body.model);
  if (!model) {
    return { error: "ClaimCheck's funded route serves only its three checker models. Connect your own key in AI model settings to use another model." };
  }
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 60) {
    return { error: "Invalid request." };
  }
  if (JSON.stringify(body.messages).length > 180_000) {
    return { error: "This conversation is too long for ClaimCheck's funded route. Start a new chat, or connect your own key." };
  }
  const out = {
    model,
    messages: body.messages,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 1200,
    // The runtime gives each message 90 seconds for the whole agent chain;
    // reasoning traces are the main latency cost, so keep them off/low.
    chat_template_kwargs: { enable_thinking: false },
    reasoning_effort: "low",
  };
  if (Array.isArray(body.tools) && body.tools.length && body.tools.length <= 24) {
    out.tools = body.tools;
    out.tool_choice = "auto";
  }
  if (Number.isFinite(body.temperature)) {
    out.temperature = Math.min(1, Math.max(0, body.temperature));
  }
  return { body: out };
}

export function fundedGate(req, res, kind, limit) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return false;
  }
  if (!originAllowed(req)) {
    sendText(req, res, 403, "ClaimCheck's funded route is available only from getclaimcheck.tech. Open the site to run a check, or connect your own key.");
    return false;
  }
  if (rateLimited(req, kind, limit)) {
    sendText(req, res, 429, "ClaimCheck's funded allowance for this hour is used up. Wait a little, or connect your own key in AI model settings.");
    return false;
  }
  return true;
}

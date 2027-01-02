import { loadTabByokSetup } from "./runtime/byok.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { SOURCE_MAX_LENGTH, parseSourceUrl } from "./js/source-url.js";

function inputSchema(properties = {}, required = []) {
  return { type: "object", additionalProperties: false, properties, required };
}

function text(maxLength, description) {
  return { type: "string", minLength: 1, maxLength, description };
}

const refusal = (reason) => ({ ok: false, reason });

function validArgument(args, key, maxLength) {
  return args && typeof args === "object" && !Array.isArray(args)
    && Object.keys(args).length === 1 && typeof args[key] === "string"
    && args[key].trim() && args[key].length <= maxLength;
}

function compactExcerpt(value, limit) {
  return value.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, limit).toWellFormed();
}

function requestFailure(error, signal) {
  if (signal.aborted) return "request timed out or was cancelled";
  if (error instanceof SyntaxError) return "response was not valid JSON";
  if (/^HTTP \d+$/.test(error?.message || "")) return error.message;
  return "network request failed";
}

// ClaimCheck-funded evidence route (server-side Exa), the default for every
// check: judges can run a full check with no key at all, and a saved Otari
// profile (whose balance may be $0) never overrides it. Only an explicit
// "Save and start" opt-in in AI model settings uses the visitor's provider. The
// funded endpoint lives on the ClaimCheck origin; local pages call the
// production endpoint, whose CORS allowlist includes loopback dev origins.
// Returns null outside a browser (tests, headless) so callers refuse honestly.
function fundedEvidenceUrl(path) {
  if (typeof location === "undefined") return null;
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(location.hostname);
  const base = local || location.hostname.endsWith("vercel.app")
    ? "https://getclaimcheck.tech"
    : location.origin;
  return `${base}/api/evidence/${path}`;
}

async function fundedEvidence(path, body, signal) {
  const url = fundedEvidenceUrl(path);
  if (!url) return null;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
      credentials: "omit",
    });
    if (!response.ok) {
      // Surface the funded route's own visitor-readable refusal (hourly
      // cap, busy, unavailable) instead of a generic "add your key".
      const text = (await response.text().catch(() => "")).trim().slice(0, 300);
      return { fundedError: text && !text.startsWith("<") ? text
        : `ClaimCheck's funded evidence route failed (HTTP ${response.status}).` };
    }
    return await response.json();
  } catch {
    return null;
  }
}

function shapeSearchResults(payload, source) {
  if (!Array.isArray(payload?.results)) return null;
  const results = payload.results.slice(0, 5)
    .filter((hit) => parseSourceUrl(hit?.url) && typeof hit.title === "string"
      && compactExcerpt(hit.title, 500) && typeof hit.snippet === "string"
      && compactExcerpt(hit.snippet, 1500) && parseSourceUrl(hit.url).href.length <= SOURCE_MAX_LENGTH)
    .map(({ title, url, snippet }) => ({ title: compactExcerpt(title, 500), url: parseSourceUrl(url).href, snippet: compactExcerpt(snippet, 1500) }));
  if (payload.results.length && !results.length) return refusal("Search returned no usable source excerpts.");
  return {
    ok: true, results, usage: null, source, retrieved_at: new Date().toISOString(),
    ...(results.length ? {} : { note: "No evidence found." }),
  };
}

async function searchEvidence(args, { signal: actionSignal } = {}) {
  if (!validArgument(args, "query", 500)) return refusal("Enter a search query of 1–500 characters.");
  let setup;
  try {
    setup = loadTabByokSetup();
  } catch {
    return refusal("AI model settings are unavailable in this browser context. Open ClaimCheck directly to search.");
  }
  const key = setup.key?.trim();
  // Funded search is the default: no key, a merely saved/connected profile
  // (not an explicit opt-in), or an inference-only provider with no search
  // endpoint (Nebius Token Factory, or a key with no router).
  const inferenceOnly = key && !key.startsWith(OtariConnect.KEY_PREFIX)
    && (!setup.router || /tokenfactory\.nebius\.com/.test(setup.router));
  if (!setup.explicit || !key || key === "demo" || inferenceOnly) {
    const payload = await fundedEvidence("search", { query: args.query.trim() }, requestSignal(actionSignal));
    const shaped = payload && shapeSearchResults(payload, "exa (ClaimCheck-funded)");
    if (shaped) return shaped;
    if (payload?.fundedError) return refusal(payload.fundedError);
    return refusal("No AI provider key is configured, and ClaimCheck's funded evidence search is unavailable right now. Open AI model settings and add your key — it stays in this browser.");
  }
  const configuredRouter = setup.router || OtariConnect.routerFor(key);
  const router = parseSourceUrl(configuredRouter, { allowPrivate: true }); // user-configured BYOK router may be local; evidence sources may not
  if (!router || router.search || router.hash) return refusal("The configured AI provider URL is invalid.");
  if (!key.startsWith(OtariConnect.KEY_PREFIX) && !setup.router) {
    return refusal("Set a router in AI model settings before searching with this key.");
  }
  if (key.startsWith(OtariConnect.KEY_PREFIX) && router.href.replace(/\/$/, "") !== OtariConnect.routerFor(key)) {
    return refusal("The configured router does not match this Otari key’s region.");
  }

  const signal = requestSignal(actionSignal);
  let payload;
  try {
    const response = await fetch(router.href.replace(/\/$/, "") + "/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: args.query.trim(), max_results: 5 }),
      signal,
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    payload = await response.json();
  } catch (error) {
    // An opted-in provider can still refuse (e.g. HTTP 402, $0 balance):
    // fall back to the funded search instead of failing the check.
    const funded = await fundedEvidence("search", { query: args.query.trim() }, requestSignal(actionSignal));
    const shapedFunded = funded && shapeSearchResults(funded, "exa (ClaimCheck-funded)");
    if (shapedFunded) return shapedFunded;
    if (funded?.fundedError) return refusal(funded.fundedError);
    return refusal(`Search failed: ${requestFailure(error, signal)}.`);
  }
  const shaped = shapeSearchResults(payload,
    [OtariConnect.ROUTER, OtariConnect.EU_ROUTER].includes(router.href.replace(/\/$/, ""))
      ? "otari" : router.host);
  return shaped || refusal("Search returned an invalid results list.");
}

function requestSignal(actionSignal) {
  const timeout = AbortSignal.timeout(30_000);
  return actionSignal ? AbortSignal.any([timeout, actionSignal]) : timeout;
}

async function fetchEvidence(args, { signal: actionSignal } = {}) {
  const url = validArgument(args, "url", SOURCE_MAX_LENGTH) && parseSourceUrl(args.url);
  if (!url) return refusal("Use an absolute HTTP or HTTPS source URL without credentials.");
  if (typeof DOMParser !== "function") throw new Error("Source retrieval requires DOMParser.");
  const fail = (reason) => refusal(`Could not read ${url.host}: ${reason}. The page may not allow cross-origin reads.`);
  const signal = requestSignal(actionSignal);
  let setup = null;
  try { setup = loadTabByokSetup(); } catch {}
  // Funded retrieval is the default; only an explicit opt-in tries the
  // visitor's Otari fetch first (funded stays the fallback either way).
  if (setup?.explicit && setup?.key?.startsWith(OtariConnect.KEY_PREFIX)) {
    const router = (setup.router || OtariConnect.routerFor(setup.key)).replace(/\/$/, "");
    try {
      const r = await fetch(router + "/fetch", { method: "POST", headers: { Authorization: `Bearer ${setup.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ url: url.href }), signal, credentials: "omit", redirect: "error" });
      if (r.ok) {
        const payload = await r.json();
        const text = String(payload?.text || payload?.content || payload?.markdown || "").replace(/\s+/g, " ").trim();
        if (text) return { ok: true, url: url.href, title: String(payload?.title || "").slice(0, 500), text: text.slice(0, 8000), retrieved_at: new Date().toISOString(), usage: null, source: "otari" };
      }
    } catch {}
  }
  // Funded retrieval (Exa contents): the default source read, and the
  // fallback when an opted-in provider or a direct browser read fails.
  const fundedFetch = async () => {
    const payload = await fundedEvidence("fetch", { url: url.href }, requestSignal(actionSignal));
    const text = String(payload?.text || "").replace(/\s+/g, " ").trim().slice(0, 8000);
    if (!text || !parseSourceUrl(payload?.url || url.href)) return null;
    return {
      ok: true, url: parseSourceUrl(payload.url || url.href).href,
      title: String(payload.title || "").slice(0, 500), text,
      retrieved_at: new Date().toISOString(), usage: null, source: "exa (ClaimCheck-funded)",
    };
  };
  if (!setup?.explicit) {
    const funded = await fundedFetch();
    if (funded) return funded;
  }
  let response;
  let html;
  try {
    response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) return (await fundedFetch()) || fail(`HTTP ${response.status}`);
    // Bounded read: never buffer an unbounded body before truncating.
    const reader = response.body?.getReader();
    if (reader) {
      const chunks = []; let total = 0; const cap = 512 * 1024;
      for (;;) { const { done, value } = await reader.read(); if (done) break;
        total += value.byteLength; if (total > cap) { await reader.cancel(); return fail("source page too large"); }
        chunks.push(value); }
      html = new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
    } else html = await response.text();
  } catch (error) {
    return (await fundedFetch()) || fail(requestFailure(error, signal));
  }
  const finalUrl = parseSourceUrl(response.url || url.href);
  if (!finalUrl) return fail("the final URL was invalid");
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style").forEach((node) => node.remove());
  const body = doc.body.textContent.replace(/\s+/g, " ").trim();
  return {
    ok: true, url: finalUrl.href, title: doc.title.trim().slice(0, 500),
    text: body.slice(0, 8000), retrieved_at: new Date().toISOString(), usage: null,
    ...(body.length > 8000 ? { note: "Text truncated to 8000 characters." } : {}),
  };
}

export function registerEvidenceActions(actions, sharing = {}) {
  actions.register({
    name: "otari_search",
    description: "Search the web for retrieved source excerpts: ClaimCheck's funded search by default; the visitor's Otari gateway only after an explicit opt-in in AI model settings.",
    effect: "read",
    ...sharing,
    inputSchema: inputSchema({ query: text(500, "Evidence search query.") }, ["query"]),
    execute: searchEvidence,
  });
  actions.register({
    name: "otari_fetch",
    description: "Read the text and retrieval time of a source URL when the page allows browser access.",
    effect: "read",
    ...sharing,
    inputSchema: inputSchema({ url: text(SOURCE_MAX_LENGTH, "Source URL to retrieve.") }, ["url"]),
    execute: fetchEvidence,
  });
}

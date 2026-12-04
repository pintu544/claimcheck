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
  return "network request failed";
}

async function searchEvidence(args, { signal: actionSignal, profileSetup } = {}) {
  if (!validArgument(args, "query", 500)) return refusal("Enter a search query of 1–500 characters.");
  let setup = profileSetup?.key ? profileSetup : null;
  try {
    setup = setup || loadTabByokSetup();
  } catch {
    return refusal("AI model settings are unavailable in this browser context. Open ClaimCheck directly to search.");
  }
  const key = setup.key?.trim();
  if (!key || key === "demo") {
    return refusal("No AI provider key is configured. Open AI model settings and add your key — it stays in this browser.");
  }
  const configuredRouter = setup.router || OtariConnect.routerFor(key);
  const router = parseSourceUrl(configuredRouter);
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
    if (!response.ok) return refusal(`Search failed (HTTP ${response.status}).`);
    payload = await response.json();
  } catch (error) {
    return refusal(`Search failed: ${requestFailure(error, signal)}.`);
  }
  if (!Array.isArray(payload?.results)) return refusal("Search returned an invalid results list.");
  const results = payload.results.slice(0, 5)
    .filter((hit) => parseSourceUrl(hit?.url) && typeof hit.title === "string"
      && compactExcerpt(hit.title, 500) && typeof hit.snippet === "string"
      && compactExcerpt(hit.snippet, 1500) && parseSourceUrl(hit.url).href.length <= SOURCE_MAX_LENGTH)
    .map(({ title, url, snippet }) => ({ title: compactExcerpt(title, 500), url: parseSourceUrl(url).href, snippet: compactExcerpt(snippet, 1500) }));
  if (payload.results.length && !results.length) return refusal("Search returned no usable source excerpts.");
  return {
    ok: true, results, usage: null, source: [OtariConnect.ROUTER, OtariConnect.EU_ROUTER].includes(router.href.replace(/\/$/, ""))
      ? "otari" : router.host, retrieved_at: new Date().toISOString(),
    ...(results.length ? {} : { note: "No evidence found." }),
  };
}

function requestSignal(actionSignal) {
  const timeout = AbortSignal.timeout(30_000);
  return actionSignal ? AbortSignal.any([timeout, actionSignal]) : timeout;
}

async function fetchEvidence(args, { signal: actionSignal, profileSetup } = {}) {
  const url = validArgument(args, "url", SOURCE_MAX_LENGTH) && parseSourceUrl(args.url);
  if (!url) return refusal("Use an absolute HTTP or HTTPS source URL without credentials.");
  if (typeof DOMParser !== "function") throw new Error("Source retrieval requires DOMParser.");
  const fail = (reason) => refusal(`Could not read ${url.host}: ${reason}. The page may not allow cross-origin reads.`);
  const signal = requestSignal(actionSignal);
  let setup = profileSetup?.key ? profileSetup : null;
  try { setup = setup || loadTabByokSetup(); } catch {}
  if (setup?.key?.startsWith(OtariConnect.KEY_PREFIX)) {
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
  let response;
  let html;
  try {
    response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) return fail(`HTTP ${response.status}`);
    html = await response.text();
  } catch (error) {
    return fail(requestFailure(error, signal));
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
    description: "Search the web via the configured Otari gateway for retrieved source excerpts.",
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

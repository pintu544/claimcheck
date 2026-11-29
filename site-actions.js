import { loadTabByokSetup } from "./runtime/byok.js";
import { OtariConnect } from "./runtime/otari-connect.js";
import { App, CLAIM_MAX_LENGTH, SOURCE_MAX_LENGTH, parseSourceUrl } from "./js/app.js";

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
  if (error instanceof TypeError) return "network request failed";
  throw error;
}

async function searchEvidence(args, { signal: actionSignal } = {}) {
  if (!validArgument(args, "query", 500)) return refusal("Enter a search query of 1–500 characters.");
  const setup = loadTabByokSetup();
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

async function fetchEvidence(args, { signal: actionSignal } = {}) {
  const url = validArgument(args, "url", SOURCE_MAX_LENGTH) && parseSourceUrl(args.url);
  if (!url) return refusal("Use an absolute HTTP or HTTPS source URL without credentials.");
  if (typeof DOMParser !== "function") throw new Error("Source retrieval requires DOMParser.");
  const fail = (reason) => refusal(`Could not read ${url.host}: ${reason}. The page may not allow cross-origin reads.`);
  const signal = requestSignal(actionSignal);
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

function activeFrontAgent(spans, tool) {
  const active = [...(spans?.values() || [])].filter((span) =>
    span.kind === "tool" && span.tool === tool && span.status === "running");
  const parent = active.length === 1 && spans.get(active[0].parent);
  return parent?.isTopFrontMan && parent.network === "claimcheck" ? parent : null;
}

const fallbackClaimIds = new Map();

function checkerUsage() {
  // Read the runtime's existing usage metadata only from this front agent's turn.
  const spans = globalThis.__nsweb?.trace?.spans;
  const front = activeFrontAgent(spans, "website_get_checker_usage");
  for (const id of fallbackClaimIds.keys()) {
    if (!spans?.has(id)) fallbackClaimIds.delete(id);
  }
  if (!front) {
    return refusal("Measured checker usage is unavailable outside the active ClaimCheck turn.");
  }
  const turn = [...spans.values()];
  const delegations = new Set(turn.filter((span) => span.kind === "tool" && span.parent === front.id)
    .map((span) => span.id));
  const assessments = {};
  for (const checker of ["a", "b", "c"]) {
    const agents = turn.filter((span) => span.kind === "agent" && span.agent === `checker_${checker}`
      && delegations.has(span.parent));
    if (agents.length !== 1 || agents[0].status !== "ok") {
      return refusal(`Measured usage is unavailable for checker ${checker}.`);
    }
    const calls = turn.filter((span) => span.kind === "model_call" && span.parent === agents[0].id);
    const model = calls[0]?.model;
    const tokens = { prompt: 0, completion: 0, total: 0 };
    if (!model || calls.some((call) => call.status !== "ok" || call.model !== model)) {
      return refusal(`Measured usage is unavailable for checker ${checker}.`);
    }
    for (const { usage } of calls) {
      const prompt = usage?.input_tokens ?? usage?.prompt_tokens;
      const completion = usage?.output_tokens ?? usage?.completion_tokens;
      if (![prompt, completion].every((value) => Number.isSafeInteger(value) && value >= 0)) {
        return refusal(`The provider did not report complete token counts for checker ${checker}.`);
      }
      tokens.prompt += prompt;
      tokens.completion += completion;
      tokens.total += prompt + completion;
    }
    assessments[checker] = { model, tokens };
  }
  // A check started from chat with an empty form still needs a briefing ID.
  let claim_id = App.page.getState().claim?.claim_id;
  if (claim_id == null) {
    if (!fallbackClaimIds.has(front.id)) fallbackClaimIds.set(front.id, crypto.randomUUID());
    claim_id = fallbackClaimIds.get(front.id);
  }
  return { ok: true, assessments, claim_id, generated_at: new Date().toISOString() };
}

export function registerActions(actions) {
  actions.register({
    name: "get_claimcheck_state",
    description: "Read the current claim, briefing, today’s date and page capabilities before answering. Read again in each turn that needs state.",
    effect: "read",
    inputSchema: inputSchema(),
    execute(args) {
      if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length) {
        return { ok: false, reason: "This action takes no arguments." };
      }
      return App.page.getState();
    },
  });
  actions.register({
    name: "submit_claim",
    description: "Fill the visible form only when the visitor asks. Clear undoes the change.",
    effect: "write",
    inputSchema: inputSchema({
      claim: text(CLAIM_MAX_LENGTH, "Claim text or URL supplied by the visitor."),
      source_url: text(SOURCE_MAX_LENGTH, "Optional HTTP or HTTPS source URL supplied by the visitor."),
    }, ["claim"]),
    execute(args) {
      if (!activeFrontAgent(globalThis.__nsweb?.trace?.spans, "website_submit_claim")) {
        return refusal("Only the front agent may submit a claim.");
      }
      if (!args || typeof args !== "object" || Array.isArray(args)
          || Object.keys(args).some((key) => key !== "claim" && key !== "source_url")) {
        return { ok: false, reason: "Provide a claim and, optionally, a source URL." };
      }
      return App.page.submitClaim(args);
    },
  });
  actions.register({
    name: "otari_search",
    description: "Search the web via the configured Otari gateway for retrieved source excerpts.",
    effect: "read",
    inputSchema: inputSchema({ query: text(500, "Evidence search query.") }, ["query"]),
    execute: searchEvidence,
  });
  actions.register({
    name: "otari_fetch",
    description: "Read the text and retrieval time of a source URL when the page allows browser access.",
    effect: "read",
    inputSchema: inputSchema({ url: text(2000, "Source URL to retrieve.") }, ["url"]),
    execute: fetchEvidence,
  });
  actions.register({
    name: "get_checker_usage",
    description: "Front agent only: after the three checkers finish, read the active turn's measured tokens, model names, claim ID and timestamp.",
    effect: "read",
    inputSchema: inputSchema(),
    execute: checkerUsage,
  });
  actions.register({
    name: "set_briefing",
    description: "Front agent only: publish the cross-examiner's briefing to the current tab. Clear undoes it.",
    effect: "write",
    inputSchema: inputSchema({
      briefing: text(18000, "The complete briefing serialized as a JSON object string."),
    }, ["briefing"]),
    execute(args) {
      if (!activeFrontAgent(globalThis.__nsweb?.trace?.spans, "website_set_briefing")) {
        return refusal("Only the front agent may publish a briefing.");
      }
      if (!validArgument(args, "briefing", 18000)) return refusal("Provide the briefing as JSON.");
      let briefing;
      try {
        briefing = JSON.parse(args.briefing);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return refusal("Provide a valid JSON briefing.");
      }
      const { claim } = App.page.getState();
      if (claim && briefing?.claim_id !== claim.claim_id) {
        return refusal("The briefing claim ID does not match the saved claim.");
      }
      return App.page.setBriefing(briefing);
    },
  });
}

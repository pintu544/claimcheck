import { App, CLAIM_MAX_LENGTH, SOURCE_MAX_LENGTH } from "./js/app.js";

function inputSchema(properties = {}, required = []) {
  return { type: "object", additionalProperties: false, properties, required };
}

function text(maxLength, description) {
  return { type: "string", minLength: 1, maxLength, description };
}

function unavailable() {
  return { ok: false, reason: "Otari gateway wiring lands in Slice 2 (T-2.1) — no live check runs yet." };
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
    description: "Fill the visible form only when the visitor asks. Clear undoes the change. Live checks are unavailable.",
    effect: "write",
    inputSchema: inputSchema({
      claim: text(CLAIM_MAX_LENGTH, "Claim text or URL supplied by the visitor."),
      source_url: text(SOURCE_MAX_LENGTH, "Optional HTTP or HTTPS source URL supplied by the visitor."),
    }, ["claim"]),
    execute(args) {
      if (!args || typeof args !== "object" || Array.isArray(args)
          || Object.keys(args).some((key) => key !== "claim" && key !== "source_url")) {
        return { ok: false, reason: "Provide a claim and, optionally, a source URL." };
      }
      return App.page.submitClaim(args);
    },
  });
  actions.register({
    name: "otari_search",
    description: "Return the current availability of evidence search. Slice 1 performs no search.",
    effect: "read",
    inputSchema: inputSchema({ query: text(500, "Evidence search query.") }, ["query"]),
    execute: unavailable,
  });
  actions.register({
    name: "otari_fetch",
    description: "Return the current availability of source retrieval. Slice 1 retrieves no source.",
    effect: "read",
    inputSchema: inputSchema({ url: text(2000, "Source URL to retrieve.") }, ["url"]),
    execute: unavailable,
  });
}

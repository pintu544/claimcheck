import { registerEvidenceActions } from "./evidence-actions.js";
import { App, CLAIM_MAX_LENGTH, SOURCE_MAX_LENGTH } from "./js/app.js";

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
    // Attribute the model that actually answered (respModel), not the
    // declared name: the funded route maps declared names to Nebius models.
    const modelOf = (call) => call.respModel || call.model;
    const model = calls[0] && modelOf(calls[0]);
    const tokens = { prompt: 0, completion: 0, total: 0 };
    if (!model || calls.some((call) => call.status !== "ok" || modelOf(call) !== model)) {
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
  registerEvidenceActions(actions);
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
      // App.page.setBriefing normalizes derived fields (outcome, citations,
      // token totals) and stamps the saved claim's id/text, so LLM shape
      // drift cannot block publishing a substantively complete briefing.
      return App.page.setBriefing(briefing);
    },
  });
}

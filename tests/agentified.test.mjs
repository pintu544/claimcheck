// Checks that the agentified site's network, manifest and actions work together.
// Run: node --test "<site>/tests/*.test.mjs"   (Node 22 does not accept a bare folder.)
// These tests use the real runtime and the real page code, with a scripted model.
// They do not call an LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createServer } from "node:http";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubElement } from "./stub_element.mjs";
import { StubDocument } from "./stub_document.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "claimcheck";
const READ_ACTION = "get_claimcheck_state";
const BASE = "http://127.0.0.1:8080";
const CALL_BUDGET = 16000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, `${BASE}/`);
globalThis.sessionStorage = undefined;
globalThis.DOMParser = undefined;
globalThis.__nsweb = undefined;
const { App } = await import("../js/app.js");
const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");

class AgentifiedSiteTest {
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return {
      config: config,
      manifest: manifest,
      network: new AgentNetwork(config, NETWORK_NAME),
    };
  }

  /**
   * Return the scope the site's actions are registered under.
   *
   * :return: The base and network name.
   */
  static scope() {
    return {
      base: BASE,
      network: NETWORK_NAME,
    };
  }

  /**
   * Create a registry with the site's actions registered.
   *
   * :return: The action registry, once every action is registered.
   */
  static async registry() {
    const registry = new ActionRegistry();
    // An actions module may register after an await, as content-actions.js does.
    await registerActions({
      register: registry.register.bind(registry, AgentifiedSiteTest.scope()),
    });
    return registry;
  }

  /**
   * Build the runner context the engine would pass to runAgent.
   *
   * :param loaded: The result of load().
   * :param registry: The action registry.
   * :param model: The scripted model.
   * :param confirm: The confirmation callback, or undefined to leave it out.
   * :return: The runner context.
   */
  static context(loaded, registry, model, confirm) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: confirm,
    };
  }

  static async testReadActionRunsAsTool(t) {
    const loaded = await AgentifiedSiteTest.load();
    const registry = await AgentifiedSiteTest.registry();
    const before = document.snapshot();
    const model = new ScriptedModel([
      {
        tool: `website_${READ_ACTION}`,
        arguments: {},
      },
      {
        text: "Here is what I found.",
      },
    ]);
    const ctx = AgentifiedSiteTest.context(loaded, registry, model, () => true);
    const result = await runAgent(ctx, ctx.frontMan, "What can I get here?", null, []);
    assert.ok(model.toolNames(0).includes(`website_${READ_ACTION}`));
    assert.equal(model.toolResults(1)[0].status, "succeeded");
    assert.match(result.text, /found/);
    assert.deepEqual(model.toolResults(1)[0].result, App.page.getState());
    assert.deepEqual(document.snapshot(), before);
    // Every model call sends the system prompt (the instructions and the runtime's
    // notes) and every tool's definition, so both count toward one budget.
    const sent = model.calls[0];
    const prompt = sent.messages[0].content.length;
    const tools = JSON.stringify(sent.tools).length;
    t.diagnostic(`Each model call sends ${prompt} characters of system prompt and ${tools} of tool definitions.`);
    assert.ok(prompt + tools <= CALL_BUDGET, `Each model call sends ${prompt + tools} characters, more than ${CALL_BUDGET}. Shorten the instructions or the tool descriptions.`);
  }

  /**
   * The consent cards the stand-in card shows in the chat when asked, oldest first.
   */
  static shownCards = [];

  /**
   * The function that answers the waiting consent card, set when the card is asked.
   */
  static answerCard = null;

  /**
   * Keep the function that answers the waiting consent card.
   *
   * :param resolve: The function that answers the card.
   */
  static keepAnswer(resolve) {
    AgentifiedSiteTest.answerCard = resolve;
  }

  /**
   * Stand in for the runtime's consent card: show shownCards in the chat when asked, as
   * the runtime adds its card, and wait until the test answers through answerCard.
   *
   * :param info: What the card would show.
   * :return: A promise of the visitor's answer.
   */
  static pendingCard(info) {
    document.provide("#ns-msgs .ns-consent", AgentifiedSiteTest.shownCards);
    return new Promise(AgentifiedSiteTest.keepAnswer);
  }

  /**
   * Make a stand-in consent card with a title.
   *
   * :param text: The title's text.
   * :return: The card and its title.
   */
  static consentCard(text) {
    const card = new StubElement("div");
    const title = new StubElement("div");
    title.textContent = text;
    card.provide(".ns-consent-title", [title]);
    return {
      card: card,
      title: title,
    };
  }

  /**
   * Stand in for Element.closest() on a page element outside the chat.
   *
   * :param selector: The selector page code asks about.
   * :return: null, since the element is not inside the chat.
   */
  static outsideChat(selector) {
    return null;
  }

  /**
   * While the consent card waits, the newest card gets a name and focus, and the chat
   * input does not. The answer comes back as it is, and focus then returns to the chat.
   */
  static async testConsentFocusesTheCardThenTheChat() {
    document.activeElement = null;
    const older = AgentifiedSiteTest.consentCard("Contact Older Partner on your behalf?");
    const newest = AgentifiedSiteTest.consentCard("Contact Partner Site on your behalf?");
    // The runtime adds a card only when asked, after the answered cards of earlier calls.
    document.provide("#ns-msgs .ns-consent", [older.card]);
    AgentifiedSiteTest.shownCards = [older.card, newest.card];
    const chatInput = new StubElement("textarea");
    document.provide("#ns-input", [chatInput]);
    AssistantMount.defaultConsent = AgentifiedSiteTest.pendingCard;
    const answer = AssistantMount.consent({
      kind: "network",
      peerLabel: "Partner Site",
      peerOrigin: "partner.example",
      requestText: "What do you offer?",
    });
    assert.equal(newest.card.getAttribute("role"), "group");
    assert.equal(newest.card.getAttribute("aria-label"), newest.title.textContent);
    assert.equal(newest.title.tabIndex, -1);
    assert.equal(newest.title.focused, true, "consent() did not move focus to the card's title while the card waits.");
    assert.notEqual(older.title.focused, true, "consent() moved focus to an older card.");
    assert.notEqual(chatInput.focused, true, "consent() put focus in the chat input before the card was answered.");
    AgentifiedSiteTest.answerCard("decline");
    assert.equal(await answer, "decline");
    assert.equal(chatInput.focused, true, "consent() did not put focus back in the chat input.");
  }

  /**
   * A visitor typing in the page's own form keeps focus when a consent card appears.
   * The card still gets its name.
   */
  static async testConsentLeavesFocusInThePage() {
    const newest = AgentifiedSiteTest.consentCard("Contact Partner Site on your behalf?");
    document.provide("#ns-msgs .ns-consent", []);
    AgentifiedSiteTest.shownCards = [newest.card];
    const chatInput = new StubElement("textarea");
    document.provide("#ns-input", [chatInput]);
    const field = new StubElement("input");
    field.closest = AgentifiedSiteTest.outsideChat;
    document.activeElement = field;
    try {
      AssistantMount.defaultConsent = AgentifiedSiteTest.pendingCard;
      const answer = AssistantMount.consent({
        kind: "network",
        peerLabel: "Partner Site",
        peerOrigin: "partner.example",
        requestText: "What do you offer?",
      });
      assert.equal(newest.card.getAttribute("role"), "group");
      assert.notEqual(newest.title.focused, true, "consent() took focus from the page's own form.");
      AgentifiedSiteTest.answerCard("decline");
      assert.equal(await answer, "decline");
      assert.notEqual(chatInput.focused, true, "consent() moved focus to the chat from the page's own form.");
    } finally {
      document.activeElement = null;
    }
  }

}

test("network has five agents plus website toolbox, separate checker defaults and closed links", async () => {
  const { config, manifest, network } = await AgentifiedSiteTest.load();
  assert.deepEqual(validateNetwork(network).errors, []);
  assert.equal(network.findFrontMan(), "claimcheck_front");
  const [front, ...rest] = config.tools;
  const specialists = rest.slice(0, 4);
  assert.deepEqual(front.tools, ["checker_a", "checker_b", "checker_c", "cross_examiner",
    "website_get_claimcheck_state", "website_submit_claim", "website_get_checker_usage", "website_set_briefing"]);
  assert.deepEqual(specialists.map((agent) => agent.name), front.tools.slice(0, 4));
  assert.deepEqual(rest.slice(4).map((agent) => agent.name).sort(), manifest.actions.agentTools.map((n) => `website_${n}`).sort());
  assert.deepEqual(specialists.slice(0, 3).map((agent) => agent.llm_config.model_name), [
    "alibaba/qwen3.8-flash", "deepseek/deepseek-v4-flash", "amazon/nova-lite",
  ]);
  for (const agent of [front, ...specialists]) {
    assert.deepEqual(agent.function.parameters.required, ["request"]);
    if (agent !== front) assert.ok(!agent.instructions.includes("{cruse_rules}"));
  }
  for (const checker of specialists.slice(0, 3)) assert.deepEqual(checker.tools, ["website_otari_search", "website_otari_fetch"]);
  assert.deepEqual(specialists[3].tools, []);
  assert.deepEqual(config.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.llm_router.mock, false);
  assert.equal(manifest.llm_router.publisher_funded, true);
  assert.equal(manifest.llm_router.base_url, "https://getclaimcheck.tech/byok/v1");
});

test("exactly six actions are registered locally with the declared effects", async () => {
  const { manifest } = await AgentifiedSiteTest.load();
  const registry = await AgentifiedSiteTest.registry();
  const entries = registry.catalog(AgentifiedSiteTest.scope());
  assert.deepEqual(entries.map(({ name }) => name).sort(), [...manifest.actions.agentTools].sort());
  assert.deepEqual(Object.fromEntries(entries.map(({ name, effect }) => [name, effect])), {
    get_claimcheck_state: "read", submit_claim: "write", otari_search: "read", otari_fetch: "read",
    get_checker_usage: "read", set_briefing: "write",
  });
  assert.ok(entries.every(({ availability }) => availability === "local-only"));
});

test("front agent reads page state through the runtime and stays within the prompt budget", AgentifiedSiteTest.testReadActionRunsAsTool);

test("front claim write updates the form, leaves focus in place and protects state from bad input", async (t) => {
  const loaded = await AgentifiedSiteTest.load();
  const registry = await AgentifiedSiteTest.registry();
  const args = { claim: " Mars has two moons. ", source_url: "https://science.nasa.gov/mars/moons/" };
  const claimField = document.getElementById("claim");
  document.activeElement = claimField;
  claimField.focus();
  const model = new ScriptedModel([
    { tool: "website_submit_claim", arguments: args },
    { text: "Claim saved." },
  ]);
  const ctx = AgentifiedSiteTest.context(loaded, registry, model);
  t.mock.property(globalThis, "__nsweb", { trace: ctx.trace });
  await runAgent(ctx, ctx.frontMan, "Save this claim.", null, []);
  const [receipt] = model.toolResults(1);
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result, {
    ok: true, claim: {
      claim_id: receipt.result.claim.claim_id, text: args.claim.trim(), source_url: args.source_url,
      submitted_at: receipt.result.claim.submitted_at,
    },
  });
  assert.match(receipt.result.claim.claim_id, uuidPattern);
  assert.equal(new Date(receipt.result.claim.submitted_at).toISOString(), receipt.result.claim.submitted_at);
  assert.deepEqual(App.page.getState().claim, receipt.result.claim);
  assert.equal(claimField.value, args.claim.trim());
  assert.equal(document.getElementById("source-url").value, args.source_url);
  assert.equal(document.activeElement, claimField);
  assert.match(document.getElementById("claim-status").textContent, /Ask the assistant to check it/);

  const snapshot = document.snapshot();
  const state = App.page.getState();
  const execute = asFrontAction(ctx.trace, "submit_claim");
  for (const invalid of [
    null, {}, { claim: 2 }, { claim: "   " }, { claim: "x".repeat(4001) },
    { claim: "x", source_url: null }, { claim: "x", source_url: "x".repeat(2001) },
    { claim: "x", source_url: "relative" }, { claim: "x", source_url: "file:///claim" },
    { claim: "x", source_url: "https://user@science.nasa.gov/" }, { claim: "x", extra: true },
  ]) {
    const refusal = execute(invalid);
    assert.equal(refusal.ok, false);
    assert.match(refusal.reason, /.+/);
    assert.deepEqual(App.page.getState(), state);
    assert.deepEqual(document.snapshot(), snapshot);
  }
  receipt.result.claim.text = "Changed copy";
  assert.deepEqual(App.page.getState(), state);
  state.claim.text = "Changed state copy";
  assert.equal(App.page.getState().claim.text, args.claim.trim());
});

test("checker writes receive permission refusals and leave the claim and briefing unchanged", async (t) => {
  const loaded = await AgentifiedSiteTest.load();
  const registry = await AgentifiedSiteTest.registry();
  const { claim } = App.page.submitClaim({ claim: "Original claim." });
  const briefing = {
    claim_id: claim.claim_id, claim_text: claim.text, outcome: "unverified", summary: "No evidence found.",
    verdicts: ["a", "b", "c"].map((checker) => ({
      checker, model: "fixture-model", verdict: "unverified", evidence: [],
      tokens: { prompt: 0, completion: 0, total: 0 },
    })),
    citations: [], token_accounting: { "fixture-model": 0 }, generated_at: claim.submitted_at,
  };
  assert.deepEqual(App.page.setBriefing(briefing), { ok: true });
  const state = App.page.getState();
  const snapshot = document.snapshot();
  const front = new ScriptedModel([
    { tool: "checker_a", arguments: { request: claim.text } },
    { text: "Check complete." },
  ]);
  const checker = new ScriptedModel([
    { tool: "website_submit_claim", arguments: { claim: "Rogue replacement." } },
    { tool: "website_set_briefing", arguments: {
      briefing: JSON.stringify({ ...briefing, summary: "Rogue replacement." }),
    } },
    { text: "No assessment." },
  ]);
  const model = {
    chat(args) {
      const { agent } = ctx.trace.spans.get(args.parentSpan);
      return (agent === ctx.frontMan ? front : checker).chat(args);
    },
  };
  const ctx = AgentifiedSiteTest.context(loaded, registry, model);
  t.mock.property(globalThis, "__nsweb", { trace: ctx.trace });
  t.after(() => App.page.clear());
  await runAgent(ctx, ctx.frontMan, "Check the saved claim.", null, []);
  const receipts = checker.calls[2].messages.filter(({ role }) => role === "tool").map(({ content }) => content);
  assert.deepEqual(receipts, [
    "Error: unknown tool 'website_submit_claim'",
    "Error: unknown tool 'website_set_briefing'",
  ]);
  assert.deepEqual(App.page.getState(), state);
  assert.deepEqual(document.snapshot(), snapshot);
});

test("the standalone form submits, refuses an empty claim and clears the page", () => {
  const get = (id) => document.getElementById(id);
  const form = get("claim-form");
  get("claim").value = "   ";
  get("source-url").value = "";
  form.dispatch("submit");
  assert.match(get("claim-status").textContent, /Enter claim/);
  get("claim").value = "A".repeat(4000);
  get("source-url").value = "https://science.nasa.gov/" + "x".repeat(1975);
  assert.equal(get("source-url").value.length, 2000);
  form.dispatch("submit");
  assert.equal(App.page.getState().claim.text.length, 4000);
  get("claim").value = "x";
  get("source-url").value = "";
  form.dispatch("submit");
  assert.equal(App.page.getState().claim.text, "x");
  assert.equal(App.page.getState().claim.source_url, null);
  form.dispatch("reset");
  assert.equal(App.page.getState().claim, null);
  assert.equal(get("claim").value, "");
  assert.equal(get("source-url").value, "");
  assert.equal(get("claim-status").textContent, "");
  assert.equal(get("verdict").textContent, "No briefing yet.");
});

function registerDefinitions() {
  const definitions = new Map();
  registerActions({ register: (definition) => definitions.set(definition.name, definition) });
  return definitions;
}

// Exercise action-level validation directly under a front tool span.
function asFrontAction(trace, name) {
  const { execute } = registerDefinitions().get(name);
  return (args) => {
    const parent = trace.start("agent", { isTopFrontMan: true, network: NETWORK_NAME });
    const tool = trace.start("tool", { parent, tool: `website_${name}` });
    try {
      return execute(args);
    } finally {
      trace.end(tool);
      trace.end(parent);
    }
  };
}

test("checker usage reuses the no-claim fallback ID within a front turn and refreshes it for a new turn", (t) => {
  const trace = new TraceBus();
  t.mock.property(globalThis, "__nsweb", { trace });
  App.page.clear();
  assert.equal(App.page.getState().claim, null);
  const { execute } = registerDefinitions().get("get_checker_usage");

  function startFrontTurn() {
    const parent = trace.start("agent", { isTopFrontMan: true, network: NETWORK_NAME });
    for (const checker of ["a", "b", "c"]) {
      const delegation = trace.start("tool", { parent, tool: `checker_${checker}` });
      const agent = trace.start("agent", { parent: delegation, agent: `checker_${checker}` });
      const call = trace.start("model_call", { parent: agent, model: "fixture-model" });
      trace.end(call, { usage: { input_tokens: 1, output_tokens: 1 } });
      trace.end(agent);
      trace.end(delegation);
    }
    return parent;
  }

  function readUsage(parent) {
    const tool = trace.start("tool", { parent, tool: "website_get_checker_usage" });
    try {
      const usage = execute({});
      assert.equal(usage.ok, true);
      assert.match(usage.claim_id, uuidPattern);
      return usage.claim_id;
    } finally {
      trace.end(tool);
    }
  }

  const firstTurn = startFrontTurn();
  const firstId = readUsage(firstTurn);
  assert.equal(readUsage(firstTurn), firstId);
  trace.end(firstTurn);
  const secondTurn = startFrontTurn();
  assert.notEqual(readUsage(secondTurn), firstId);
  trace.end(secondTurn);
});

test("evidence actions use the gateway wire format and browser source retrieval", async (t) => {
  const requests = [];
  const handle = async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    requests.push({ path: request.url, method: request.method, authorization: request.headers.authorization, body });
    if (request.url === "/api/v1/search") {
      if (body.query === "error") response.writeHead(403);
      if (body.query === "broken") return response.end("{");
      return response.end(JSON.stringify({ results: body.query === "empty" ? [] : [
        { title: "Source", url: "https://example.org/source", snippet: "Retrieved excerpt" },
      ] }));
    }
    if (request.url === "/source") return response.end("<title>Source</title><p>Evidence</p><script>hidden</script>");
    response.writeHead(404).end();
  };
  const server = createServer(handle);
  let base;
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    base = `http://127.0.0.1:${server.address().port}`;
  } catch (error) {
    if (error.code !== "EPERM" && error.code !== "EACCES") throw error;
    t.diagnostic(`HTTP listener blocked: ${error.message}. Exercising the same handler with in-process fetch.`);
    base = "http://127.0.0.1:1";
    t.mock.method(globalThis, "fetch", async (url, options) => {
      const request = {
        url: new URL(url).pathname, method: options.method || "GET",
        headers: { authorization: options.headers?.Authorization },
        async *[Symbol.asyncIterator]() { if (options.body) yield Buffer.from(options.body); },
      };
      let status = 200;
      let response;
      await handle(request, {
        writeHead(code) { status = code; return this; },
        end(body) { response = new Response(body, { status }); },
      });
      return response;
    });
  }
  const values = new Map([["nsweb-byok-router", `${base}/api/v1`]]);
  t.mock.property(globalThis, "sessionStorage", { getItem: (name) => values.get(name) ?? null });
  t.mock.property(globalThis, "DOMParser", class {
    parseFromString(source, type) {
      assert.equal(type, "text/html");
      assert.match(source, /<script>hidden<\/script>/);
      let removed = false;
      return {
        title: "Source",
        querySelectorAll(selector) {
          assert.equal(selector, "script, style");
          return [{ remove() { removed = true; } }];
        },
        body: { get textContent() { assert.ok(removed); return "Evidence"; } },
      };
    }
  });
  const definitions = registerDefinitions();
  const search = definitions.get("otari_search").execute;
  const fetchSource = definitions.get("otari_fetch").execute;
  const before = document.snapshot();
  assert.equal(definitions.get(READ_ACTION).execute({ unexpected: true }).ok, false);
  assert.match((await search({ query: "Apollo" })).reason, /^No AI provider key/);
  assert.equal((await search({ query: " " })).ok, false);
  assert.equal((await fetchSource({ url: "https://user@example.org/" })).ok, false);
  assert.equal(requests.length, 0);
  values.set("nsweb-byok-tab-key", "fixture-credential");
  values.set("nsweb-byok-explicit", "1"); // Save-and-start opt-in: gateway search
  const searchResult = await search({ query: " Apollo " });
  assert.ok(Number.isFinite(Date.parse(searchResult.retrieved_at)));
  assert.deepEqual({ ...searchResult, retrieved_at: null }, {
    retrieved_at: null,
    ok: true, source: new URL(base).host, usage: null, results: [
      { title: "Source", url: "https://example.org/source", snippet: "Retrieved excerpt" },
    ],
  });
  assert.deepEqual(requests[0], {
    path: "/api/v1/search", method: "POST", authorization: "Bearer fixture-credential",
    body: { query: "Apollo", max_results: 5 },
  });
  values.set("nsweb-byok-tab-key", "second-fixture-credential");
  assert.match((await search({ query: "error" })).reason, /HTTP 403/);
  assert.equal(requests[1].authorization, "Bearer second-fixture-credential");
  assert.match((await search({ query: "broken" })).reason, /invalid|not valid JSON/);
  assert.equal((await search({ query: "empty" })).note, "No evidence found.");
  // Private/loopback evidence sources are refused (SSRF guard), even though
  // the user-configured BYOK router above may be local.
  assert.equal((await fetchSource({ url: `${base}/source` })).ok, false);
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const u = String(url);
    if (u === "https://example.org/source") return new Response("<title>Source</title><p>Evidence</p><script>hidden</script>", { status: 200 });
    if (u === "https://example.org/missing") return new Response("nope", { status: 404 });
    return realFetch(url, options);
  });
  const source = await fetchSource({ url: "https://example.org/source" });
  assert.deepEqual({ ...source, retrieved_at: null }, {
    ok: true, url: "https://example.org/source", title: "Source", text: "Evidence", usage: null, retrieved_at: null,
  });
  assert.ok(Number.isFinite(Date.parse(source.retrieved_at)));
  assert.match((await fetchSource({ url: "https://example.org/missing" })).reason, /HTTP 404.*cross-origin/);
  assert.deepEqual(document.snapshot(), before);
});

test("date includes the local weekday and the assistant markup has no unfilled fields", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 29, 23, 59) });
  assert.deepEqual(App.page.getState().today, { date: "2026-11-29", label: "Sunday, November 29, 2026" });
  t.mock.timers.tick(60_000);
  assert.deepEqual(App.page.getState().today, { date: "2026-11-30", label: "Monday, November 30, 2026" });
  assert.deepEqual(AssistantMount.DIALOGS, {});
  assert.match(AssistantMount.GREETING, /run three evidence checks/);
  assert.match(html, /id="assistant-heading">Ask ClaimCheck</);
  for (const slot of ["header", "chat", "agents", "settings"]) {
    assert.ok(html.includes(`data-ns-slot="${slot}"`));
  }
});

test("the fixture snapshot has four distinct scenarios and refreshes by stable ID", async () => {
  const fixtures = JSON.parse(await readFile(new URL("../fixtures/claims.json", import.meta.url), "utf8"));
  assert.equal(fixtures.length, 4);
  assert.deepEqual(fixtures.map(({ expected_outcome }) => expected_outcome).sort(), [
    "consensus", "contested", "single-source", "unverified",
  ]);
  const refreshed = new Map();
  for (const fixture of [...fixtures, ...fixtures]) {
    assert.ok(fixture.claim_id && fixture.text && fixture.notes);
    if (fixture.expected_outcome === "unverified") {
      assert.equal(fixture.source_url, null);
    } else {
      assert.equal(new URL(fixture.source_url).protocol, "https:");
    }
    refreshed.set(fixture.claim_id, fixture);
  }
  assert.equal(refreshed.size, 4);
});

const fixtures = JSON.parse(await readFile(new URL("../fixtures/claims.json", import.meta.url), "utf8"));
const alternativeDepthUrl = "https://www.nature.com/articles/s41597-026-08267-z";
const apolloRecordUrl = "https://www.nasa.gov/history/alsj/a11/a11.html";
const byChecker = ["a", "b", "c"];

async function scriptedCheck(t, fixture, { sample = false, missing = false, allMissing = false, override } = {}) {
  const loaded = await AgentifiedSiteTest.load();
  const registry = await AgentifiedSiteTest.registry();
  const searchQueries = [];
  const verdicts = new Map();
  const retrieved = new Map();
  const summaries = {
    consensus: "All three models support the Apollo 11 landing claim.",
    contested: "The NOAA estimate and the Nature multibeam measurements give different maxima.",
    "single-source": sample ? "Single-source: one checker found evidence."
      : "Single-source: the claim concerns the wording of one NASA page.",
    unverified: "No evidence found.",
  };
  const excerptFor = (url) => {
    if (url === alternativeDepthUrl) return "The multibeam survey reported maxima of 10,926, 10,912 and 10,927 m.";
    if (fixture.expected_outcome === "contested") return "The deepest observed seafloor depth was 10,935 m.";
    if (fixture.expected_outcome === "single-source") return "The moons of Mars are Phobos and Deimos.";
    return "Apollo 11 made the first crewed Moon landing on July 20, 1969.";
  };
  t.mock.property(globalThis, "sessionStorage", {
    getItem: (name) => ({
      "nsweb-byok-router": "https://api.otari.ai/api/v1",
      "nsweb-byok-tab-key": "fixture-credential",
      "nsweb-byok-explicit": "1",
    })[name] ?? null,
  });
  t.mock.property(globalThis, "DOMParser", class {
    parseFromString(source) {
      return { title: "Fixture source", body: { textContent: source }, querySelectorAll: () => [] };
    }
  });
  t.mock.method(globalThis, "fetch", async (target, options) => {
    const url = new URL(target);
    if (url.pathname === "/api/v1/search") {
      const { query } = JSON.parse(options.body);
      searchQueries.push(query);
      const [checker] = query.split(" ");
      const evidenceUrl = fixture.expected_outcome === "contested" && checker !== "a" ? alternativeDepthUrl
        : fixture.expected_outcome === "consensus" && checker !== "a" ? apolloRecordUrl
          : fixture.source_url;
      const results = evidenceUrl && !(fixture.expected_outcome === "single-source" && checker !== "a")
        ? [{ url: evidenceUrl, title: "Fixture source", snippet: excerptFor(evidenceUrl) }] : [];
      return Response.json({ results });
    }
    assert.equal(options.headers?.Authorization, undefined);
    return new Response(excerptFor(url.href));
  });

  const form = document.getElementById("claim-form");
  if (sample) {
    form.dispatch("reset");
  } else {
    document.getElementById("claim").value = fixture.text;
    document.getElementById("source-url").value = fixture.source_url || "";
    form.dispatch("submit");
  }
  const savedClaim = App.page.getState().claim;
  const sampleQuery = loaded.manifest.networks[0].sample_queries[4];
  const request = sample ? "Mars having two moons." : [fixture.text, fixture.source_url].filter(Boolean).join("\n");
  const claimText = sample ? fixture.text : savedClaim.text;
  let usageClaimId;
  const model = {
    async chat({ messages, model, parentSpan }) {
      const span = ctx.trace.spans.get(parentSpan);
      const usage = ctx.trace.start("model_call", { model, parent: parentSpan });
      ctx.trace.end(usage, { usage: { prompt_tokens: 11, completion_tokens: 3 } });
      const turns = messages.filter(({ role }) => role === "tool");
      const input = messages.find(({ role }) => role === "user").content;
      let step;
      if (span.agent === "claimcheck_front") {
        if (!turns.length && !sample) {
          step = { tool: "website_get_claimcheck_state" };
        } else if (turns.length === (sample ? 0 : 1)) {
          const claim = sample
            ? { text: input.split("verdict on ")[1], source_url: null }
            : JSON.parse(turns[0].content).result.claim;
          const claimRequest = [claim.text, claim.source_url].filter(Boolean).join("\n");
          return { content: "", toolCalls: byChecker.map((checker) => ({
            id: `delegate-${checker}`, type: "function",
            function: { name: `checker_${checker}`, arguments: JSON.stringify({ request: claimRequest }) },
          })) };
        } else if (turns.length === 4 - Number(sample)) {
          if (allMissing) return { content: "No check ran. Evidence retrieval failed for all three checkers.", toolCalls: [] };
          if (missing) return { content: "Checker c returned no assessment. A complete briefing is unavailable.", toolCalls: [] };
          step = { tool: "website_get_checker_usage" };
        } else if (turns.length === 5 - Number(sample) || (!sample && turns.length === 6)) {
          const { result } = JSON.parse(turns[4 - Number(sample)].content);
          assert.equal(result.ok, true, result.reason);
          if (usageClaimId !== undefined) {
            assert.equal(JSON.parse(turns[5].content).result.claim_id, usageClaimId);
          }
          usageClaimId = result.claim_id;
          assert.match(usageClaimId, uuidPattern);
          if (!sample) assert.equal(usageClaimId, savedClaim.claim_id);
          if (!sample && turns.length === 5) {
            return new ScriptedModel([{ tool: "website_get_checker_usage" }]).chat({ messages });
          }
          const assessments = byChecker.map((checker, index) => {
            const value = JSON.parse(JSON.parse(turns[index + 1 - Number(sample)].content).text);
            const measured = result.assessments[checker];
            assert.equal(measured.model, override || loaded.config.tools[index + 1].llm_config.model_name);
            const callCount = retrieved.has(checker) ? 4 : 3;
            assert.deepEqual(measured.tokens, { prompt: 11 * callCount, completion: 3 * callCount, total: 14 * callCount });
            return { ...value, ...measured };
          });
          step = { tool: "cross_examiner", arguments: { request: JSON.stringify({
            verdicts: assessments, claim_id: result.claim_id, claim_text: claimText, generated_at: result.generated_at,
          }) } };
        } else if (turns.length === (sample ? 5 : 7)) {
          step = { tool: "website_set_briefing", arguments: { briefing: JSON.parse(turns.at(-1).content).text } };
        } else {
          assert.equal(JSON.parse(turns.at(-1).content).result.ok, true);
          step = { text: summaries[fixture.expected_outcome] };
        }
      } else if (span.agent.startsWith("checker_")) {
        const checker = span.agent.at(-1);
        assert.equal(input, request);
        if (allMissing || (missing && checker === "c")) {
          return { content: '{"reason":"Evidence retrieval failed."}', toolCalls: [] };
        }
        if (turns.length < 2) {
          step = { tool: "website_otari_search", arguments: {
            query: `${checker} ${turns.length ? "contradicting" : "supporting"} ${fixture.text}`,
          } };
        } else {
          const hit = JSON.parse(turns[0].content).result.results[0];
          if (hit && turns.length === 2) {
            step = { tool: "website_otari_fetch", arguments: { url: hit.url } };
          } else {
            const evidence = [];
            if (hit) {
              const receipt = JSON.parse(turns[2].content);
              assert.equal(receipt.result.url, hit.url);
              assert.equal(receipt.result.text, hit.snippet);
              retrieved.set(checker, receipt.result);
              evidence.push({ source_url: receipt.result.url, quote: receipt.result.text, retrieved_at: receipt.result.retrieved_at });
            } else {
              assert.equal(JSON.parse(turns[0].content).result.note, "No evidence found.");
            }
            const verdict = evidence.length ? fixture.expected_outcome === "contested" && checker !== "a" ? "refuted" : "supported" : "unverified";
            const assessment = { checker, verdict, evidence };
            verdicts.set(checker, assessment);
            step = { text: JSON.stringify(assessment) };
          }
        }
      } else {
        assert.equal(span.agent, "cross_examiner");
        const data = JSON.parse(input);
        assert.deepEqual(Object.keys(data), ["verdicts", "claim_id", "claim_text", "generated_at"]);
        const totals = Object.create(null);
        for (const { checker, verdict, evidence, model, tokens } of data.verdicts) {
          assert.deepEqual({ checker, verdict, evidence }, verdicts.get(checker));
          totals[model] ??= { prompt: 0, completion: 0 };
          totals[model].prompt += tokens.prompt;
          totals[model].completion += tokens.completion;
        }
        const positions = data.verdicts.map(({ model, verdict, evidence }) =>
          `${model}: ${verdict}${evidence.length ? ` (${evidence[0].quote})` : ""}`);
        step = { text: JSON.stringify({
          ...data, outcome: fixture.expected_outcome,
          summary: [summaries[fixture.expected_outcome], ...positions].join(" "),
          citations: [...new Set(data.verdicts.flatMap(({ evidence }) => evidence.map(({ source_url }) => source_url)))],
          token_accounting: totals,
        }) };
      }
      return new ScriptedModel([step]).chat({ messages });
    },
  };
  const ctx = AgentifiedSiteTest.context(loaded, registry, model, () => assert.fail("A reversible write opened confirmation"));
  ctx.modelOverride = override;
  t.mock.property(globalThis, "__nsweb", { trace: ctx.trace });
  const query = sample ? sampleQuery : "Check the claim in the form.";
  const result = await runAgent(ctx, ctx.frontMan, query, null, []);
  const briefing = App.page.getState().briefing;
  assert.equal(searchQueries.length, allMissing ? 0 : missing ? 4 : 6);
  assert.equal(new Set(searchQueries).size, searchQueries.length);
  if (missing || allMissing) {
    assert.match(result.text, allMissing ? /No check ran/ : /Checker c returned no assessment/);
    assert.equal(briefing, null);
    return;
  }
  assert.ok(briefing, result.text);
  assert.equal(briefing.outcome, fixture.expected_outcome);
  assert.equal(briefing.claim_id, usageClaimId);
  assert.equal(briefing.claim_text, claimText);
  assert.deepEqual(App.page.getState().claim, savedClaim);
  assert.equal(document.getElementById("verdict").textContent, briefing.outcome);
  assert.match(document.getElementById("summary").textContent, new RegExp(summaries[briefing.outcome], "i"));
  const citationsText = document.getElementById("citations").textContent;
  if (briefing.citations.length) {
    for (const url of briefing.citations) assert.ok(citationsText.includes(url), url);
    assert.match(citationsText, /Supports|Contradicts|Unclear/);
  } else {
    assert.equal(citationsText, "No citations yet.");
  }
  for (const [model, { prompt, completion }] of Object.entries(briefing.token_accounting)) {
    assert.ok(document.getElementById("tokens").textContent.includes(`${model} · ${prompt} prompt, ${completion} completion, ${prompt + completion} total`));
  }
  if (briefing.outcome === "contested") {
    assert.deepEqual(briefing.citations, [fixture.source_url, alternativeDepthUrl]);
    assert.deepEqual(briefing.verdicts.map(({ verdict }) => verdict), ["supported", "refuted", "refuted"]);
    assert.match(briefing.summary, /alibaba\/qwen3\.8-flash: supported.*10,935 m/);
    assert.match(briefing.summary, /deepseek\/deepseek-v4-flash: refuted.*10,912 and 10,927 m/);
  }
  if (briefing.outcome === "unverified") {
    assert.deepEqual(briefing.citations, []);
    assert.ok(briefing.verdicts.every(({ verdict, evidence }) => verdict === "unverified" && !evidence.length));
  }
  if (sample) assert.match(result.text, /Single-source/);
  if (override) assert.deepEqual(Object.keys(briefing.token_accounting), [override]);

  const before = document.snapshot();
  const execute = asFrontAction(ctx.trace, "set_briefing");
  // LLM shape drift is repaired from the verdicts, not refused: extra
  // fields, a wrong outcome/citations/token accounting, or a blank
  // claim_text all publish as the same briefing.
  const { claim_text: _, ...missingText } = briefing;
  for (const drifted of [
    // With no saved claim (sample query) a missing claim_text stays refused.
    ...(sample ? [] : [missingText, { ...briefing, claim_text: " " }]),
    { ...briefing, extra: true },
    { ...briefing, outcome: "unknown" },
    { ...briefing, citations: ["https://user@example.org/"] }, { ...briefing, token_accounting: {} },
  ]) {
    assert.equal(execute({ briefing: JSON.stringify(drifted) }).ok, true);
    assert.deepEqual(App.page.getState().briefing, briefing);
  }
  assert.deepEqual(document.snapshot(), before);
  // A substantively incomplete briefing is still refused, page unchanged.
  assert.equal(execute({
    briefing: JSON.stringify({ ...briefing, verdicts: briefing.verdicts.slice(1) }),
  }).ok, false);
  assert.deepEqual(document.snapshot(), before);
  assert.deepEqual(App.page.getState().briefing, briefing);
  if (!sample) {
    // A stale claim_id is stamped with the saved claim, not refused.
    const stale = { ...briefing, claim_id: crypto.randomUUID() };
    assert.deepEqual(execute({ briefing: JSON.stringify(stale) }), { ok: true });
    assert.deepEqual(App.page.getState().briefing, briefing);
    assert.deepEqual(document.snapshot(), before);

    form.dispatch("submit");
    assert.notEqual(App.page.getState().claim.claim_id, savedClaim.claim_id);
    assert.equal(App.page.getState().briefing, null);
  }
  form.dispatch("reset");
  assert.equal(App.page.getState().briefing, null);
  assert.equal(document.getElementById("verdict").textContent, "No briefing yet.");
}

test("a missing assessment is reported without a guessed briefing", (t) =>
  scriptedCheck(t, fixtures[0], { missing: true }));

test("three failed assessments report that no check ran", (t) =>
  scriptedCheck(t, fixtures[0], { allMissing: true }));

for (const fixture of fixtures) {
  test(`scripted runtime renders the ${fixture.expected_outcome} briefing for ${fixture.claim_id}`, (t) =>
    scriptedCheck(t, fixture));
}

test("sample query 5 asks for a sourced verdict with an empty form", (t) =>
  scriptedCheck(t, { ...fixtures[2], text: "Mars having two moons." }, { sample: true }));

test("visitor model override combines measured usage under one model", (t) =>
  scriptedCheck(t, fixtures[0], { override: "alibaba/qwen3.8-flash" }));

test("the consent card gets focus, and focus then returns to the chat", AgentifiedSiteTest.testConsentFocusesTheCardThenTheChat);
test("a visitor typing in the page's form keeps focus when a consent card appears", AgentifiedSiteTest.testConsentLeavesFocusInThePage);

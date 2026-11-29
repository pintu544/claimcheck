// Checks that the agentified site's network, manifest and actions work together.
// Run: node --test "<site>/tests/*.test.mjs"   (Node 22 does not accept a bare folder.)
// These tests use the real runtime and the real page code, with a scripted model.
// They do not call an LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "claimcheck";
const READ_ACTION = "get_claimcheck_state";
const BASE = "http://127.0.0.1:8080";
const CALL_BUDGET = 16000;
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, `${BASE}/`);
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

}

test("network has five agents, separate checker defaults and closed links", async () => {
  const { config, manifest, network } = await AgentifiedSiteTest.load();
  assert.deepEqual(validateNetwork(network).errors, []);
  assert.equal(network.findFrontMan(), "claimcheck_front");
  const [front, ...specialists] = config.tools;
  assert.deepEqual(front.tools, ["checker_a", "checker_b", "checker_c", "cross_examiner"]);
  assert.deepEqual(specialists.map((agent) => agent.name), front.tools);
  assert.deepEqual(specialists.slice(0, 3).map((agent) => agent.llm_config.model_name), [
    "alibaba/qwen3.8-flash", "alibaba/qwen3.5-flash", "openai/gpt-4o-mini",
  ]);
  for (const agent of config.tools) {
    assert.deepEqual(agent.function.parameters.required, ["request"]);
    if (agent !== front) {
      assert.deepEqual(agent.tools, []);
      assert.ok(!agent.instructions.includes("{cruse_rules}"));
    }
  }
  assert.deepEqual(config.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.llm_router.mock, false);
  assert.equal(manifest.llm_router.publisher_funded, undefined);
});

test("exactly four actions are registered locally with the declared effects", async () => {
  const { manifest } = await AgentifiedSiteTest.load();
  const registry = await AgentifiedSiteTest.registry();
  const entries = registry.catalog(AgentifiedSiteTest.scope());
  assert.deepEqual(entries.map(({ name }) => name).sort(), [...manifest.actions.agentTools].sort());
  assert.deepEqual(Object.fromEntries(entries.map(({ name, effect }) => [name, effect])), {
    get_claimcheck_state: "read", submit_claim: "write", otari_search: "read", otari_fetch: "read",
  });
  assert.ok(entries.every(({ availability }) => availability === "local-only"));
});

test("front agent reads page state through the runtime and stays within the prompt budget", AgentifiedSiteTest.testReadActionRunsAsTool);

test("claim write updates the form, leaves focus in place and protects state from bad input", async () => {
  const registry = await AgentifiedSiteTest.registry();
  const scope = AgentifiedSiteTest.scope();
  const action = registry.catalog(scope).find(({ name }) => name === "submit_claim").ref;
  const args = { claim: " Mars has two moons. ", source_url: "https://science.nasa.gov/mars/moons/" };
  const claimField = document.getElementById("claim");
  document.activeElement = claimField;
  claimField.focus();
  const plan = registry.prepare({ kind: "action", action, arguments: args });
  const [receipt] = await registry.execute(plan, () => true, "test-write");
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result, {
    ok: true, claim: { text: args.claim.trim(), source_url: args.source_url },
  });
  assert.deepEqual(App.page.getState().claim, receipt.result.claim);
  assert.equal(claimField.value, args.claim.trim());
  assert.equal(document.getElementById("source-url").value, args.source_url);
  assert.equal(document.activeElement, claimField);
  assert.match(document.getElementById("claim-status").textContent, /Live checks arrive/);

  const snapshot = document.snapshot();
  const state = App.page.getState();
  const definitions = new Map();
  registerActions({ register: (definition) => definitions.set(definition.name, definition) });
  const write = definitions.get("submit_claim");
  for (const invalid of [
    null, {}, { claim: 2 }, { claim: "   " }, { claim: "x".repeat(4001) },
    { claim: "x", source_url: null }, { claim: "x", source_url: "x".repeat(2001) },
    { claim: "x", source_url: "relative" }, { claim: "x", source_url: "file:///claim" },
    { claim: "x", source_url: "https://user@science.nasa.gov/" }, { claim: "x", extra: true },
  ]) {
    const refusal = write.execute(invalid);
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
  assert.deepEqual(App.page.getState().claim, { text: "x", source_url: null });
  form.dispatch("reset");
  assert.equal(App.page.getState().claim, null);
  assert.equal(get("claim").value, "");
  assert.equal(get("source-url").value, "");
  assert.equal(get("claim-status").textContent, "");
  assert.equal(get("verdict").textContent, "No briefing yet.");
});

test("the two evidence stubs refuse every input without changing the page or using fetch", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));
  const definitions = new Map();
  registerActions({ register: (definition) => definitions.set(definition.name, definition) });
  assert.equal(definitions.get(READ_ACTION).execute({ unexpected: true }).ok, false);
  App.page.submitClaim({ claim: "Mars has two moons." });
  const before = document.snapshot();
  const state = App.page.getState();
  for (const [name, property, limit] of [["otari_search", "query", 500], ["otari_fetch", "url", 2000]]) {
    const action = definitions.get(name);
    assert.deepEqual(action.inputSchema.required, [property]);
    assert.equal(action.inputSchema.properties[property].minLength, 1);
    assert.equal(action.inputSchema.properties[property].maxLength, limit);
    for (const args of [undefined, null, {}, { [property]: "x" }, { [property]: "x".repeat(limit) }]) {
      assert.deepEqual(action.execute(args), {
        ok: false, reason: "Otari gateway wiring lands in Slice 2 (T-2.1) — no live check runs yet.",
      });
    }
  }
  assert.deepEqual(document.snapshot(), before);
  assert.deepEqual(App.page.getState(), state);
  assert.equal(fetch.mock.callCount(), 0);
});

test("date includes the local weekday and the assistant markup has no unfilled fields", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 29, 23, 59) });
  assert.deepEqual(App.page.getState().today, { date: "2026-11-29", label: "Sunday, November 29, 2026" });
  t.mock.timers.tick(60_000);
  assert.deepEqual(App.page.getState().today, { date: "2026-11-30", label: "Monday, November 30, 2026" });
  assert.deepEqual(AssistantMount.DIALOGS, {});
  assert.match(AssistantMount.GREETING, /Live checks arrive in Slice 2/);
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

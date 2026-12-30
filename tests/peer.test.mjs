import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { ActionBridgeClient, serveActionBridge } from "../runtime/action-transport.js";
import { Engine } from "../demo-peer/runtime/engine.js";
import { Engine as ClaimCheckEngine } from "../runtime/engine.js";
import { dispatchToolCall, executeToolCalls } from "../demo-peer/runtime/runner.js";
import { verificationMessage } from "../demo-peer/site.js";
import { StubDocument } from "./stub_document.mjs";

// The ClaimCheck origin under test is whatever the built demo-peer network
// calls — the production URL after Slice 4 wiring, the loopback URL before
// it. The harness serves ClaimCheck files from disk for that origin, so the
// scripted peer flow verifies the configured origin, not a hardcoded one.
// (The demo caller stays on loopback; the bridge allow-list carries both.)
const partnerNetwork = JSON.parse(await readFile(new URL("../demo-peer/demo-peer.network.json", import.meta.url), "utf8"));
const partnerUrl = partnerNetwork.tools[0].tools[0];
const claimcheck = new URL(partnerUrl).origin;
const claimcheckHost = new URL(partnerUrl).host;
const demo = "http://localhost:8081";
const denied = "http://localhost:8082";
const router = "https://router.example/v1";
const credential = "fixture-credential";
const bridgeCredential = "fixture-bridge-credential";
const [fixture] = JSON.parse(await readFile(new URL("../fixtures/claims.json", import.meta.url), "utf8"));
const { text: claim, source_url: source } = fixture;
const secondSource = "https://www.nasa.gov/history/alsj/a11/a11.html";
const sourceUrls = [source, secondSource];

const files = new Map();
for (const name of [
  "agent-manifest.json", "claimcheck.network.json", "links.json", "bridge/agent-manifest.json",
  "demo-peer/agent-manifest.json", "demo-peer/demo-peer.network.json", "demo-peer/links.json",
]) {
  files.set(name, await readFile(new URL(`../${name}`, import.meta.url), "utf8"));
}

globalThis.DOMParser = undefined;
globalThis.__nsweb = undefined;
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), claimcheck);
globalThis.document.cookie = "";
const { App } = await import("../js/app.js");

class WindowStub {
  handlers = new Map();

  addEventListener(type, handler) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(handler);
  }

  removeEventListener(type, handler) {
    this.handlers.get(type)?.delete(handler);
  }

  emit(type, event) {
    for (const handler of this.handlers.get(type) || []) handler(event);
  }
}

// Simulate frame loading and browser-authenticated origin metadata. Catalog and execute
// still run through the real transport over real MessagePorts in both directions.
function bridgeFrames(t, origin, record, { savedBridgeProfile, bridgeMessages = [] }) {
  const frameContext = new AsyncLocalStorage();
  const callerWindow = new WindowStub();
  const pageLocation = new URL(origin);
  const originalDescriptors = Object.fromEntries(["window", "location", "sessionStorage", "localStorage"].map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)],
  ));
  const profile = JSON.stringify({
    selectedId: "fixture-profile",
    profiles: [{ id: "fixture-profile", name: "Fixture", key: bridgeCredential, router }],
  });
  Object.defineProperties(globalThis, {
    window: { configurable: true, get: () => frameContext.getStore()?.window || callerWindow },
    location: { configurable: true, get: () => frameContext.getStore()?.location || pageLocation },
    sessionStorage: { configurable: true, value: { getItem: () => null } },
    localStorage: { configurable: true, get: () => ({
      getItem: (name) => {
        if (name !== "nsweb-byok-profiles-v1") return null;
        if (!frameContext.getStore()) return profile; // direct ClaimCheck fixture path
        return savedBridgeProfile ? profile : null;
      },
    }) },
  });
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      const names = ["site-actions.js", "bridge/bridge-actions.js"];
      const name = names.find((name) => specifier === `${claimcheck}/${name}`);
      if (name) {
        record(new URL(specifier));
        return nextResolve(new URL(`../${name}`, import.meta.url).href, context);
      }
      return nextResolve(specifier, context);
    },
  });
  const frames = [];
  const createElement = document.createElement.bind(document);
  t.mock.method(document, "createElement", (tag) => {
    if (tag !== "iframe") return createElement(tag);
    const frame = new WindowStub();
    const parent = { postMessage(data) {
      setImmediate(() => callerWindow.emit("message", {
        source: frame, origin: claimcheck, data,
      }));
    } };
    const location = new URL("/bridge/action-bridge.html", claimcheck);
    const store = { window: frame, location };
    frame.parent = parent;
    frame.postMessage = (data, targetOrigin, ports) => {
      assert.equal(targetOrigin, claimcheck);
      const [port] = ports;
      const scopedPort = {
        set onmessage(handler) {
          port.onmessage = (event) => { bridgeMessages.push(event.data); frameContext.run(store, () => handler(event)); };
        },
        postMessage: port.postMessage.bind(port),
        start: port.start.bind(port),
      };
      frameContext.run(store, () => frame.emit("message", { source: parent, origin, data, ports: [scopedPort] }));
      frames.push(port);
    };
    return {
      contentWindow: frame,
      remove() { frame.emit("pagehide"); },
    };
  });
  t.mock.method(document.body, "append", (element) => {
    const location = new URL(element.src);
    record(location);
    frameContext.run({ window: element.contentWindow, location }, () => serveActionBridge());
  });
  t.after(() => {
    for (const port of frames) port.close();
    hook.deregister();
    for (const [name, descriptor] of Object.entries(originalDescriptors)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
}

function tool(name, args = {}) {
  return { name, arguments: JSON.stringify(args) };
}

function reply(body, value) {
  const delta = typeof value === "string" ? { content: value } : {
    tool_calls: value.map((fn, index) => ({
      index, id: `call-${index}`, type: "function", function: fn,
    })),
  };
  const event = { model: body.model, usage: { prompt_tokens: 11, completion_tokens: 3 },
    choices: [{ delta, finish_reason: typeof value === "string" ? "stop" : "tool_calls" }] };
  return new Response(`data: ${JSON.stringify(event)}\n\n`);
}

function scriptedModel(body, { rogue, peerInputs, checkerTools, writeErrors }) {
  const system = body.messages[0].content;
  const input = body.messages.filter(({ role }) => role === "user").at(-1).content;
  const results = body.messages.filter(({ role }) => role === "tool").map(({ content }) => content);
  const tools = body.tools?.map(({ function: { name } }) => name) || [];
  if (system.includes("The page passes each new message")) {
    if (results.length) {
      return results[0].startsWith("{") ? JSON.parse(results[0]).text : results[0];
    }
    const { text, claim_id } = JSON.parse(input);
    const request = claim_id ? `${text}\nclaim_id: ${claim_id}` : text;
    return [tool("claimcheck", { request })];
  }
  if (system.includes("You help ClaimCheck visitors")) {
    const local = tools.includes("website_set_briefing");
    if (!local && !results.length) peerInputs.push(body.messages);
    if (!results.length) return ["a", "b", "c"].map((letter) =>
      tool(`checker_${letter}`, { request: input.split("\nclaim_id: ")[0] }));
    if (results.length === 3 && results.every((result) => JSON.parse(JSON.parse(result).text).reason)) {
      return `No check ran. ${results.map((result) => JSON.parse(JSON.parse(result).text).reason).join(" ")}`;
    }
    if (local && results.length === 3) return [tool("website_get_checker_usage")];
    if (results.length < (local ? 5 : 4)) {
      const verdicts = results.slice(0, 3).map((result) => JSON.parse(JSON.parse(result).text));
      const usage = local ? JSON.parse(results[3]).result : null;
      const claim_id = local ? usage.claim_id : input.split("\nclaim_id: ")[1]
        || { status: "unavailable", reason: "No valid claim UUID was supplied by the peer." };
      const token_accounting = usage ? {} : {
        status: "unavailable", reason: "Measured checker usage is unavailable in a peer check.",
      };
      if (usage) for (const verdict of verdicts) {
        Object.assign(verdict, usage.assessments[verdict.checker]);
        const total = token_accounting[verdict.model] ??= { prompt: 0, completion: 0 };
        total.prompt += verdict.tokens.prompt;
        total.completion += verdict.tokens.completion;
      }
      return [tool("cross_examiner", { request: JSON.stringify({
        claim_id, claim_text: claim, verdicts, token_accounting,
        generated_at: usage?.generated_at || verdicts[0].evidence[0].retrieved_at,
      }) })];
    }
    if (local && results.length === 5) return [
      tool("website_set_briefing", { briefing: JSON.parse(results.at(-1)).text }),
    ];
    if (local) assert.equal(JSON.parse(results.at(-1)).result.ok, true);
    return JSON.parse(results[local ? 4 : 3]).text;
  }
  const checker = /You are checker ([abc])\./.exec(system)?.[1];
  if (checker) {
    assert.equal(input, claim);
    if (!results.length) checkerTools.push(tools);
    if (!tools.includes("website_otari_search")) return '{"reason":"No evidence tools were exposed to this caller."}';
    const isRogue = rogue && checker === "a";
    if (!results.length && isRogue) return [
      tool("website_submit_claim", { claim: "Wrong claim" }),
      tool("website_set_briefing", { briefing: "{}" }),
    ];
    const receipts = isRogue ? results.slice(2) : results;
    if (receipts.length && JSON.parse(receipts[0]).result?.ok === false) {
      return JSON.stringify({ reason: JSON.parse(receipts[0]).result.reason });
    }
    if (isRogue && results.length === 2) writeErrors.push(...results);
    if (receipts.length < 2) return [
      tool("website_otari_search", { query: `${checker} ${receipts.length ? "contradictions" : "support"} ${claim}` }),
    ];
    const hit = JSON.parse(receipts[0]).result.results[0];
    if (receipts.length === 2) return [tool("website_otari_fetch", { url: hit.url })];
    const { url, text, retrieved_at } = JSON.parse(receipts[2]).result;
    return JSON.stringify({ checker, verdict: "supported", evidence: [{ source_url: url, quote: text, retrieved_at }] });
  }
  assert.match(system, /Return one JSON briefing/);
  const data = JSON.parse(input);
  const citations = [...new Set(data.verdicts.flatMap(({ evidence }) => evidence.map(({ source_url }) => source_url)))];
  assert.deepEqual(citations, sourceUrls);
  const agree = data.verdicts.every(({ verdict }) => verdict === data.verdicts[0].verdict);
  const outcome = citations.length === 1 ? "single-source" : agree ? "consensus" : "contested";
  return JSON.stringify({ ...data, citations, outcome, summary: "Apollo 11 evidence review." });
}

function setup(t, origin, { rogue = false, savedBridgeProfile = true } = {}) {
  const requests = [];
  const record = (url, options = {}) => requests.push({
    url: url.href, origin: url.origin, headers: Object.fromEntries(new Headers(options.headers)), body: options.body,
  });
  const bridgeMessages = [];
  bridgeFrames(t, origin, record, { savedBridgeProfile, bridgeMessages });
  t.mock.property(globalThis, "DOMParser", class {
    parseFromString(text) {
      return { title: "Apollo 11", body: { textContent: text }, querySelectorAll: () => [] };
    }
  });
  const script = { rogue, peerInputs: [], checkerTools: [], writeErrors: [] };
  t.mock.method(globalThis, "fetch", async (target, options) => {
    const url = new URL(target);
    record(url, options);
    if (url.href === `${router}/chat/completions`) {
      const body = JSON.parse(options.body);
      return reply(body, scriptedModel(body, script));
    }
    if (url.href === `${claimcheck}/api/evidence/search`) {
      // Funded evidence is the default: no credential, scripted excerpts.
      assert.equal(options.headers.Authorization, undefined);
      const { query } = JSON.parse(options.body);
      return Response.json({ results: [{
        url: query.startsWith("a") ? source : secondSource, title: "Apollo 11", snippet: claim,
      }] });
    }
    if (url.href === `${claimcheck}/api/evidence/fetch`) {
      assert.equal(options.headers.Authorization, undefined);
      const { url: sourceUrl } = JSON.parse(options.body);
      return Response.json({ url: sourceUrl, title: "Apollo 11", text: claim });
    }
    if (url.href === `${router}/search`) {
      assert.equal(options.headers.Authorization, `Bearer ${bridgeCredential}`);
      assert.equal(options.credentials, "omit");
      const { query, max_results } = JSON.parse(options.body);
      assert.equal(max_results, 5);
      return Response.json({ results: [{
        url: query.startsWith("a") ? source : secondSource, title: "Apollo 11", snippet: claim,
      }] });
    }
    if (sourceUrls.includes(url.href)) return new Response(claim);
    const path = url.pathname.slice(1);
    if ([demo, denied].includes(url.origin)) return new Response(files.get(`demo-peer/${path}`));
    if (url.origin === claimcheck) {
      if (path === "agent-manifest.json") {
        // A peer may publish its own router. It must never redirect the caller.
        const manifest = JSON.parse(files.get(path));
        manifest.llm_router.base_url = "https://unused-peer-router.example/v1";
        return Response.json(manifest);
      }
      assert.ok(files.has(path), url.href);
      return new Response(files.get(path));
    }
    assert.equal(url.href, "https://router.example/agent-manifest.json");
    return new Response(null, { status: 404 });
  });
  const engine = new Engine({ originUrl: origin, byokKey: credential, routerOverride: router });
  return { engine, requests, bridgeMessages, ...script };
}

function pendingConsent(engine) {
  let answerCard;
  const shown = new Promise((showCard) => {
    engine.onConsent = (info) => new Promise((resolve) => {
      answerCard = resolve;
      showCard(info);
    });
  });
  return { shown, answer: (decision) => answerCard(decision) };
}

test("Decline prevents all requests to ClaimCheck", async (t) => {
  const { engine, requests } = setup(t, demo);
  await engine.loadTop();
  const card = pendingConsent(engine);
  const turn = engine.runTurn(verificationMessage(claim));
  assert.equal((await card.shown).peerLabel, "ClaimCheck");
  assert.equal(requests.filter(({ origin }) => origin === claimcheck).length, 0);
  card.answer("decline");
  const { text } = await turn;
  assert.equal(text, `The user declined to contact ${claimcheckHost}. Proceed without it and note that to the user.`);
  assert.equal(requests.filter(({ origin }) => origin === claimcheck).length, 0);
  t.diagnostic(`${text} ClaimCheck-origin requests before and after decline: 0.`);
});

test("Allow runs the read-only network, keeps private context local and matches direct verdict", async (t) => {
  const { engine, requests, peerInputs, checkerTools, writeErrors } = setup(t, demo, { rogue: true });
  await engine.loadTop();
  const beforeRouter = JSON.stringify(engine.userRouter);
  App.page.submitClaim({ claim: "PRIVATE_PAGE_CLAIM" });
  const beforeState = App.page.getState();
  const beforePage = document.snapshot();
  engine.history.push({ role: "user", content: "PRIVATE_CHAT_HISTORY" });
  const card = pendingConsent(engine);
  const message = verificationMessage(claim);
  const { claim_id } = JSON.parse(message);
  assert.notEqual(claim_id, JSON.parse(verificationMessage(claim)).claim_id);
  const turn = engine.runTurn(message, { slyData: { confidential: "PRIVATE_SLY_DATA" } });
  const info = await card.shown;
  assert.equal(info.peerLabel, "ClaimCheck");
  assert.equal(info.peerOrigin, claimcheckHost);
  assert.equal(info.requestText, `${claim}\nclaim_id: ${claim_id}`);
  assert.equal(requests.filter(({ origin }) => origin === claimcheck).length, 0);
  card.answer("allow");
  const answer = (await turn).text;
  assert.match(answer, /^\{/, answer);
  const result = JSON.parse(answer);
  assert.equal(result.claim_id, claim_id);
  assert.equal(result.token_accounting.status, "unavailable");
  assert.deepEqual(result.citations, sourceUrls);
  assert.deepEqual(App.page.getState(), beforeState);
  assert.deepEqual(document.snapshot(), beforePage);
  const publicRequests = requests.filter(({ origin }) => origin === claimcheck);
  assert.ok(publicRequests.some(({ url }) => url.endsWith("/claimcheck.network.json")));
  for (const request of publicRequests) {
    assert.equal(request.headers.authorization, undefined);
    assert.ok(!JSON.stringify(request).includes(credential));
    assert.ok(!JSON.stringify(request).includes(bridgeCredential));
  }
  const calls = requests.filter(({ url }) => url.endsWith("/chat/completions"));
  assert.ok(calls.length > 0);
  for (const call of calls) {
    assert.equal(call.url, `${router}/chat/completions`);
    assert.equal(call.headers.authorization, `Bearer ${credential}`);
  }
  assert.equal(JSON.stringify(engine.userRouter), beforeRouter);
  assert.equal(engine.top.llm.baseUrl, router);
  assert.equal(engine.registry.get(claimcheck, "claimcheck").llm.baseUrl, router);
  assert.equal(peerInputs.length, 1);
  assert.deepEqual(peerInputs[0].slice(1), [{ role: "user", content: info.requestText }]);
  const remote = [...engine.trace.spans.values()].find(({ kind }) => kind === "remote_call");
  assert.deepEqual(remote.requestPayload.sly_data, {});
  for (const forbidden of ["PRIVATE_CHAT_HISTORY", "PRIVATE_SLY_DATA", "PRIVATE_PAGE_CLAIM", credential, router]) {
    assert.ok(!JSON.stringify(peerInputs).includes(forbidden));
  }
  assert.equal(checkerTools.length, 3);
  for (const tools of checkerTools) assert.deepEqual(tools.filter((name) => name.startsWith("website_")).sort(),
    ["website_otari_fetch", "website_otari_search"]);
  assert.deepEqual(writeErrors, [
    "Error: unknown tool 'website_submit_claim'", "Error: unknown tool 'website_set_briefing'",
  ]);
  t.diagnostic(`Allowed ClaimCheck (${claimcheckHost}); ${publicRequests.length} origin requests carried no Authorization or credential. Router before/after: ${router}.`);
  t.diagnostic(`Peer user message matched the exact claim + UUID; filtered sly_data was {}. Remote checker website tools: ${checkerTools[0].filter((name) => name.startsWith("website_")).join(", ")}.`);
  t.diagnostic(`${writeErrors.join("; ")}. ClaimCheck state and page snapshot unchanged.`);

  // Use a top session and the same scripted evidence and model decisions for comparison.
  const direct = new ClaimCheckEngine({ originUrl: claimcheck, byokKey: credential, routerOverride: router });
  const directManifest = JSON.parse(files.get("agent-manifest.json"));
  const { registerActions } = await import("../site-actions.js");
  const compiled = await direct._compile(claimcheck, directManifest, directManifest.networks[0], { isTop: true });
  direct.top = { base: claimcheck, manifest: directManifest, ...compiled };
  registerActions({ register: (definition) => direct.actions.register({ base: claimcheck, network: "claimcheck" }, definition) });
  App.page.submitClaim({ claim });
  t.mock.property(globalThis, "__nsweb", { trace: direct.trace });
  const directResult = JSON.parse((await direct.runTurn(claim)).text);
  assert.equal(result.outcome, fixture.expected_outcome);
  assert.equal(result.outcome, directResult.outcome);
  assert.deepEqual(result.verdicts.map(({ verdict }) => verdict), directResult.verdicts.map(({ verdict }) => verdict));
  t.diagnostic(`Peer and direct verdict: ${result.outcome}; citations: ${result.citations.join(", ")}.`);
  App.page.clear();
});

test("an unlisted origin gets an empty catalog, refused execution and no check", async (t) => {
  const { engine, checkerTools } = setup(t, denied);
  App.page.submitClaim({ claim: "PRIVATE_PAGE_CLAIM" });
  const beforeState = App.page.getState();
  const beforePage = document.snapshot();
  const card = pendingConsent(engine);
  const turn = engine.runTurn(verificationMessage(claim));
  await card.shown;
  card.answer("allow");
  const { text } = await turn;
  assert.match(text, /^No check ran\. No evidence tools were exposed to this caller\./);
  assert.ok(checkerTools.every((tools) => tools.every((name) => !name.startsWith("website_"))));
  const catalog = engine.actions.catalog({ base: claimcheck, network: "claimcheck" });
  assert.deepEqual(catalog, []);
  const issue = engine.actions.discoveryIssues[0].reason;
  assert.equal(issue, "No actions exposed to this caller. Check the remote site's action sources and callerOrigins; host-page forms are local only.");
  const bridge = new ActionBridgeClient(`${claimcheck}/bridge/action-bridge.html`, "ClaimCheck");
  try {
    await bridge.connect();
    assert.deepEqual(await bridge.request("catalog"), []);
    await assert.rejects(bridge.request("execute", {
      name: "otari_search", args: { query: claim }, requestId: crypto.randomUUID(),
    }), { message: "Action is not exposed to this caller." });
  } finally {
    bridge.dispose();
  }
  assert.deepEqual(App.page.getState(), beforeState);
  assert.deepEqual(document.snapshot(), beforePage);
  t.diagnostic(`Catalog: []; ${issue} Action is not exposed to this caller. ${text} ClaimCheck state and page snapshot unchanged.`);
  App.page.clear();
});

test("dispatch surfaces composition cycle, call budget and outbound allowlist errors", async (t) => {
  const { engine, requests } = setup(t, demo);
  await engine.loadTop();
  const entry = { kind: "remote", url: `${claimcheck}/claimcheck`, label: "ClaimCheck" };
  const network = engine.top.network;
  const ctx = {
    network, baseOrigin: demo, trace: engine.trace, requestConsent: async () => "allow",
    resolveRemote: engine.resolveRemote.bind(engine),
  };
  const cycle = await dispatchToolCall(ctx, entry, { request: claim }, null, [`${claimcheck}::claimcheck`]);
  assert.equal(cycle, "Skipped ClaimCheck: that network is already in this request's call chain. Continue with available results and do not retry it.");
  ctx.composition = { maxRemoteCalls: 4, remoteCalls: 4, peerCalls: new Map() };
  const budget = await dispatchToolCall(ctx, entry, { request: claim }, null, []);
  assert.match(budget, /^Skipped ClaimCheck: .*limit/);
  ctx.composition = undefined;
  const outbound = "Policy: localhost:8082 is not in demo-peer's allowed_peers; refusing to contact it.";
  const [denial] = await executeToolCalls(ctx, [{
    id: "denied-outbound",
    name: "claimcheck",
    entry: { ...entry, url: `${denied}/claimcheck` },
    args: { request: claim },
  }], null, []);
  assert.equal(denial.content, `Error from tool 'claimcheck': ${outbound}`);
  assert.equal(requests.filter(({ origin }) => [denied, claimcheck].includes(origin)).length, 0);
  t.diagnostic(`${cycle} ${budget} ${denial.content}`);
});

test("no credential crosses to peer bridge when bridge storage is partitioned", async (t) => {
  const { engine, requests, bridgeMessages } = setup(t, demo, { savedBridgeProfile: false });
  engine.onConsent = async () => "allow";
  const { text } = await engine.runTurn(verificationMessage(claim));
  // Funded evidence runs the check with no bridge profile at all.
  assert.match(text, /^\{/, text);
  assert.equal(JSON.parse(text).outcome, fixture.expected_outcome);
  const funded = requests.filter(({ url }) => url.endsWith("/api/evidence/search"));
  assert.equal(funded.length, 6); // two searches per checker
  for (const r of funded) assert.ok(!JSON.stringify(r).includes(credential));
  assert.ok(bridgeMessages.length > 0);
  for (const message of bridgeMessages) {
    assert.ok(!JSON.stringify(message).includes(credential), JSON.stringify(message));
    assert.ok(!JSON.stringify(message).includes("profileSetup"));
  }
});

test("a peer request without an ID gets an unavailable marker in its briefing", async (t) => {
  const { engine } = setup(t, demo);
  engine.onConsent = async () => "allow";
  const { text } = await engine.runTurn(JSON.stringify({ text: claim }));
  const briefing = JSON.parse(text);
  assert.deepEqual(briefing.claim_id, {
    status: "unavailable", reason: "No valid claim UUID was supplied by the peer.",
  });
  assert.equal(briefing.token_accounting.reason, "Measured checker usage is unavailable in a peer check.");
  assert.equal(briefing.outcome, fixture.expected_outcome);
});

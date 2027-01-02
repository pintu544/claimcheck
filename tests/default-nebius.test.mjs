import assert from "node:assert/strict";
import test from "node:test";
import { selectTopRouter } from "../runtime/engine.js";
import { loadTabByokSetup, saveTabByokSetup } from "../runtime/byok.js";

const manifest = {
  llm_router: {
    base_url: "https://getclaimcheck.tech/byok/v1",
    publisher_funded: true,
    mock: false,
    byok_router: "https://api.otari.ai/api/v1",
  },
};
const OTARI = "https://api.otari.ai/api/v1";
const FUNDED = "https://getclaimcheck.tech/byok/v1";

test("Nebius funded route is the default despite a saved Otari profile", () => {
  // Pintu's case: saved/connected Otari key with a $0 balance must not win.
  const selected = selectTopRouter(manifest, OTARI, "otk_fake", "alibaba/qwen3.8-flash", false);
  assert.deepEqual(selected, { baseUrl: FUNDED, mock: false, publisherFunded: true, upgradedToByok: false });
});

test("explicit Save-and-start opt-in still uses the visitor provider", () => {
  assert.equal(selectTopRouter(manifest, OTARI, "otk_fake", "", true).baseUrl, OTARI);
  assert.equal(selectTopRouter(manifest, OTARI, "otk_fake", "", true).publisherFunded, false);
  const upgraded = selectTopRouter(manifest, FUNDED, "otk_fake", "", true);
  assert.equal(upgraded.baseUrl, OTARI);
  assert.equal(upgraded.upgradedToByok, true);
});

test("non-funded sites keep the saved-profile behaviour", () => {
  const plain = { llm_router: { base_url: "https://example.com/byok/v1", mock: false, byok_router: OTARI } };
  assert.equal(selectTopRouter(plain, OTARI, "otk_fake", "", false).baseUrl, OTARI);
});

// --- tab setup explicit marker + evidence default/fallback ---

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.location = { hostname: "getclaimcheck.tech", origin: "https://getclaimcheck.tech", protocol: "https:" };
globalThis.DOMParser = class { parseFromString() { return { title: "", body: { textContent: "" }, querySelectorAll: () => [] }; } };

const calls = [];
let otariStatus = 402;
let fundedSearchStatus = 200;
globalThis.fetch = async (url, init = {}) => {
  const href = String(url?.href || url);
  calls.push({ href, body: init.body || "" });
  const json = (payload, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => payload,
    text: async () => (typeof payload === "string" ? payload : JSON.stringify(payload)),
  });
  if (href === "https://getclaimcheck.tech/api/evidence/search") {
    if (fundedSearchStatus !== 200) {
      return json("ClaimCheck's funded allowance for this hour is used up. Wait a little, or connect your own key in AI model settings.", fundedSearchStatus);
    }
    return json({ results: [{ title: "NASA", url: "https://science.nasa.gov/mars/moons/", snippet: "Mars has two moons, Phobos and Deimos." }] });
  }
  if (href === "https://getclaimcheck.tech/api/evidence/fetch") {
    return json({ url: "https://science.nasa.gov/mars/moons/", title: "Moons", text: "Mars has two moons, Phobos and Deimos." });
  }
  if (href.startsWith(OTARI)) return json({ error: "Insufficient funds" }, otariStatus);
  throw new Error(`unexpected fetch ${href}`);
};

const { registerEvidenceActions } = await import("../evidence-actions.js");
const actions = {};
registerEvidenceActions({ register: (a) => { actions[a.name] = a; } });

function seedTab({ explicit }) {
  store.clear();
  saveTabByokSetup({ key: "otk_fake", router: OTARI, model: "alibaba/qwen3.8-flash" }, { explicit });
}

test("only Save-and-start marks a tab setup explicit", () => {
  seedTab({ explicit: false }); // Connect sign-in save
  assert.equal(loadTabByokSetup(null).explicit, false);
  seedTab({ explicit: true }); // AI model settings opt-in
  assert.equal(loadTabByokSetup(null).explicit, true);
  // A setup saved before the marker existed (Pintu's current tab) is not an opt-in.
  store.delete("nsweb-byok-explicit");
  assert.equal(loadTabByokSetup(null).explicit, false);
});

test("evidence search defaults to funded Exa, ignoring a saved Otari key", async () => {
  seedTab({ explicit: false });
  calls.length = 0;
  const result = await actions.otari_search.execute({ query: "Mars moons" }, {});
  assert.equal(result.ok, true);
  assert.equal(result.source, "exa (ClaimCheck-funded)");
  assert.deepEqual(calls.map((c) => c.href), ["https://getclaimcheck.tech/api/evidence/search"]);
  assert.ok(!JSON.stringify(calls).includes("otk_fake"));
});

test("opted-in Otari search that refuses (402) falls back to funded search", async () => {
  seedTab({ explicit: true });
  otariStatus = 402;
  calls.length = 0;
  const result = await actions.otari_search.execute({ query: "Mars moons" }, {});
  assert.equal(result.ok, true);
  assert.equal(result.source, "exa (ClaimCheck-funded)");
  assert.deepEqual(calls.map((c) => c.href), [`${OTARI}/search`, "https://getclaimcheck.tech/api/evidence/search"]);
});

test("funded search hourly-cap refusal is surfaced, not masked as add-a-key", async () => {
  seedTab({ explicit: false });
  fundedSearchStatus = 429;
  try {
    const result = await actions.otari_search.execute({ query: "Mars moons" }, {});
    assert.equal(result.ok, false);
    assert.match(result.reason, /funded allowance for this hour is used up/);
    assert.doesNotMatch(result.reason, /No AI provider key is configured/);
  } finally {
    fundedSearchStatus = 200;
  }
});

test("source fetch defaults to funded retrieval", async () => {
  seedTab({ explicit: false });
  calls.length = 0;
  const result = await actions.otari_fetch.execute({ url: "https://science.nasa.gov/mars/moons/" }, {});
  assert.equal(result.ok, true);
  assert.equal(result.source, "exa (ClaimCheck-funded)");
  assert.deepEqual(calls.map((c) => c.href), ["https://getclaimcheck.tech/api/evidence/fetch"]);
});

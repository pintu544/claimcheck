// Regression: otari.ai does not serve the API (wrong_host). A saved Provider
// URL on that host must migrate to api.otari.ai/api/v1 (EU keys: eu host).
import assert from "node:assert/strict";
import test from "node:test";
import { resolveByokRouter } from "../runtime/byok.js";
import { resolveByokRouter as resolvePeerRouter } from "../demo-peer/runtime/byok.js";

for (const resolve of [resolveByokRouter, resolvePeerRouter]) {
  test("otari.ai provider URL migrates to the API host", () => {
    assert.equal(resolve("https://otari.ai/api/v1"), "https://api.otari.ai/api/v1");
    assert.equal(resolve("https://otari.ai/api/v1/"), "https://api.otari.ai/api/v1");
    assert.equal(resolve("https://otari.ai"), "https://api.otari.ai/api/v1");
    assert.equal(resolve("https://www.otari.ai/api/v1", "otk_v1_eu_x"), "https://eu.api.otari.ai/api/v1");
  });
  test("correct and unrelated routers are unchanged", () => {
    assert.equal(resolve("https://api.otari.ai/api/v1"), "https://api.otari.ai/api/v1");
    assert.equal(resolve("https://eu.api.otari.ai/api/v1"), "https://eu.api.otari.ai/api/v1");
    assert.equal(resolve("https://openrouter.ai/api/v1"), "https://openrouter.ai/api/v1");
    assert.equal(resolve("https://otari.ai/dashboard"), "https://otari.ai/dashboard");
    assert.equal(resolve(""), "");
  });
}

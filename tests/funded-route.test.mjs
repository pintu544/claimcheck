import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MODEL_MAP, FUNDED_MODELS, mapModel, originAllowed, sanitizeChatBody } from "../api/_funded.js";

test("funded route maps the three checker models to three distinct Nebius models", () => {
  assert.equal(Object.keys(MODEL_MAP).length, 3);
  assert.equal(new Set(Object.values(MODEL_MAP)).size, 3);
  assert.equal(mapModel("alibaba/qwen3.8-flash"), "Qwen/Qwen3-30B-A3B-Instruct-2507");
  assert.equal(mapModel("deepseek/deepseek-v4-flash"), "deepseek-ai/DeepSeek-V4.1-Flash-1017-fast");
  assert.equal(mapModel("amazon/nova-lite"), "zai-org/GLM-5.3-Flash");
  assert.equal(mapModel("zai-org/GLM-5.3-Flash"), "zai-org/GLM-5.3-Flash");
  assert.equal(mapModel("some/expensive-model"), null);
  assert.equal(FUNDED_MODELS.length, 3);
});

test("funded chat body is allowlisted, capped, and usage-reporting", () => {
  const { body, error } = sanitizeChatBody({
    model: "amazon/nova-lite",
    messages: [{ role: "user", content: "hi" }],
    tools: [{ type: "function", function: { name: "website_otari_search" } }],
    api_key: "must-not-forward",
    max_tokens: 999999,
  });
  assert.equal(error, undefined);
  assert.equal(body.model, "zai-org/GLM-5.3-Flash");
  assert.equal(body.max_tokens, 1200);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.equal(body.reasoning_effort, "low");
  assert.equal(body.stream, true);
  assert.deepEqual(body.stream_options, { include_usage: true });
  assert.equal("api_key" in body, false);
  assert.match(sanitizeChatBody({ model: "nope", messages: [{ role: "user", content: "x" }] }).error, /funded route/);
  assert.ok(sanitizeChatBody({ model: "amazon/nova-lite", messages: [] }).error);
});

test("funded route accepts only allowlisted origins", () => {
  assert.equal(originAllowed({ headers: { origin: "https://getclaimcheck.tech" } }), true);
  assert.equal(originAllowed({ headers: { origin: "https://claimcheck-demo-peer.vercel.app" } }), true);
  assert.equal(originAllowed({ headers: { origin: "https://evil.example" } }), false);
  assert.equal(originAllowed({ headers: {} }), false);
});

test("manifests declare the publisher-funded router with BYOK upgrade route", async () => {
  for (const path of ["../agent-manifest.json", "../demo-peer/agent-manifest.json"]) {
    const manifest = JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
    assert.equal(manifest.llm_router.base_url, "https://getclaimcheck.tech/byok/v1");
    assert.equal(manifest.llm_router.publisher_funded, true);
    assert.equal(manifest.llm_router.mock, false);
    assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
  }
});

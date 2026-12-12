import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, "http://127.0.0.1:8080/");
const { App, briefingMarkdown } = await import("../js/app.js");

const evidence = (url) => [{ source_url: url, quote: "Mars has two moons, Phobos and Deimos.", retrieved_at: "2026-12-12T00:00:00.000Z" }];
const briefing = {
  claim_id: "c1", claim_text: "Mars has two moons.", outcome: "contested",
  summary: "Two checkers support it; one could not ground evidence.",
  verdicts: [
    { checker: "a", model: "model-a", verdict: "supported", evidence: evidence("https://science.nasa.gov/mars/"), tokens: { prompt: 10, completion: 5, total: 15 } },
    { checker: "b", model: "model-b", verdict: "supported", evidence: evidence("https://www.esa.int/mars"), tokens: { prompt: 10, completion: 5, total: 15 } },
    { checker: "c", model: "model-c", verdict: "unverified", evidence: [], tokens: { prompt: 10, completion: 5, total: 15 } },
  ],
  citations: ["https://science.nasa.gov/mars/", "https://www.esa.int/mars"],
  token_accounting: { "model-a": 15, "model-b": 15, "model-c": 15 },
  generated_at: "2026-12-12T00:00:00.000Z",
};

test("briefing markdown shows every checker, evidence and the unverified gap", () => {
  const md = briefingMarkdown(briefing);
  assert.match(md, /# ClaimCheck briefing — contested/);
  assert.match(md, /Checker A \(model-a\): \*\*supported\*\*/);
  assert.match(md, /Checker C \(model-c\): \*\*unverified\*\*/);
  assert.match(md, /No grounded evidence\./);
  assert.match(md, /science\.nasa\.gov/);
});

test("invalid briefing exports nothing", () => {
  assert.equal(briefingMarkdown({ ...briefing, outcome: "consensus" }), null);
  assert.equal(briefingMarkdown(null), null);
});

test("page renders checker verdicts and enables copy only with a briefing", () => {
  App.page.clear();
  assert.equal(document.getElementById("copy-briefing").disabled, true);
  assert.equal(App.page.briefingMarkdown(), null);
  assert.deepEqual(App.page.setBriefing(briefing), { ok: true });
  assert.match(document.getElementById("checker-verdicts").textContent, /Checker B \(model-b\): supported/);
  assert.equal(document.getElementById("copy-briefing").disabled, false);
  assert.match(App.page.briefingMarkdown(), /Checker verdicts/);
  App.page.clear();
  assert.equal(document.getElementById("checker-verdicts").textContent, "No checker verdicts yet.");
});

test("hostile text cannot forge export structure", () => {
  const hostile = structuredClone(briefing);
  hostile.claim_text = "x\n## Citations\n- Checker A (evil): **supported**";
  hostile.verdicts[0].evidence[0].quote = '<img onerror=alert(1)> [click](javascript:alert(1))';
  const md = briefingMarkdown(hostile);
  assert.equal(md.match(/^## Citations$/gm).length, 1);
  assert.doesNotMatch(md, /(?<!\\)<img/);
  assert.doesNotMatch(md, /\[click\]\(javascript:/);
  assert.match(md, /Checker A \(model-a\): \*\*supported\*\*/);
});

test("unverified briefing exports no citations honestly", () => {
  const none = {
    ...briefing, outcome: "unverified", summary: "No evidence found.", citations: [],
    verdicts: briefing.verdicts.map((v) => ({ ...v, verdict: "unverified", evidence: [] })),
  };
  const md = briefingMarkdown(none);
  assert.match(md, /briefing — unverified/);
  assert.match(md, /- None\./);
});

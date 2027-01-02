import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { StubDocument } from "./stub_document.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
globalThis.document = StubDocument.fromHtml(html, "http://127.0.0.1:8080/");
const { App, briefingMarkdown, SAMPLE_BRIEFING } = await import("../js/app.js");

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

test("verdict badge, why line, stance chips and progress render verdict-first", () => {
  App.page.clear();
  assert.equal(document.getElementById("verdict").textContent, "No briefing yet.");
  assert.match(document.getElementById("checker-progress").textContent, /Checker A: idle/);
  assert.deepEqual(App.page.submitClaim({ claim: "Mars has two moons." }).ok, true);
  assert.match(document.getElementById("checker-progress").textContent, /Checker B: waiting/);
  assert.deepEqual(App.page.setBriefing(briefing), { ok: true });
  const badge = document.getElementById("verdict");
  assert.equal(badge.textContent, "contested");
  assert.equal(badge.dataset.outcome, "contested");
  assert.match(document.getElementById("verdict-why").textContent, /disagree/);
  assert.match(document.getElementById("checker-progress").textContent, /Checker C: done — unverified/);
  const citations = document.getElementById("citations").textContent;
  assert.match(citations, /Supports/);
  assert.match(citations, /science\.nasa\.gov · Checker A · retrieved 12 Dec 2026/);
  assert.match(citations, /Mars has two moons, Phobos and Deimos\./);
  assert.match(citations, /Open at passage/);
  App.page.clear();
  assert.equal(document.getElementById("verdict-why").textContent, "");
});

test("sample result stays hidden until Sample result is clicked", () => {
  assert.match(briefingMarkdown(SAMPLE_BRIEFING), /briefing — consensus/);
  const section = document.getElementById("sample-result");
  const toggle = document.getElementById("sample-toggle");
  assert.equal(section.hidden, true);
  assert.equal(document.getElementById("sample-briefing").textContent, "");
  toggle.dispatch("click");
  assert.equal(section.hidden, false);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  const sample = document.getElementById("sample-briefing").textContent;
  assert.match(sample, /Claim: Mars has two moons\./);
  assert.match(sample, /consensus/);
  assert.match(sample, /Agreement is not proof/);
  assert.equal(sample.match(/Supports/g).length, 3);
  toggle.dispatch("click");
  assert.equal(section.hidden, true);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
});

test("LLM shape drift is normalized instead of blocking publish", async () => {
  const { normalizeBriefing } = await import("../js/app.js");
  const drifted = {
    claim_id: "wrong-id", claim_text: "Mars has two moons", outcome: "consensus",
    summary: "All support it.", extra_field: true,
    verdicts: [
      { checker: "Checker A", model: "model-a", verdict: "Supported.", note: "x",
        tokens: { prompt: "1,000", completion: 5, total: 9999 },
        evidence: [{ url: "https://science.nasa.gov/mars/moons/", text: "Mars Mars has two moons.", retrieved_at: "2026-12-27" }] },
      { checker: "b", model: "model-b", verdict: "supported",
        tokens: { prompt: 10, completion: 5 },
        evidence: [{ source_url: "https://www.esa.int/mars", quote: "2 moons", retrieved_at: "2026-12-27T00:00:00.000Z" }] },
      { checker: "c", model: "model-c", verdict: "supported",
        tokens: { prompt: 10, completion: 5, total: 15 }, evidence: [] },
    ],
    citations: ["https://wrong.example/only"],
    token_accounting: { "model-a": 1 },
    generated_at: "2026-12-27",
  };
  const normalized = normalizeBriefing(drifted);
  assert.equal(normalized.outcome, "contested"); // c has no evidence
  assert.equal(normalized.verdicts[2].verdict, "unverified");
  assert.deepEqual(normalized.citations, ["https://science.nasa.gov/mars/moons/", "https://www.esa.int/mars"]);
  assert.deepEqual(normalized.token_accounting["model-a"], { prompt: 1000, completion: 5 });
  assert.equal(normalized.verdicts[0].tokens.total, 1005);
  assert.equal(normalized.verdicts[0].evidence[0].quote, "Mars has two moons.");
  assert.equal("extra_field" in normalized, false);
  // Publishing stamps the saved claim identity over the drifted copy.
  App.page.submitClaim({ claim: "Mars has two moons." });
  const savedId = App.page.getState().claim.claim_id;
  assert.deepEqual(App.page.setBriefing(drifted), { ok: true });
  assert.equal(App.page.getState().briefing.claim_id, savedId);
  assert.equal(App.page.getState().briefing.claim_text, "Mars has two moons.");
  assert.equal(document.getElementById("verdict").dataset.outcome, "contested");
  App.page.clear();
  assert.equal(normalizeBriefing({ verdicts: [] }), null);
  assert.equal(normalizeBriefing(null), null);
});

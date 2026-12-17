import { SOURCE_MAX_LENGTH, parseSourceUrl } from "./source-url.js";

export { SOURCE_MAX_LENGTH, parseSourceUrl };
export const CLAIM_MAX_LENGTH = 4000;

const element = (id) => document.getElementById(id);
const localDate = new Intl.DateTimeFormat("en-US", { dateStyle: "full" });

const nonempty = (value) => typeof value === "string" && !!value.trim();
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasFields = (value, fields) => record(value) && Object.keys(value).length === fields.length
  && fields.every((field) => Object.hasOwn(value, field));
const timestamp = (value) => nonempty(value)
  && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function validVerdict(value) {
  if (!hasFields(value, ["checker", "model", "verdict", "evidence", "tokens"])
      || !["a", "b", "c"].includes(value.checker) || !nonempty(value.model)
      || !["supported", "contested", "refuted", "unverified"].includes(value.verdict)
      || !Array.isArray(value.evidence) || (value.verdict === "unverified") !== (value.evidence.length === 0)) {
    return false;
  }
  const { tokens, evidence } = value;
  return hasFields(tokens, ["prompt", "completion", "total"])
    && Object.values(tokens).every(count) && tokens.total === tokens.prompt + tokens.completion
    && evidence.every((item) => hasFields(item, ["source_url", "quote", "retrieved_at"])
      && parseSourceUrl(item.source_url) && nonempty(item.quote) && timestamp(item.retrieved_at));
}

function validBriefing(value) {
  if (!hasFields(value, ["claim_id", "claim_text", "outcome", "summary", "verdicts", "citations", "token_accounting", "generated_at"])
      || !nonempty(value.claim_id) || !nonempty(value.claim_text)
      || !nonempty(value.summary) || !timestamp(value.generated_at)
      || !Array.isArray(value.verdicts) || value.verdicts.length !== 3 || !value.verdicts.every(validVerdict)
      || new Set(value.verdicts.map(({ checker }) => checker)).size !== 3
      || !Array.isArray(value.citations) || !value.citations.every((url) => parseSourceUrl(url))
      || !record(value.token_accounting)) return false;

  const grounded = value.verdicts.filter(({ evidence }) => evidence.length);
  const sources = new Set(grounded.flatMap(({ evidence }) => evidence.map(({ source_url }) => source_url)));
  if (value.citations.length !== sources.size || new Set(value.citations).size !== sources.size
      || !value.citations.every((url) => sources.has(url))) return false;
  let expected = "contested";
  if (!grounded.length) expected = "unverified";
  else if (grounded.length === 1 || sources.size === 1) expected = "single-source";
  else if (grounded.length === 3 && grounded.every(({ verdict }) => verdict === grounded[0].verdict)) {
    expected = "consensus";
  }
  if (value.outcome !== expected) return false;

  const totals = new Map();
  for (const { model, tokens } of value.verdicts) {
    const total = totals.get(model) || { prompt: 0, completion: 0 };
    total.prompt += tokens.prompt;
    total.completion += tokens.completion;
    totals.set(model, total);
  }
  return Object.keys(value.token_accounting).length === totals.size
    && [...totals].every(([model, total]) => {
      if (!Object.hasOwn(value.token_accounting, model)) return false;
      const supplied = value.token_accounting[model];
      if (typeof supplied === "number") return count(supplied) && supplied === total.prompt + total.completion;
      return hasFields(supplied, ["prompt", "completion"]) && count(supplied.prompt) && count(supplied.completion)
        && supplied.prompt === total.prompt && supplied.completion === total.completion;
    });
}

const mdText = (value) => String(value).replace(/\s+/g, " ").trim()
  .replace(/([\\`*_\[\]<>#|])/g, "\\$1");

export function briefingMarkdown(briefing) {
  if (!validBriefing(briefing)) return null;
  const lines = [
    `# ClaimCheck briefing — ${mdText(briefing.outcome)}`,
    "",
    `**Claim:** ${mdText(briefing.claim_text)}`,
    "",
    mdText(briefing.summary),
    "",
    "## Checker verdicts",
  ];
  for (const { checker, model, verdict, evidence } of briefing.verdicts) {
    lines.push(`- Checker ${checker.toUpperCase()} (${mdText(model)}): **${mdText(verdict)}**`);
    for (const { source_url, quote, retrieved_at } of evidence) {
      lines.push(`  - "${mdText(quote)}" — <${source_url}> (retrieved ${mdText(retrieved_at)})`);
    }
    if (!evidence.length) lines.push("  - No grounded evidence.");
  }
  lines.push("", "## Citations");
  lines.push(...(briefing.citations.length ? briefing.citations.map((url) => `- <${url}>`) : ["- None."]));
  lines.push("", `Generated ${mdText(briefing.generated_at)} by ClaimCheck. Outcome is validated against the checker verdicts and sources listed; consensus means the checkers agreed and does not prove the claim true; unverified means no grounded evidence was found.`);
  return lines.join("\n");
}

class ClaimCheckPage {
  #claim = null;
  #briefing = null;

  getState() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return {
      claim: structuredClone(this.#claim),
      briefing: structuredClone(this.#briefing),
      today: { date: `${now.getFullYear()}-${month}-${day}`, label: localDate.format(now) },
      page_facts: {
        purpose: element("purpose").textContent,
        limits: element("limits").textContent,
      },
    };
  }

  submitClaim(input) {
    if (!input || typeof input.claim !== "string" || !input.claim.trim()
        || input.claim.length > CLAIM_MAX_LENGTH) {
      return { ok: false, reason: "Enter claim text or a URL using 1–4000 characters." };
    }
    if (input.source_url !== undefined && (typeof input.source_url !== "string"
        || input.source_url.length > SOURCE_MAX_LENGTH)) {
      return { ok: false, reason: "Enter a source URL of at most 2000 characters." };
    }
    const sourceUrl = input.source_url?.trim() || null;
    if (sourceUrl && !parseSourceUrl(sourceUrl)) {
      return { ok: false, reason: "Use an absolute HTTP or HTTPS source URL without credentials." };
    }

    this.#claim = {
      claim_id: crypto.randomUUID(),
      text: input.claim.trim(),
      source_url: sourceUrl,
      submitted_at: new Date().toISOString(),
    };
    this.#briefing = null;
    this.render();
    return { ok: true, claim: structuredClone(this.#claim) };
  }

  setBriefing(briefing) {
    if (!validBriefing(briefing)) return { ok: false, reason: "The briefing has invalid verdicts, citations or token totals." };
    this.#briefing = structuredClone(briefing);
    this.renderBriefing();
    return { ok: true };
  }

  briefingMarkdown() {
    return this.#briefing ? briefingMarkdown(this.#briefing) : null;
  }

  clear() {
    this.#claim = null;
    this.#briefing = null;
    this.render();
  }

  render() {
    element("claim").value = this.#claim?.text ?? "";
    element("source-url").value = this.#claim?.source_url ?? "";
    element("claim-status").textContent = this.#claim
      ? "Claim saved in this tab. Ask the assistant to check it."
      : "";
    this.renderBriefing();
  }

  renderBriefing() {
    const briefing = this.#briefing;
    element("verdict").textContent = briefing?.outcome ?? "No briefing yet.";
    element("summary").textContent = briefing?.summary ?? "";
    element("checker-verdicts").textContent = briefing
      ? briefing.verdicts.map(({ checker, model, verdict, evidence }) =>
        `Checker ${checker.toUpperCase()} (${model}): ${verdict}`
        + (evidence.length
          ? evidence.map(({ source_url, quote }) => `\n  "${quote}" — ${source_url}`).join("")
          : "\n  No grounded evidence.")).join("\n")
      : "No checker verdicts yet.";
    element("copy-briefing").disabled = !briefing;
    element("copy-status").textContent = "";
    const citations = briefing?.citations;
    element("citations").textContent = citations?.join("\n") || "No citations yet.";
    element("tokens").textContent = briefing
      ? Object.entries(briefing.token_accounting).map(([model, tokens]) => {
        if (typeof tokens === "number") return `${model} · ${tokens} tokens`;
        return `${model} · ${tokens.prompt} prompt, ${tokens.completion} completion, ${tokens.prompt + tokens.completion} total`;
      }).join("\n")
      : "No token usage yet.";
  }
}

export class App {
  static page = new ClaimCheckPage();
}

element("sample-claims").addEventListener("click", (event) => {
  const button = event.target?.closest?.("button.sample-claim[data-claim]");
  if (!button) return;
  const claim = element("claim");
  claim.value = button.dataset.claim;
  claim.focus();
});

element("claim-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const result = App.page.submitClaim({
    claim: element("claim").value,
    source_url: element("source-url").value,
  });
  if (!result.ok) element("claim-status").textContent = result.reason;
});

element("claim-form").addEventListener("reset", (event) => {
  event.preventDefault();
  App.page.clear();
});

element("copy-briefing").addEventListener("click", async () => {
  const markdown = App.page.briefingMarkdown();
  if (!markdown) {
    element("copy-status").textContent = "No briefing to copy yet.";
    return;
  }
  try {
    await navigator.clipboard.writeText(markdown);
    element("copy-status").textContent = "Briefing copied as Markdown.";
  } catch {
    element("copy-status").textContent = "Copy failed (clipboard unavailable or permission denied).";
  }
});

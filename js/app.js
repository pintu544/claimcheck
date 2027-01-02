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

// The cross-examiner is an LLM: its arithmetic and exact field shape drift
// (wrong token sums, citations that do not match the evidence, an outcome
// that does not follow from the verdicts, extra fields). Publishing must not
// depend on that precision, so the page recomputes every derived field from
// the verdicts themselves and keeps only the substantive content: checker,
// model, verdict, quoted evidence. Anything still invalid after this is a
// real defect and is refused with the specific problem named.
const VERDICT_ALIASES = {
  supported: "supported", support: "supported", supports: "supported", true: "supported",
  refuted: "refuted", refute: "refuted", refutes: "refuted", false: "refuted",
  contested: "contested", unclear: "contested", mixed: "contested",
  unverified: "unverified", unsupported: "unverified", unknown: "unverified",
};
const asCount = (value) => {
  const n = typeof value === "string" ? Number(value.replace(/,/g, "")) : value;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};
const asTimestamp = (value, fallback) => {
  if (timestamp(value)) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return `${value.trim()}T00:00:00.000Z`;
  }
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
};

export function normalizeBriefing(value, savedClaim = null) {
  if (!record(value) || !Array.isArray(value.verdicts)) return null;
  const generated_at = asTimestamp(value.generated_at, new Date().toISOString());
  const byChecker = new Map();
  for (const raw of value.verdicts) {
    if (!record(raw)) continue;
    const checker = String(raw.checker || "").trim().toLowerCase().replace(/^checker[_\s-]?/, "");
    if (!["a", "b", "c"].includes(checker) || byChecker.has(checker)) continue;
    const evidence = (Array.isArray(raw.evidence) ? raw.evidence : [])
      .filter(record)
      .map((item) => {
        const url = parseSourceUrl(item.source_url || item.url || item.source || "");
        // Evidence snippets can start with the page title glued to the
        // passage ("Mars Mars has two moons…"); drop the duplicated word.
        const quote = String(item.quote || item.text || item.excerpt || "").trim()
          .replace(/^(\p{L}[\p{L}\p{N}'-]*)(?:\s*[:\-–—])?\s+\1(?=[\s.,;:!?]|$)/iu, "$1");
        if (!url || !quote) return null;
        return {
          source_url: url.href,
          quote,
          retrieved_at: asTimestamp(item.retrieved_at || item.retrievedAt, generated_at),
        };
      })
      .filter(Boolean);
    let verdict = VERDICT_ALIASES[String(raw.verdict || "").trim().toLowerCase().replace(/\.$/, "")] || "unverified";
    if (!evidence.length) verdict = "unverified";
    else if (verdict === "unverified") verdict = "contested";
    const prompt = asCount(raw.tokens?.prompt ?? raw.tokens?.input_tokens ?? raw.tokens?.prompt_tokens);
    const completion = asCount(raw.tokens?.completion ?? raw.tokens?.output_tokens ?? raw.tokens?.completion_tokens);
    byChecker.set(checker, {
      checker,
      model: nonempty(raw.model) ? raw.model.trim() : "unknown model",
      verdict,
      evidence,
      tokens: { prompt, completion, total: prompt + completion },
    });
  }
  if (byChecker.size !== 3) return null;
  const verdicts = ["a", "b", "c"].map((checker) => byChecker.get(checker));
  const grounded = verdicts.filter(({ evidence }) => evidence.length);
  const citations = [...new Set(grounded.flatMap(({ evidence }) => evidence.map(({ source_url }) => source_url)))];
  let outcome = "contested";
  if (!grounded.length) outcome = "unverified";
  else if (grounded.length === 1 || citations.length === 1) outcome = "single-source";
  else if (grounded.length === 3 && grounded.every(({ verdict }) => verdict === grounded[0].verdict)) outcome = "consensus";
  const token_accounting = {};
  for (const { model, tokens } of verdicts) {
    const total = token_accounting[model] || { prompt: 0, completion: 0 };
    total.prompt += tokens.prompt;
    total.completion += tokens.completion;
    token_accounting[model] = total;
  }
  const briefing = {
    claim_id: savedClaim?.claim_id || (nonempty(value.claim_id) ? value.claim_id.trim() : ""),
    claim_text: savedClaim?.text || (nonempty(value.claim_text) ? value.claim_text.trim() : ""),
    outcome,
    summary: nonempty(value.summary) ? value.summary.trim()
      : outcome === "unverified" ? "No evidence found."
        : `Outcome: ${outcome}. Read the checker verdicts and citations.`,
    verdicts,
    citations,
    token_accounting,
    generated_at,
  };
  return validBriefing(briefing) ? briefing : null;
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
      lines.push(`  - "${mdText(quote)}" — <${parseSourceUrl(source_url)?.href ?? mdText(source_url)}> (retrieved ${mdText(retrieved_at)})`);
    }
    if (!evidence.length) lines.push("  - No grounded evidence.");
  }
  lines.push("", "## Citations");
  lines.push(...(briefing.citations.length ? briefing.citations.map((url) => `- <${parseSourceUrl(url)?.href ?? mdText(url)}>`) : ["- None."]));
  lines.push("", `Generated ${mdText(briefing.generated_at)} by ClaimCheck. Outcome is validated against the checker verdicts and sources listed; consensus means the checkers agreed and does not prove the claim true; unverified means no grounded evidence was found.`);
  return lines.join("\n");
}

const OUTCOME_WHY = {
  consensus: "All three checkers reached the same verdict from cited sources. Agreement is not proof — read the citations.",
  contested: "The checkers disagree, or the evidence is mixed. Read the citations and decide for yourself.",
  "single-source": "Only one source grounds this briefing. Treat it as one source, not confirmation.",
  unverified: "No checker found grounded evidence. Unsupported does not mean false — or true.",
};
const STANCE = { supported: "Supports", refuted: "Contradicts", contested: "Unclear" };

const node = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

const sourceName = (url) => parseSourceUrl(url)?.hostname.replace(/^www\./, "") ?? url;
const retrievedLabel = (iso) => new Intl.DateTimeFormat("en-GB",
  { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));

// Link to the quoted passage itself where the browser supports text fragments.
function passageUrl(url, quote) {
  const parsed = parseSourceUrl(url);
  if (!parsed || parsed.hash) return url;
  const words = quote.replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" ");
  return `${parsed.href}#:~:text=${encodeURIComponent(words)}`;
}

function checkerCards(briefing) {
  return briefing.verdicts.map(({ checker, model, verdict, evidence }) => {
    const card = node("article", `checker-card verdict-${verdict}`);
    card.append(node("h4", "", `Checker ${checker.toUpperCase()} (${model}): ${verdict}`));
    card.append(node("p", "checker-evidence-count", evidence.length
      ? `${evidence.length} cited passage${evidence.length === 1 ? "" : "s"} — see Citations below.`
      : "No grounded evidence."));
    return card;
  });
}

function citationCards(briefing) {
  const cards = [];
  for (const { checker, verdict, evidence } of briefing.verdicts) {
    for (const { source_url, quote, retrieved_at } of evidence) {
      const stance = STANCE[verdict] ?? "Unclear";
      const card = node("article", "citation-card");
      const head = node("p", "citation-head");
      head.append(node("span", `stance-chip stance-${stance.toLowerCase()}`, stance));
      head.append(node("span", "citation-source",
        `${sourceName(source_url)} · Checker ${checker.toUpperCase()} · retrieved ${retrievedLabel(retrieved_at)}`));
      const link = node("a", "citation-link", "Open at passage ↗");
      link.href = passageUrl(source_url, quote);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.append(head, node("blockquote", "citation-quote", `“${quote}”`),
        node("p", "citation-url", source_url), link);
      cards.push(card);
    }
  }
  return cards;
}

// Illustrative sample in the live briefing format, from the public sources
// quoted (retrieved 2026-12-25), so a visitor without a key sees the output
// before the BYOK step. Labelled as a sample on the page; never a live check.
export const SAMPLE_BRIEFING = {
  claim_id: "sample-mars-moons",
  claim_text: "Mars has two moons.",
  outcome: "consensus",
  summary: "All three example checkers found cited sources naming Phobos and Deimos as the two moons of Mars.",
  verdicts: [
    { checker: "a", model: "example-model-a", verdict: "supported", tokens: { prompt: 0, completion: 0, total: 0 },
      evidence: [{ source_url: "https://science.nasa.gov/mars/moons/", quote: "Mars has two moons, Phobos and Deimos.", retrieved_at: "2026-12-25T00:00:00.000Z" }] },
    { checker: "b", model: "example-model-b", verdict: "supported", tokens: { prompt: 0, completion: 0, total: 0 },
      evidence: [{ source_url: "https://www.esa.int/articles/about-us/directorates/science/mmx-factsheet", quote: "Mars has two moons, Phobos (fear) and Deimos (terror), named after the sons of Greek war god Ares, the counterpart to the Roman war god Mars.", retrieved_at: "2026-12-25T00:00:00.000Z" }] },
    { checker: "c", model: "example-model-c", verdict: "supported", tokens: { prompt: 0, completion: 0, total: 0 },
      evidence: [{ source_url: "https://www.esa.int/what-we-do/explore-discover-space/mars", quote: "2 moons (Phobos and Deimos)", retrieved_at: "2026-12-25T00:00:00.000Z" }] },
  ],
  citations: [
    "https://science.nasa.gov/mars/moons/",
    "https://www.esa.int/articles/about-us/directorates/science/mmx-factsheet",
    "https://www.esa.int/what-we-do/explore-discover-space/mars",
  ],
  token_accounting: { "example-model-a": 0, "example-model-b": 0, "example-model-c": 0 },
  generated_at: "2026-12-25T00:00:00.000Z",
};

function renderSample() {
  const host = element("sample-briefing");
  const badgeRow = node("p", "verdict-row");
  const badge = node("span", "verdict-badge", SAMPLE_BRIEFING.outcome);
  badge.dataset.outcome = SAMPLE_BRIEFING.outcome;
  badgeRow.append(badge);
  host.replaceChildren(
    node("p", "sample-claim-text", `Claim: ${SAMPLE_BRIEFING.claim_text}`),
    badgeRow,
    node("p", "verdict-why", OUTCOME_WHY[SAMPLE_BRIEFING.outcome]),
    node("p", "", SAMPLE_BRIEFING.summary),
    node("h3", "", "Checker verdicts"),
    ...checkerCards(SAMPLE_BRIEFING),
    node("h3", "", "Citations"),
    ...citationCards(SAMPLE_BRIEFING),
  );
}

class ClaimCheckPage {
  #claim = null;
  #briefing = null;
  #progressTimer = null;
  #progressSignature = "";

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
    this.#watchProgress();
    return { ok: true, claim: structuredClone(this.#claim) };
  }

  setBriefing(briefing) {
    const normalized = normalizeBriefing(briefing, this.#claim);
    if (!normalized) {
      return { ok: false, reason: "The briefing needs three checker verdicts (a, b, c) with model, verdict, evidence and tokens." };
    }
    // normalizeBriefing already stamped the saved claim's id/text: it is
    // the identity of this briefing, whatever the cross-examiner copied.
    if (!normalized.claim_id || !normalized.claim_text) {
      return { ok: false, reason: "The briefing needs a claim_id and claim_text." };
    }
    this.#briefing = structuredClone(normalized);
    this.#stopWatchingProgress();
    this.renderBriefing();
    return { ok: true };
  }

  // Per-checker progress: page state gives waiting/done; in a real browser
  // the runtime's trace spans upgrade waiting to checking/done live, so
  // three silent agents never read as a stuck page. Best-effort only —
  // absent spans leave the honest "waiting" state.
  #progressStates() {
    if (this.#briefing) {
      return this.#briefing.verdicts.map(({ checker, verdict }) =>
        [`Checker ${checker.toUpperCase()}`, `done — ${verdict}`]);
    }
    if (!this.#claim) return ["a", "b", "c"].map((c) => [`Checker ${c.toUpperCase()}`, "idle"]);
    let spans = [];
    try { spans = [...(globalThis.__nsweb?.trace?.spans?.values() ?? [])]; } catch { spans = []; }
    return ["a", "b", "c"].map((checker) => {
      const mine = spans.filter((s) => s.kind === "agent" && s.agent === `checker_${checker}`);
      if (mine.some((s) => s.status === "running")) {
        return [`Checker ${checker.toUpperCase()}`, "checking — searching and reading evidence…"];
      }
      if (mine.some((s) => s.status === "ok")) {
        return [`Checker ${checker.toUpperCase()}`, "done — waiting for the briefing"];
      }
      if (mine.length) return [`Checker ${checker.toUpperCase()}`, "failed — see the assistant chat"];
      return [`Checker ${checker.toUpperCase()}`, "waiting — ask the assistant to run the check"];
    });
  }

  #renderProgress() {
    const states = this.#progressStates();
    const signature = states.map((s) => s.join(":")).join("|");
    if (signature === this.#progressSignature) return;
    this.#progressSignature = signature;
    element("checker-progress").replaceChildren(...states.map(([name, state]) => {
      const item = node("li", `progress-${state.split(" ")[0]}`);
      item.append(node("strong", "", `${name}: `), state);
      return item;
    }));
  }

  #watchProgress() {
    this.#stopWatchingProgress();
    if (typeof window === "undefined") return;
    this.#progressTimer = setInterval(() => this.#renderProgress(), 1000);
  }

  #stopWatchingProgress() {
    if (this.#progressTimer !== null) clearInterval(this.#progressTimer);
    this.#progressTimer = null;
  }

  briefingMarkdown() {
    return this.#briefing ? briefingMarkdown(this.#briefing) : null;
  }

  clear() {
    this.#claim = null;
    this.#briefing = null;
    this.#stopWatchingProgress();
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
    const badge = element("verdict");
    badge.textContent = briefing?.outcome ?? "No briefing yet.";
    if (briefing) badge.dataset.outcome = briefing.outcome;
    else delete badge.dataset.outcome;
    element("verdict-why").textContent = briefing ? OUTCOME_WHY[briefing.outcome] : "";
    element("summary").textContent = briefing?.summary ?? "";
    this.#renderProgress();
    const verdictsHost = element("checker-verdicts");
    if (briefing) verdictsHost.replaceChildren(...checkerCards(briefing));
    else verdictsHost.textContent = "No checker verdicts yet.";
    element("copy-briefing").disabled = !briefing;
    element("copy-status").textContent = "";
    const citationsHost = element("citations");
    const cards = briefing ? citationCards(briefing) : [];
    if (cards.length) citationsHost.replaceChildren(...cards);
    else citationsHost.textContent = "No citations yet.";
    // Visual-first: empty sections stay hidden until a briefing fills them,
    // so the first screen is the claim box, the stamp, and the checkers.
    element("verdicts-block").hidden = !briefing;
    element("citations-block").hidden = !briefing;
    element("tokens-block").hidden = !briefing;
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

// The sample stays hidden until the visitor asks for it: the first screen
// is the claim box and the briefing panel, not a wall of example text.
let sampleRendered = false;
element("sample-toggle").addEventListener("click", () => {
  const section = element("sample-result");
  const show = section.hidden;
  if (show && !sampleRendered) {
    renderSample();
    sampleRendered = true;
  }
  section.hidden = !show;
  element("sample-toggle").setAttribute("aria-expanded", String(show));
  if (show) section.scrollIntoView?.({ behavior: "smooth", block: "start" });
});

App.page.render();

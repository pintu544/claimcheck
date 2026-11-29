export const CLAIM_MAX_LENGTH = 4000;
export const SOURCE_MAX_LENGTH = 2000;

const element = (id) => document.getElementById(id);
const localDate = new Intl.DateTimeFormat("en-US", { dateStyle: "full" });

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
    if (sourceUrl) {
      const parsed = URL.parse(sourceUrl);
      if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
        return { ok: false, reason: "Use an absolute HTTP or HTTPS source URL without credentials." };
      }
    }

    this.#claim = { text: input.claim.trim(), source_url: sourceUrl };
    this.#briefing = null;
    this.render();
    return { ok: true, claim: structuredClone(this.#claim) };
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
      ? "Claim saved in this tab. Live checks arrive in Slice 2."
      : "";
    const briefing = this.#briefing;
    element("verdict").textContent = briefing?.outcome ?? "No briefing yet.";
    element("summary").textContent = briefing?.summary ?? "";
    const citations = briefing?.citations?.map((citation) =>
      typeof citation === "string" ? citation : citation.source_url);
    element("citations").textContent = citations?.join("\n") || "No citations yet.";
    element("tokens").textContent = briefing
      ? Object.entries(briefing.token_accounting).map(([model, tokens]) => {
        if (typeof tokens === "number") return `${model} · ${tokens} tokens`;
        return `${model} · ${tokens.prompt} prompt, ${tokens.completion} completion`;
      }).join("\n")
      : "No token usage yet.";
  }
}

export class App {
  static page = new ClaimCheckPage();
}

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

# ClaimCheck — submission pack (file ~7 Jan on Pintu go; deadline 11 Jan 2027 21:30 IST; NOT fileable until video done)

Devpost account email: 8709793486jio@gmail.com only. Nothing filed yet.

## Project title (use exactly, avoids rival-name collision)
ClaimCheck — paste a claim, 3 AIs check it

## Tagline
Three different AIs check one claim against cited evidence — and show where they disagree. Consensus is never sold as proof.

## Inspiration
A single chatbot answer hides its uncertainty. When a claim matters, you want independent checkers, quoted sources, and disagreement made visible — not one confident paragraph.

## What it does
Paste a claim (text or URL), or pick a sample. Three checker agents — three different models by default — separately search for evidence (funded Exa search) and retrieve sources. A cross-examiner compares their findings and produces a cited briefing labelled consensus, contested, single-source, or unverified. Each checker's verdict shows its quoted evidence or "No grounded evidence". The briefing exports as Markdown with untrusted text escaped. No key is needed: inference runs on ClaimCheck-funded Nebius Token Factory and evidence on funded Exa, within hourly per-visitor caps, so judges can run a full check zero-key. Bringing your own key (e.g. Otari) is an explicit opt-in only, and a visitor key never goes to peer sites or the funded route.

ClaimCheck is also an agentic website (Worldwide Agentic Web MVP Profile 0.3): it publishes an agent manifest, a resolved network file, and a consent-gated action bridge. A second site (the demo peer) can ask ClaimCheck to check a claim after the visitor approves a consent card showing the host and a request preview; private context is never shared.

## How we built it
Static site + serverless funded routes on Vercel. The checker network is declared in HOCON and built to a data-only network file; the runtime runs in the visitor's browser. Serverless functions hold the Nebius and Exa keys (env vars only, never in the browser or repo), allowlist origins and models, and cap requests per IP per hour. The three declared checker models map to three distinct Nebius models (Qwen/Qwen3-30B-A3B-Instruct-2507, deepseek-ai/DeepSeek-V4.1-Flash-1017-fast, zai-org/GLM-5.3-Flash).

## Challenges
Keeping consensus honest (agreement ≠ proof), grounding every verdict in quoted evidence, isolating visitor keys from peer calls, and making the zero-key judge path work without opening an unbounded funded route (origin/model allowlists + hourly caps).

## Accomplishments / proof
- Live: https://getclaimcheck.tech (200, verified 31 Dec 2026); demo peer https://claimcheck-demo-peer.vercel.app
- Tests 55/55 pass (re-run 31 Dec 2026)
- PartnerCheck conformance: OK from demo peer origin (front agent + 3 checkers + cross-examiner, bridge actions scoped)
- Funded routes verified live 31 Dec: Exa evidence search returned real NASA results for "Mars has two moons"; Nebius inference streamed a completion with usage; no-Origin request correctly 403
- Fixtures cover all four outcomes: consensus (Apollo 11), contested (Challenger Deep depth), single-source (NASA Mars moons wording), unverified (Beowulf composition day)

## What we learned
Disagreement is a feature: showing three verdicts side by side with citations builds more trust than one merged answer.

## What's next
More source types, claim history, and a public conformance badge for peer sites.

## Built with
Agentic Web (HOCON network, agent manifest, action bridge), Nebius Token Factory, Exa, Vercel serverless, vanilla JS.

## Links
- Live: https://getclaimcheck.tech
- Demo peer: https://claimcheck-demo-peer.vercel.app
- Repo: https://github.com/pintu544/claimcheck
- Impact artefact: IMPACT-ARTEFACT.md in repo (checker template, API/embed, 8-claim live-evidence gallery 31 Dec, honest caveats)
- Recording script: RECORDING-SCRIPT.md in repo

## Screenshots (upload in this order)
1. screenshots/final-2026-12-31/thumbnail-1200x630.png (thumbnail)
2. screenshots/final-2026-12-31/desktop.png
3. screenshots/final-2026-12-31/mobile.png
4. screenshots/qa-2026-12-27/zerokey-briefing-mobile.png (real briefing)

## Demo script (<2 min, Pintu own voice, record 5–6 Jan)
0:00 "This is ClaimCheck. Paste a claim — three different AIs check it, and you see where they disagree. No key needed."
0:10 Click sample "Challenger Deep is exactly 10,935 m" → Save claim. "I picked a contested one on purpose."
0:20 Ask assistant to check. While it runs: "Each checker searches evidence separately — funded Exa search, funded Nebius inference. Judges need no key."
0:50 Briefing lands. Point at verdicts: "Three verdicts, each with quoted evidence. They don't fully agree — so it says contested, not proven. Consensus here never means proof."
1:10 Click Copy briefing (Markdown). "The full cited briefing exports as Markdown."
1:25 Open demo peer, ask it to check "Mars has two moons", show consent card, Allow. "Another site can call ClaimCheck — only after I approve, and my keys and private context never cross."
1:50 "ClaimCheck: three checkers, cited evidence, disagreement shown. Try it at getclaimcheck.tech."
Fallback if live run is slow: cut to the pre-recorded briefing screenshot and narrate the same lines; never fake a result.

## Filing checklist (Pintu go required)
- [ ] Video recorded own voice, PUBLIC YouTube, link tested logged-out
- [ ] Confirm Otari tick: if ticked, add account email + problem/improvement feedback (seat-flagged requirement, verify on form)
- [ ] Result-first screenshots: completed Challenger briefing + consent card (current slots 1-3 are idle state — seat-flagged)
- [ ] Re-verify live 200s/403/tests on filing day; confirm Nebius/Exa balances + caps headroom for judging (search cap 40/hr/IP, ~6 searches/full check)
- [ ] Devpost signed in as 8709793486jio@gmail.com
- [ ] Title/tagline/writeup pasted from above; screenshots uploaded in order
- [ ] Live + repo links tested after filing; confirmation screenshot saved

## All-seat review 1 Jan 2027 (prep only, nothing filed)
Scores /110: Muse 89, Codex 88, Kiro 88, Cursor 84, Grok 83, Devin 89;
Antigravity unavailable (quota resets ~3 Jan, not retried). Consensus gaps:
video is biggest lever (+8), result screenshots, full 3-model gallery
briefings, peer-consent earlier in pitch, disclose shared Exa + allowlist +
hourly caps + HOCON-to-Nebius model map. Safe copy fixes applied 1 Jan;
funded 8-claim runs, screenshots, video and filing remain Pintu-gated.
Consent caveat for writeup: card previews first 140 chars; full claim text
is forwarded on Allow (README). Declared HOCON model IDs map to the three
Nebius models listed above.

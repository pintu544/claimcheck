# ClaimCheck

ClaimCheck is an agentic website for checking a claim supplied as text or a URL. Three checker agents — three different models by default — separately gather evidence through Otari search and best-effort source retrieval. A cross-examiner compares their findings and produces a cited briefing that identifies consensus, disagreement, or a single-source result. Consensus means the checkers agree; it does not prove a claim true. Claims that cannot be grounded are marked **unverified**.

The briefing panel shows each checker's verdict with its quoted evidence (or "No grounded evidence"), and **Copy briefing (Markdown)** exports the full cited briefing with untrusted text escaped.

Pick a sample such as “Mars has two moons.” or enter your own claim, then save it. Connect your own key in **AI model settings** (Otari Connect recommended) before asking the assistant for a cited briefing. ClaimCheck funds no inference, and your key never goes to peer sites.

The checker network defaults to three different models. A visitor’s global model override can make all three checks use the same model. The main page shows measured token use by model. Peer briefings mark token accounting unavailable because the peer bridge cannot access the page’s trace.

## Sites

- ClaimCheck is live at <https://getclaimcheck.tech> and the demo peer at <https://claimcheck-demo-peer.vercel.app>, both on Vercel (static, HTTPS).
- Source repository [pintu544/claimcheck](https://github.com/pintu544/claimcheck).

## Run locally

Use Node.js 22 or newer and place the upstream `cognizant-ai-labs/agentic-web` checkout at `../upstream`, pinned to `90d561d6`. From the ClaimCheck root, run these commands in separate terminals.

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
node ../upstream/skills/agentify-website/scripts/serve_site.mjs demo-peer --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` for ClaimCheck and `http://localhost:8081/` for the demo peer. Keep the two hostnames distinct because the runtime mirrors saved loopback profiles to a host-only cookie that spans ports on the same hostname.

### Bring your own key

Open **AI model settings** and start with **Otari Connect**. For manual setup, enter an OpenAI-compatible provider key, base URL, and model. The router must support browser CORS. The default chat model is `alibaba/qwen3.8-flash`. Use an Otari profile for evidence search, which calls Otari’s search endpoint. Source reads try Otari fetch first when an Otari key is configured, then direct browser fetch, which can be blocked by the source’s CORS policy.

Profiles are stored in the browser, scoped to each site origin. A tab-only setup uses session storage. The browser sends credentials to the configured provider for inference or search. Keys are kept out of peer requests, prompts, and published files. ClaimCheck funds no inference.

## Demo peer and consent

1. Save your Otari profile in **AI model settings** on the demo peer. After you allow contacting ClaimCheck, the caller hands its BYOK setup to the ClaimCheck bridge frame over a MessageChannel (in-memory only, never stored) for evidence search, so browser storage partitioning cannot hide it.
2. Enter a short claim in the demo chat, such as “Mars has two moons.” The consent card identifies ClaimCheck, shows its host, and previews the first 140 characters of the request. Review the preview and select **Allow**. **Always allow** remembers the decision for that host until reload. **Decline** skips the contact.
3. ClaimCheck’s named network runs in the demo visitor’s browser and returns the briefing to the chat. The request contains the claim text and a per-call UUID. The tool instructions exclude chat history and personal details, and the runtime shares zero private-context fields. Enter only information you intend to send because the runtime forwards the full claim request. The bridge offers two read-only evidence actions.

### Production and loopback routing

The checkout points the demo at the live ClaimCheck network (`https://getclaimcheck.tech/claimcheck`). Both the hosted demo and a local copy target it by default. The exact loopback origins stay allow-listed. To restore a fully local setup from the production-wired checkout, run these commands from the repository root, then start both local servers as shown above.

```sh
sed -i -E 's|https://[^/" ]+/claimcheck|http://127.0.0.1:8080/claimcheck|g' demo-peer/demo-peer.hocon
node ../upstream/skills/agentify-website/scripts/build_network.mjs demo-peer/demo-peer.hocon --manifest demo-peer/agent-manifest.json
```

## Agentic Web conformance

The bundle targets the **Worldwide Agentic Web MVP Profile 0.3, 18 Nov 2026**, as pinned in T-0.3 at upstream HEAD `90d561d6`. Both sites publish an `agent-manifest.json`, a resolved data-only network file (`claimcheck.network.json` or `demo-peer.network.json`), and `links.json`. ClaimCheck also publishes its action bridge. The Vercel configs grant cross-origin reads of the public metadata and network files. The bridge’s exact caller allow-list governs action access separately.

The seven §6 checks cover HTTPS publication, browser startup with the default model configuration and BYOK, internal delegation plus grounded site actions, a named second-origin network after consent, caller key and router isolation, private-context isolation, and visible refusals for invalid networks, cycles, budget exhaustion, and denied origins. The scripted suites exercise the network behavior and peer boundaries. Production HTTPS/CORS and live browser/provider behavior require separate verification.

Run the credential-free checks with Node.js 22 or newer (verified on Node.js 24).

```sh
node ../upstream/skills/agentify-website/scripts/build_network.mjs claimcheck.hocon --manifest agent-manifest.json --check
node ../upstream/skills/agentify-website/scripts/build_network.mjs demo-peer/demo-peer.hocon --manifest demo-peer/agent-manifest.json --check
node --test "tests/*.test.mjs"
```

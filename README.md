# ClaimCheck

ClaimCheck is an agentic website for checking a claim supplied as text or a URL. Three checker agents — three different models by default — separately gather evidence through web search and source retrieval (ClaimCheck-funded Exa search by default; a visitor Otari key only after an explicit opt-in). A cross-examiner compares their findings and produces a cited briefing that identifies consensus, disagreement, or a single-source result. Consensus means the checkers agree; it does not prove a claim true. Claims that cannot be grounded are marked **unverified**.

The briefing panel shows each checker's verdict with its quoted evidence (or "No grounded evidence"), and **Copy briefing (Markdown)** exports the full cited briefing with untrusted text escaped.

Pick a sample such as “Mars has two moons.” or enter your own claim, then save it, and ask the assistant for a cited briefing. **No key is needed**: ClaimCheck funds inference through Nebius Token Factory and evidence search through Exa, within hourly per-visitor limits, so judges can run a full check zero-key. A saved or connected key never overrides that default; your own provider is used only after you choose it with **Save and start** in **AI model settings**. Your key never goes to peer sites, and a visitor key is never sent to the funded route.

The checker network defaults to three different models. A visitor’s global model override can make all three checks use the same model. The main page shows measured token use by model. Peer briefings mark token accounting unavailable because the peer bridge cannot access the page’s trace.

## Sites

- ClaimCheck is live at <https://getclaimcheck.tech> and the demo peer at <https://claimcheck-demo-peer.vercel.app>, both on Vercel (static, HTTPS).
- Source repository [pintu544/claimcheck](https://github.com/pintu544/claimcheck).

## Run locally

Use Node.js 22 or newer and place the upstream `cognizant-ai-labs/agentic-web` checkout at `../upstream`, checked against upstream `0cd82ff`. From the ClaimCheck root, run these commands in separate terminals.

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
node ../upstream/skills/agentify-website/scripts/serve_site.mjs demo-peer --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` for ClaimCheck and `http://localhost:8081/` for the demo peer. Keep the two hostnames distinct because the runtime mirrors saved loopback profiles to a host-only cookie that spans ports on the same hostname.

### Funded zero-key route, and bring your own key

The manifest declares a publisher-funded router at `https://getclaimcheck.tech/byok/v1` (`llm_router.publisher_funded`). Serverless functions under `api/` hold the keys in Vercel env vars (`NEBIUS_API_KEY`, `EXA_API_KEY`, set from Doppler — never in the browser or repo): `api/byok/v1/chat/completions.js` proxies inference to Nebius Token Factory, mapping the three declared checker models to three distinct Nebius models (`Qwen/Qwen3-30B-A3B-Instruct-2507`, `deepseek-ai/DeepSeek-V4.1-Flash-1017-fast`, `zai-org/GLM-5.3-Flash`); `api/evidence/search.js` and `api/evidence/fetch.js` provide funded Exa evidence retrieval by default. Guardrails: allowlisted origins only, per-IP hourly caps, allowlisted models, bounded request size and output tokens.

To use your own provider instead, open **AI model settings**, connect or enter a key, then select **Save and start** — that explicit opt-in is the only switch away from the Nebius/Exa default. For manual setup, enter an OpenAI-compatible provider key, base URL, and model. The router must support browser CORS. The default chat model is `deepseek/deepseek-v4-flash`. An opted-in Otari profile also powers evidence search through Otari's search endpoint, with funded search as fallback if it refuses (for example a $0 balance); inference-only keys (for example Nebius) use funded evidence search. Source reads use funded retrieval by default; an opted-in Otari key tries Otari fetch first, then funded retrieval, then direct browser fetch.

Profiles are stored in the browser, scoped to each site origin. A tab-only setup uses session storage. The browser sends credentials only to the configured provider for inference or search. Keys are kept out of peer requests, prompts, and published files.

## Demo peer and consent

1. No key is needed for the demo: inference runs on ClaimCheck's funded Nebius route and evidence search on the funded Exa route. If you opt into your own Otari profile with **Save and start** in **AI model settings** on the demo peer (inference) and on ClaimCheck itself (evidence search), your key is never sent to a peer site: the ClaimCheck bridge uses only the profile saved on the ClaimCheck origin.
2. Enter a short claim in the demo chat, such as “Mars has two moons.” The consent card identifies ClaimCheck, shows its host, and previews the first 140 characters of the request. Review the preview and select **Allow**. **Always allow** remembers the decision for that host until reload. **Decline** skips the contact.
3. ClaimCheck’s named network runs in the demo visitor’s browser and returns the briefing to the chat. The request contains the claim text and a per-call UUID. The tool instructions exclude chat history and personal details, and the runtime shares zero private-context fields. Enter only information you intend to send because the runtime forwards the full claim request. The bridge offers two read-only evidence actions.

### Production and loopback routing

The checkout points the demo at the live ClaimCheck network (`https://getclaimcheck.tech/claimcheck`). Both the hosted demo and a local copy target it by default. The exact loopback origins stay allow-listed. To restore a fully local setup from the production-wired checkout, run these commands from the repository root, then start both local servers as shown above.

```sh
sed -i -E 's|https://[^/" ]+/claimcheck|http://127.0.0.1:8080/claimcheck|g' demo-peer/demo-peer.hocon
node ../upstream/skills/agentify-website/scripts/build_network.mjs demo-peer/demo-peer.hocon --manifest demo-peer/agent-manifest.json
```

## Agentic Web conformance

The bundle targets the **Worldwide Agentic Web MVP Profile 0.3, 18 Nov 2026**, checked against upstream HEAD `0cd82ff`. Both sites publish an `agent-manifest.json`, a resolved data-only network file (`claimcheck.network.json` or `demo-peer.network.json`), and `links.json`. ClaimCheck also publishes its action bridge. The Vercel configs grant cross-origin reads of the public metadata and network files. The bridge’s exact caller allow-list governs action access separately.

The seven §6 checks cover HTTPS publication, browser startup with the default model configuration and BYOK, internal delegation plus grounded site actions, a named second-origin network after consent, caller key and router isolation, private-context isolation, and visible refusals for invalid networks, cycles, budget exhaustion, and denied origins. The scripted suites exercise the network behavior and peer boundaries. Production HTTPS/CORS and live browser/provider behavior require separate verification.

Run the credential-free checks with Node.js 22 or newer (verified on Node.js 24).

```sh
node ../upstream/skills/agentify-website/scripts/build_network.mjs claimcheck.hocon --manifest agent-manifest.json --check
node ../upstream/skills/agentify-website/scripts/build_network.mjs demo-peer/demo-peer.hocon --manifest demo-peer/agent-manifest.json --check
node --test "tests/*.test.mjs"
```

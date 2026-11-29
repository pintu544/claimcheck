# ClaimCheck

ClaimCheck is an open agentic website designed to compare three independent model assessments and present a cited briefing.

**Slice 2 — three-model evidence checks and cited briefings**

From the repository root, with the upstream checkout in the sibling `upstream` directory and Node.js 22 or newer, run:

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

Open http://127.0.0.1:8080/. The form and briefing panel work independently of the assistant. The assistant uses the visitor’s provider credentials from **AI model settings**.

The bundle targets the Worldwide Agentic Web MVP Profile 0.3, 18 Nov 2026, upstream HEAD `90d561d6`.

## Linked site

The demo peer at `http://localhost:8081/` asks the published ClaimCheck network at
`http://127.0.0.1:8080/claimcheck` for a read-only cited briefing. From the repo root, run
these commands in separate terminals:

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
node ../upstream/skills/agentify-website/scripts/serve_site.mjs demo-peer --port 8081 --open-as localhost
```

1. Open `http://127.0.0.1:8080/` and save your key in **AI model settings** first. The
   evidence search runs in a ClaimCheck-origin frame and uses the profile available
   to that frame.
2. Open `http://localhost:8081/` and save the same key in **AI model settings** there.
   The two hostnames keep the loopback key cookies separate.
3. Enter a claim, for example “Mars has two moons.” The consent card names ClaimCheck,
   shows its host and previews the first 140 characters of the request. **Allow**
   starts the check. **Always allow** skips the card for that host until you reload.
   **Decline** issues no requests to ClaimCheck for that call.

The request contains the claim text and a per-call UUID. The peer assistant is instructed
to exclude chat history, page state, names, emails, phone numbers, booking codes and
credentials. Check the preview before approving. The runtime sends the full claim
request and does not filter its free text. There are no allow-listed private context fields.

ClaimCheck's network runs locally in the demo visitor's browser, on their selected
router and key. Its only shared site actions are `otari_search` and `otari_fetch`, both
read-only. The evidence search uses the separate ClaimCheck-origin profile. If browser
storage policy hides that profile from the frame, search reports that the key is
unavailable. The call costs more than the consent card's token estimate, which does
not cover the full check.

Before hosting, replace the demo's network URL in `demo-peer/demo-peer.hocon` (tool,
`link_labels` key and “How to work” line), set its `allowed_peers` to the ClaimCheck HTTPS
origin, and set the bridge's `callerOrigins` to the demo's exact HTTPS origin. Update
the ClaimCheck manifest note, rebuild both bundles and run `check_partner.mjs` against
the hosted ClaimCheck URL. Production bridge search likewise requires a profile
available on ClaimCheck's origin because key cookies are mirrored only on loopback.

Run the credential-free scripted tests with Node.js 24:

```sh
node --test "tests/*.test.mjs"
```

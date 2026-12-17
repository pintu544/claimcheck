# ClaimCheck demo peer

From the ClaimCheck repository root, run these commands in separate terminals.

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1
node ../upstream/skills/agentify-website/scripts/serve_site.mjs demo-peer --port 8081 --open-as localhost
```

Save your key in **AI model settings** on the demo at `http://localhost:8081/`.
After you allow contacting ClaimCheck, the demo hands that setup to the
ClaimCheck bridge frame in memory only, so the bridge can search even when
browser storage is partitioned. Enter a claim and approve the ClaimCheck
consent card. The demo sends the claim and its generated UUID and presents the
cited briefing in chat. Closing or reloading the page clears any **Always allow**
decision.

Before hosting, set the ClaimCheck HTTPS network URL in `demo-peer.hocon` (tool,
`link_labels` and “How to work”), put its HTTPS origin in `agent-manifest.json`
`allowed_peers`, and replace the loopback caller in
`../bridge/bridge-actions.js` with this demo's exact HTTPS origin. Update
ClaimCheck’s manifest note and rebuild both networks. See the root README for
the request and key boundaries.

# ClaimCheck

ClaimCheck is an open agentic website designed to compare three independent model assessments and present a cited briefing.

**Slice 2 — three-model evidence checks and cited briefings**

From the repository root, with the upstream checkout in the sibling `upstream` directory and Node.js 22 or newer, run:

```sh
node ../upstream/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

Open http://127.0.0.1:8080/. The form and briefing panel work independently of the assistant. The assistant uses the visitor’s provider credentials from **AI model settings**.

The bundle targets the Worldwide Agentic Web MVP Profile 0.3, 18 Nov 2026, upstream HEAD `90d561d6`.

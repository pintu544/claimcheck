# ClaimCheck prep — 29 Dec 2026 (no commit, no submit)

- Live https://getclaimcheck.tech HTTP 200, title "ClaimCheck — paste a claim, 3 AIs check it"
- Tests **55/55 pass** re-run 29 Dec (`node --test "tests/*.test.mjs"`)
- Repo HEAD `8944e37`; working tree has many modified files (visual-first redesign + P0/P1 + Otari fixes, deployed but **not committed** — selective commit needs Pintu go; never commit -a blindly)
- Deadline **11 Jan 2027 21:30 IST** (Cognizant Agentic Web), file target 7 Jan on approval
- Mean 70.4/110 keep/hold (27 Dec review)
- Zero-key judge live: Nebius default; Otari $0 BYOK explicit only; Exa evidence

## Verified 31 Dec 2026
- Live https://getclaimcheck.tech 200, correct title; repo github.com/pintu544/claimcheck 200 with description, homepage, 6 topics
- Tests **55/55 pass** re-run 31 Dec; working tree clean, HEAD `7b93ef2` (30 Dec commit — supersedes "not committed" above)
- Screenshots exist: screenshots/redesign-2026-12-27/{desktop,mobile}.png
- Nothing submitted

## Verified 31 Dec 2026 (conformance + funded routes, real keys server-side)
- `build_network.mjs --check` green for both ClaimCheck and demo-peer bundles
- Tests **55/55 pass** re-run 31 Dec
- PartnerCheck live: `check_partner.mjs https://getclaimcheck.tech/claimcheck --origin https://claimcheck-demo-peer.vercel.app` → **OK, can be called from demo peer** (front agent + 3 checkers + cross-examiner listed, bridge actions scoped)
- Funded Exa evidence search live: POST `/api/evidence/search` with allowlisted Origin returned real NASA results for "Mars has two moons"; no-Origin request correctly **403**
- Funded Nebius inference live: POST `/api/byok/v1/chat/completions` (deepseek/deepseek-v4-flash → DeepSeek-V4.1-Flash) streamed "OK" with usage; zero-key judge path works end to end at API level (full browser claim run still Pintu's demo recording)
- Budget caps in code: chat 90/hr/IP, search 40/hr/IP, fetch 40/hr/IP, max_tokens 1200, allowlisted origins/models only. In-memory per instance — friction cap, not a hard global budget; Exa/Nebius account balance itself not readable from here, but both keys proven live 31 Dec
- Name collision: site title already differentiates ("ClaimCheck — paste a claim, 3 AIs check it"); use that full name as the Devpost project title vs the rival 7 Dec ClaimCheck. No rename needed

## Remaining
1. ~~Selective commit + push~~ done 30 Dec (`7b93ef2`)
2. ~~PC conformance with real key~~ done 31 Dec (above)
3. Own-voice video <2 min (Pintu, 5–6 Jan)
4. ~~Exa balance/expiry check, durable budget cap~~ keys proven live + caps verified 31 Dec; account balance still only visible in Exa/Nebius dashboards if Pintu wants the number
5. Screenshots (qa/redesign sets exist in screenshots/)
6. ~~Name-collision subtitle~~ use full title on Devpost (above)
7. Devpost project + submission only on Pintu go ~7 Jan (Devpost email: 8709793486jio@gmail.com only)

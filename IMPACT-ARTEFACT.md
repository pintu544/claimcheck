# ClaimCheck — impact artefact (draft, 31 Dec 2026)

Who it is for: journalists, students, moderators and any site that repeats claims.
Reuse path: another agentic website calls ClaimCheck after visitor consent;
a human pastes a claim at https://getclaimcheck.tech (zero-key, funded route).

## 1. Checker template (copy into your own agentic site)
Each checker returns exactly:
```json
{"checker":"A","verdict":"supported|contested|refuted|unverified",
 "evidence":[{"source_url":"https://…","quote":"verbatim ≤240 chars","retrieved_at":"ISO-8601"}]}
```
Rules that make it trustworthy (from `claimcheck.hocon` checker_rules):
- Two searches per checker: one seeking support, one seeking contradictions/qualifications.
- Quote verbatim from your own tool results only; no evidence → `unverified`, empty array.
- Three checkers, three different models by default; cross-examiner labels the briefing
  consensus / contested / single-source / unverified. Consensus ≠ proof.
- Export briefing as Markdown with untrusted text escaped.

## 2. API / integration surface (live, verified 31 Dec 2026)
| Surface | URL | Verified |
|---|---|---|
| Site | https://getclaimcheck.tech | 200 |
| Demo peer (consent call) | https://claimcheck-demo-peer.vercel.app | 200 |
| Agent manifest | https://getclaimcheck.tech/agent-manifest.json | 200 |
| Network file | https://getclaimcheck.tech/claimcheck.network.json | 200 |
| Links | https://getclaimcheck.tech/links.json | 200 |
| Action bridge | https://getclaimcheck.tech/bridge/action-bridge.html | 200 |
| Funded models | https://getclaimcheck.tech/byok/v1/models | 200 (allowlisted Origin) |
| Evidence search | POST https://getclaimcheck.tech/api/evidence/search `{query}` | 200 allowlisted Origin; 403 no Origin |

Honest limits: funded routes are origin-allowlisted + per-IP hourly capped
(search 40/hr) so they are a judge/demo path, not a public API for third parties.
Third-party reuse today = consent-gated peer call (demo peer proves it) or fork
the repo (pintu544/claimcheck) and set your own Nebius/Exa keys. Bridge exposes
two read-only evidence actions to exact allowlisted origins only; visitor keys
and private context never cross (tests 55/55 cover decline/allow/unlisted origin).

## 3. Embed / link snippet for other sites
```html
<a href="https://getclaimcheck.tech" rel="noopener">Check this claim with 3 AIs — ClaimCheck</a>
<!-- Agentic sites: declare ClaimCheck as a peer; the visitor sees a consent
     card (host + request preview) before any call. See demo peer source. -->
```

## 4. Gallery — 8 real claims, live evidence (31 Dec 2026)
Method, honestly: each claim below was run through ClaimCheck's live funded
evidence-search route (Exa) on 31 Dec 2026; HTTP 200 for all 8. Snippets are
the route's returned highlights, truncated. This is the evidence layer, NOT a
full 3-model briefing — full briefings run in the visitor's browser at
getclaimcheck.tech (try the contested and insufficient ones there). Outcome
labels are fixture expectations from `fixtures/claims.json` style, not live verdicts.

### 1. Apollo 11 made the first crewed Moon landing on July 20, 1969.
- Expected outcome label (fixture expectation, not a live verdict): **consensus-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Apollo 11: The Moon Landing | National Air and Space Museum](https://airandspace.si.edu/explore/stories/apollo-11-moon-landing) — “# Apollo 11  The Moon Landing  On July 20, 1969, humans walked on the Moon for the first time. We look back at the legacy of our first small steps on the Moon and look forward to the next giant leap.  ...  ## The Mission     July 16, 1969  …”
  - [Apollo 11](https://nssdc.gsfc.nasa.gov/planetary/lunar/apollo11info.html) — “# Apollo 11   Launched: 16 July 1969 UT 13:32:00 (09:32:00 a.m. EDT) Landed on Moon: 20 July 1969 UT 20:17:40 (04:17:40 p.m. EDT) Landing Site: Mare Tranquillitatis - Sea of Tranquility (0.67 N, 23.47 E) Returned to Earth: 24 July 1969 UT 1…”
  - [Explorers on the Moon: Apollo 11 Landing - NASA](https://www.nasa.gov/image-article/explorers-on-the-moon-apollo-11-landing/) — “# Explorers on the Moon: Apollo 11 Landing  HQ Web Team  Jul 19, 2024  Image Article  NASA  On July 20, 1969, astronauts Neil Armstrong and Buzz Aldrin landed on the Moon in the lunar module “Eagle.” Afterward, Aldrin posed for this photo, …”

### 2. Mars has two moons, Phobos and Deimos.
- Expected outcome label (fixture expectation, not a live verdict): **consensus-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Mars Moons - NASA Science](https://science.nasa.gov/mars/moons/) — “# Moons of Mars  Mars has two moons, Phobos and Deimos. Both are thought to be captured asteroids, or debris from early in the formation of our solar system. Phobos is the larger of Mars' two moons. It orbits Mars three times a day, and is …”
  - [Mars Moons: Facts - NASA Science](https://science.nasa.gov/mars/moons/facts/) — “Asaph Hall was about to give up his frustrating search for a Martian moon one August night in 1877, but his wife Angelina urged him on. He discovered Deimos the next night, and Phobos six nights after that.  ...  | IAU Number | IAU Name | D…”
  - [Mars: Facts - NASA Science](https://science.nasa.gov/mars/facts/) — “## Moons  Mars has two small moons, Phobos and Deimos, that may be captured asteroids. They're potato-shaped because they have too little mass for gravity to make them spherical.  ...  Deimos is about half as big as Phobos and orbits two an…”

### 3. The maximum depth of the Challenger Deep is exactly 10,935 metres.
- Expected outcome label (fixture expectation, not a live verdict): **contested-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Deepest point in the sea | Guinness World Records](https://www.guinnessworldrecords.com/world-records/deepest-point-in-the-sea) — “# Deepest point in the sea  Who  Challenger Deep  What   10,935 metre(s)   Where   Guam   When   01 October 2010   The deepest point in the sea is the Challenger Deep, located beneath the Pacific Ocean about 300 km (186 mi) south-west of Gu…”
  - [Revised depth of the Challenger Deep from submersible transects; including a general metho](https://repository.library.noaa.gov/view/noaa/33477/noaa_33477_DS1.pdf) — “Deep–Sea Research I 178 (2021) 103644  Contents lists available at ScienceDirect  # Deep-Sea Research Part I  ## journal homepage: www.elsevier.com/locate/dsri  Revised depth of the Challenger Deep from submersible transects; including a ge…”
  - [Challenger Deep: the deepest point in the ocean | Royal Museums Greenwich](https://www.rmg.co.uk/stories/ocean/challenger-deep-deepest-point-ocean) — “How deep is Challenger Deep?  The average depth of the ocean is around 3.7 kilometres (or 2.3 miles). Challenger Deep is nearly three times deeper.  - Depth: around 10,935 metres (35,876 feet) - Pressure: over 1,000 times the standard press…”

### 4. The Great Wall of China is visible from space with the naked eye.
- Expected outcome label (fixture expectation, not a live verdict): **contested/false-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Great Wall - NASA](https://www.nasa.gov/image-article/great-wall/) — “# Great Wall  NASA  Apr 02, 2009  Image Article  The Great Wall of China and Inner Mongolia are featured in this image photographed by Expedition 10 Commander Leroy Chiao on the International Space Station. Despite myths to the contrary, th…”
  - [Feature](https://www.nasa.gov/wp-content/uploads/static/history/PDFs/great_wall_less_great_from_space.pdf) — “7/2/2019  ...  **Disclaimer:** This material is being kept online for historical purposes. Though accurate at the time of publication, it is no longer being updated. The page may contain broken links or outdated information, and parts may n…”
  - [Can you really see the Great Wall of China from space? | BBC Sky at Night Magazine](https://www.skyatnightmagazine.com/space-science/can-you-see-great-wall-china-from-space) — “Iain Todd  Published: December 7, 2026 at 3:52 pm  ...  Surely, given the International Space Station's position in low-Earth orbit, astronauts living and working onboard the ISS would be the perfect candidates to prove or disprove whether …”

### 5. Humans use only 10 percent of their brains.
- Expected outcome label (fixture expectation, not a live verdict): **false-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [You don't say? Brain space - Harvard Health](https://www.harvardhealth.org/mind-and-mood/you-dont-say-brain-space) — “# You don't say? Brain space    October 1, 2021    By Matthew Solan, Former Executive Editor, Harvard Men's Health Watch   It’s thought that most of us use just 10% of our brain. Is there any truth to this claim, or is it just another accep…”
  - [Do People Only Use 10 Percent of our Brains? | UAMS Health](https://uamshealth.com/medical-myths/do-people-only-use-10-percent-of-our-brains/) — “# Do People Only Use 10 Percent of our Brains?  It’s appealing to think we could be smarter if only we applied more of our brain power. Unfortunately, the idea that people only use 10% of our brains and could use more is not true. This pers…”
  - [The mythical brain | Nature Neuroscience](https://www.nature.com/articles/nn.3802) — “- Editorial - Published: 26 August 2014  # The mythical brain   Nature Neuroscience volume 17, page 1137 (2014) Cite this article  ...  Myths about the brain abound and have captured the imagination of self-help gurus, the lay public and fi…”

### 6. The exact day on which Beowulf was first composed can be established.
- Expected outcome label (fixture expectation, not a live verdict): **insufficient-evidence-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [The Transmission of "Beowulf"](https://doi.org/10.7591/cornell/9781501705113.001.0001) — “Cornell University Press eBooks. Published: 2018-01-18. Book. 7 citations.  ...  Beowulf is a foundational work of Western literature that originated in mysterious circumstances. This book addresses philological questions that are fundament…”
  - [Beowulf - World History Encyclopedia](https://www.worldhistory.org/Beowulf/) — “The date of the poem's composition is unknown and is the subject of much debate. The surviving manuscript probably dates from either the late 10th century CE or the early 11th century CE. However, the poem itself may be much older. Argument…”
  - [The date of Beowulf](http://penelope.uchicago.edu/encyclopaedia_romana/britannia/anglo-saxon/beowulf/date.html) — “> Originally, Beowulf tended to be dated as closely as possible to the events it describes. Hygelac, who is Beowulf's uncle and king of the Geats, is killed leading a raid against the Frisians (1202ff). This is the Danish king who Gregory o…”

### 7. Chandrayaan-3 landed near the Moon's south pole in August 2023.
- Expected outcome label (fixture expectation, not a live verdict): **consensus-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Chandrayaan-3 - NASA Science](https://science.nasa.gov/mission/chandrayaan-3/) — “# Chandrayaan-3  Chandrayaan-3 is an Indian Space Research Organization mission that landed near the south pole of the Moon on Aug. 23, 2023. The mission includes a lander and a rover. India plans to demonstrate end-to-end landing and rovin…”
  - [India’s Chandrayaan-3 successfully lands on the Moon](https://www.esa.int/articles/about-us/directorates/operations/india-s-chandrayaan-3-successfully-lands-on-the-moon) — “# India’s Chandrayaan-3 successfully lands on the Moon    ARCHIVE CONTENT 23 AUG. 2023 publication date   The Indian Space Research Organisation (ISRO) has successfully landed its Chandrayaan-3 Lander Module on the surface of the Moon.   Mo…”
  - [Chandrayaan-3: India makes historic landing near Moon's south pole - BBC News](https://www.bbc.co.uk/news/world-asia-india-66594520) — “# Chandrayaan-3: India makes historic landing near Moon's south pole  23 August 2023  By Geeta Pandey  BBC News, Delhi  India has made history as its Moon mission becomes the first to land in the lunar south pole region.  With this, India j…”

### 8. The Eiffel Tower is taller in summer than in winter.
- Expected outcome label (fixture expectation, not a live verdict): **consensus-expected**
- Live evidence search 31 Dec 2026 via funded route: HTTP 200, source `exa`
  - [Why does the Eiffel Tower change size? - The Eiffel Tower](https://www.toureiffel.paris/en/news/history-and-culture/why-does-eiffel-tower-change-size) — “Over its 131-year history, the Eiffel Tower has gotten taller thanks to radio and television antennas. But in addition to this new equipment added at the top, its metal structure gains or loses a few centimeters throughout the year. We’re h…”
  - [The Eiffel Tower Grows During Summers, Shrinks in Winters. Here's Why | Snopes.com](https://www.snopes.com/fact-check/eiffel-tower-grows-summer-shrinks-winter/) — “## The monument responds to seasonal temperatures, contracting a few millimeters when it's cold and expanding when it's warm.  ### Madison Dapcevich   ### Published Jan. 7, 2025      Image courtesy of Getty Images    Paris’ Eiffel Tower gro…”
  - [The Eiffel Tower gets bigger every summer – here’s why](https://theconversation.com/the-eiffel-tower-gets-bigger-every-summer-heres-why-261904) — “Published: August 6, 2025 5:11am EDT  ...  However, as temperatures rise during the summer months, the Eiffel Tower grows even taller than its original design.  ...  All of these structures grow when the temperature of the material increase…”
## Reading the gallery
- Consensus-expected (Apollo 11, Mars moons astronomy claim, Chandrayaan-3, Eiffel Tower):
  independent sources agree with quoted dates/wording.
- Contested (Challenger Deep): sources give ~10,935 m with method-dependent
  uncertainty — "exactly" is the part checkers should contest.
- Contested/false (Great Wall, 10% brain): authoritative sources debunk;
  a good briefing labels it refuted/contested per checker; unanimous refutation is consensus (checkers agree it is false), never sold as proof of the claim.
- Insufficient (Beowulf exact day): sources say composition date is unknown/
  debated — correct output is unverified, not a guessed date.

## Honest caveats (all-seat review, 1 Jan 2027)
- Independence = three different models assessing separately; evidence search
  is one shared funded Exa route, so checkers can cite identical sources.
- Mars gallery claim ("Mars has two moons") differs from the single-source
  fixture about NASA page wording; labels are kept apart deliberately.
- Peer reuse today is allowlist-only (demo peer + loopback); a new site needs
  its origin allowlisted or a fork with its own keys — not open self-serve.
- Journalist beat: "exactly 10,935 m" → publishable wording is "about
  10,935 m, method-dependent" — that correction is the product's value.
- Next proof owed: full 3-model briefings for these 8 claims (funded-run
  approval + browser run), replacing evidence-only gallery rows.

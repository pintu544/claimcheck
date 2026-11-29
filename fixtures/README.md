# Claim fixtures

The fixed reference time is `2026-11-29T12:00:00Z`. Each `claim_id` is an immutable identifier for one fixture in `claims.json`. Read the file as a snapshot keyed by `claim_id`. Replace entries by key on refresh so reading the snapshot twice leaves four entries.

`expected_outcome` describes the scenario for later tests. Slice 1 does not run these claims or populate the briefing from fixture data. A `null` source means the fixture supplies no stable source supporting the claim.

The contested case uses competing published measurements. Compare the [pressure-derived estimate](https://repository.library.noaa.gov/view/noaa/33477) with the [multibeam survey and comparison of estimates](https://www.nature.com/articles/s41597-026-08267-z).

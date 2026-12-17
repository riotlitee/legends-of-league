# Simulation engine and rulesets

The engine (`packages/sim`) is pure TypeScript with no DOM and no I/O. The same code runs in
browser Web Workers for the Simulation Studio and in Node for tests and precomputed odds.
`packages/data` loads the dataset and rulesets and adapts them into engine inputs.

## Building blocks

| Layer        | What it does                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `rng`        | Seeded xoshiro128\*\*. `Math.random` is banned in the package by lint, so a seed always reproduces a run.                           |
| `model`      | `MatchupModel.pGame(a, b)`, the chance that `a` wins one game. Game-level Elo with region-mean starts and between-event regression. |
| `series`     | Exact Bo-N win probability and game-by-game series play.                                                                            |
| `formats`    | Swiss, GSL group, round robin (with tiebreakers), single and double elimination, and parallel groups.                               |
| `ruleset`    | Zod-validated JSON that chains stages and maps final buckets to placements.                                                         |
| `resolver`   | Supplies known facts: locked results (actual or user-picked) and fixed draws. Everything else is drawn or simulated.                |
| `replay`     | A resolver backed by recorded series. Strict mode requires every match and draw to come from the record.                            |
| `montecarlo` | Many seeded runs, aggregated into placement, championship and stage-reach shares.                                                   |

## Rulesets (`rulesets/*.json`)

A ruleset lists the editions it describes, then its stages in order. Each stage has a
`format`, plus `entrants` that come from the edition's direct entries (`{ "entry": true }`) or
from an earlier stage's bucket (`{ "stage": "play-in", "bucket": "qualified" }`). `placements`
maps terminal buckets to final places.

Each format produces these buckets:

| Format              | Buckets                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `swiss`             | `qualified` (best record first), `eliminated`, and `qualified:3-1`, `eliminated:2-3`, …                        |
| `gsl`, `groups`     | `qualified`, `eliminated`, `qualified:1`, `qualified:2`, `eliminated:3`, `eliminated:4` (merged across groups) |
| `roundRobin`        | `qualified` (top `advance`), `eliminated`, `rank:1`, `rank:2`, …                                               |
| `singleElimination` | `champion`, `eliminated:final`, `eliminated:semifinal`, `eliminated:quarterfinal`, …                           |
| `doubleElimination` | `champion`, `eliminated:grand-final`, `eliminated:lower-final`, `eliminated:lower-round-1` … `-3`              |
| `series`            | `winners`, `losers` (in pair order)                                                                            |

Swiss uses `bestOf.decisive` when a match can decide advancement or elimination. With
`rematches: "avoid"` (the default), a rematch is only legal when every possible draw of the
pool has one. `"allow"` exists for editions whose real draws had avoidable rematches (Worlds
2023). A `series` stage plays standalone series between entrants chosen by index (`pairs`),
which covers last-chance qualifiers, play-in finals and crossed qualifiers. Round robin
applies its `tiebreakers` after series wins: `headToHead`, `headToHeadGameDiff`, `gameDiff`,
`gameWins`. Whenever a tie splits, each smaller group restarts the list. Ties that survive
every tiebreaker are drawn at random, which is an error in replays.

### Tiebreaker games (2017–2022 groups)

With `tiebreakerGames.positions`, a tie that spans one of those positions (`2` means a tie
across 2nd/3rd) is played off with Bo1 games. Other ties stay **shared**, and entrants carry a
`rank` range such as `[3, 4]`. The bracket depends on how many teams are tied:

- **Two teams:** one game.
- **Three teams:** if the tie's top spot matters, a bye bracket (two play, the winner meets
  the bye team, and the first loser finishes last). If only the lower cut-off matters, the
  top seed takes the higher spot and the other two play once.
- **Four teams:** two games and a final, with the losers sharing the remaining places.

Who gets the bye was decided by game times, which Leaguepedia doesn't record. Replays read it
from the recorded tiebreaker games, and forward simulations draw it at random.
`legsBySize` lets a smaller group meet more often (MSI 2021–2022's three-team group played
each opponent four times).

### Draws and placements

- **`series` with `draw: "halves"`** draws the first half of the entrants against the second
  half, keeping group mates apart. Example: play-in group winners against the other groups'
  runners-up.
- **`singleElimination` with `groupDraw`** puts group winners against other groups'
  runners-up, with each group's teams in opposite halves.
- **A placement rule with `split: "rank"`** hands out its range in tiers of finishing
  position, so tied teams share places (Worlds 2017: 3rd places 9th–11th, a 3rd/4th tie
  12th–13th, 4th places 14th–16th). **`split: "wins"`** tiers by wins instead, which matches
  how Leaguepedia placed the MSI 2019 play-in.
- **Bracket order in replays:** when a replay starts a bracket, it orders the first round by
  who met whom later, using each winner's earliest later meeting. Schedule order is not always
  bracket order (Worlds 2017, 2020). While the later rounds aren't set (an event in progress),
  the order must fit whatever later series are known and the seeding: the standard bracket,
  group mates in opposite halves (`groupDraw`), undefeated Swiss teams in opposite halves
  (`swissKnockout`). Among the orders that qualify, schedule order wins if it is one of them,
  since it usually is the bracket's; otherwise one is drawn.

## Replays: how rulesets are verified

`packages/data/test/replay.test.ts` replays **every imported edition** against its ruleset in
strict mode, and fails in each of these cases:

- An imported edition has no ruleset.
- The engine asks for a match or draw that never happened.
- A series length differs from the ruleset (for example, a Swiss decider that wasn't Bo3).
- A recorded series goes unused.
- The final placements differ from `results.json`.
- A bracket with `standard` seeding was not actually drawn that way. This also checks the
  preceding stage's ranking and tiebreakers.

This replaces the "ruleset replay inside the import" from the original plan. The engine is
TypeScript, so CI checks replays across the whole dataset on every PR, data PRs included.

An edition still being played (`live` or `upcoming`) is replayed with `inProgress`: the
resolver is lenient, and whatever hasn't been recorded is played out with coin flips. The test
then checks that every played series was used, and that each place decided so far matches
`results.json`. Series that are scheduled but not played (`ScheduledSeries`, no score) fix
pairings only. A simulated match consumes its scheduled series, so it is never offered again as
a later pairing.

Draws (Swiss rounds, groups, bracket positions) come from the recorded series. A team's next
unplayed series in a stage defines its pairing, and the engine checks that pairing is legal:
same record, no rematch, and so on.

Groups and their names come from the recorded draw (`groups.json`, passed as `draws`) when there
is one. A strict replay fails if the draw disagrees with the series, for example two teams drawn
apart who played each other in the stage. Without a draw, the groups are the sets of teams that
played each other, lettered A, B, ... in the order they first played; those letters may not be
the real ones. Early in a stage in progress, those sets are more than the groups: each set then
stays in one group, and the rest are drawn around them into groups of the format's sizes. The
Studio keeps the real draw for kept stages and for the stage it simulates from,
as long as that stage's teams are the ones drawn.

## What forward simulation does not model yet

Real draws follow constraints the engine doesn't encode yet: Swiss round-1 seed pools, region
protection, and the exact post-Swiss knockout draw. Forward simulations draw these at random,
except that undefeated Swiss teams are kept apart and face 3-2 teams. Each ruleset's `notes`
say what is approximate.

Region protection exists as an opt-in, `separateRegions: true` on `swiss` (round 1 only),
`groups` (a group draw the resolver doesn't fix) and drawn brackets (any seeding but
`standard`). No ruleset sets it, so replays and default simulations are unchanged; the Studio
turns it on as a draw experiment. Swiss round 1 pairs every team across regions whenever no
region has more than half the teams; groups spread each region as evenly as the group sizes
allow; brackets redraw up to 100 times for a first round with no same-region pair, keeping
their own rule (group mates apart, undefeated teams apart) first. It is a rule of thumb, not any
event's exact rules, and pools are still not modelled (`regions.ts`).

## Ratings and calibration

`ratingsBefore(games, date)` builds Elo only from games before an event, so pre-event odds
never use the event's own results. `packages/data/test/calibration.test.ts` predicts every
recorded game from earlier games only, and prints its scores. Over all 29 editions (2,296
games, December 2026), Elo reaches a Brier score of 0.217 and log-loss of 0.623, against 0.250
and 0.693 for a coin flip. That is a real but modest edge: teams meet internationally only a few
times a year, so ratings carry little history into each event.

`ratingsHistory` (`packages/data/src/ratings.ts`) walks the archive once and gives every played
series its pre-match ratings and Bo-N win chance, and every edition its ratings going in and
coming out, each from games strictly before it (a series' cutoff is the earliest of its start and
its games' starts, since some games are dated before their series). It rates organizations, so a
rebrand keeps its rating, except for organizations that sent two teams to one edition. Its
results match `ratingsBefore` read through `EloBook.ratingAt` (tested). The stats pages
`/stats/rankings/` and `/stats/upsets/` are built from it.

## Simulation Studio (`/simulate/`)

The Studio runs the same engine in the browser, under `apps/web/src/studio/`.

- **Data:** for each edition, the build writes `/simulate/data/<edition>.json`
  (`lib/studio-data.ts`). It contains the ruleset, the participants, the recorded series and
  placements, pre-event Elo (from games before the edition only) and precomputed pre-event
  odds (2,000 seeded runs).
- **Scenario** (`scenario.ts`): the edition, seed, the stage to simulate from, picked winners
  and rating overrides. It's validated with zod and stored base64url-encoded in the URL hash
  (`#s=…`), so a link reproduces the exact simulation. `#ed=<edition>` opens an edition with
  defaults. Scenarios can also be exported and imported as JSON.
- **Resolver** (`setup.ts`): stages before the "simulate from" stage replay their real
  results through a lenient `ReplayResolver`. Picks then apply to the remaining matches, and
  can never override a real result. Everything else is simulated.
- **Live editions:** "simulate from" also offers **Now**, the default for a live edition. It
  keeps every real result so far plus the known pairings of upcoming series. The payload adds
  those scheduled series and a precomputed **live forecast**: 2,000 runs of the default
  scenario, shown until you run your own. Edition pages show played matches from the replay
  and upcoming ones as Leaguepedia labels them, and never show anything simulated.
- **Monte Carlo** runs in a Web Worker (`worker.ts`) in chunks of 250 seeded runs. Chunks
  report progress and merge exactly, so the page stays responsive. An e2e test checks that the
  main thread never stalls during a 10,000-run batch.
- **Placements:** the odds table sketches each team's final-place distribution, and a panel
  beside it gives the selected team's share of each place, with a table of every team's shares.
  Shared places stay one range (3rd–4th). Where shared ties make ranges overlap (2013–2022
  groups: 9th, 9th–11th, 10th–15th, …), they merge into one tier (9th–16th) that lists the exact
  ranges (`placements.ts`).
- **Format and draws** (`alternatives.ts`, `SetupSection.tsx`): two what-ifs, stored as
  optional scenario fields (`format`, `draw`), so older links and saves load unchanged.
  - _Another format_ runs the edition's field, with its pre-event ratings, through the format of
    another edition (`format` names that edition). `/simulate/formats.json` lists every
    distinct format (stages, placements and entry counts per stage; about 30 KB, 2 KB gzipped)
    and is fetched only when the options are opened or a scenario names a format.
    `fitField` (`packages/sim/src/transplant.ts`) never adds or drops a team: a field the size
    of the format's whole field takes its entry slots in the edition's own seeding (`seedOrder`:
    teams that entered at a later stage first, then pre-event Elo; the archive has no region
    seeds), with the best seeds in the latest entry stage. A smaller field enters at the first
    later stage that plays exactly as many teams, if every later stage takes its teams from
    there on, that stage doesn't seed from earlier results (Swiss or group knockouts) and the
    skipped stages only held the lower places (Worlds 2014–2016's 16 teams start at the 2023+
    Swiss stage or the 2017–2022 group stage). Formats that can't take the field are listed with
    the reason; Worlds 2024's 20 teams, for one, fit no other format. Another format has no
    real results, so it simulates from the start; picks and kept stages are cleared, rating
    overrides stay. Real places are hidden from its odds.
  - _Draws_: brackets not drawn at random can be (a random knockout instead of Swiss-record,
    group-draw or standings seeding), and region protection can be switched on. Draws for
    stages kept real stay real.
  - Either change is run twice, as changed and as the edition was set up (same seed, ratings
    and, for draws, picks), and the odds table shows each team's change in percentage points
    under Champion and Top 4. The banner names what changed.
- **Labelling:** a persistent banner marks the page as simulated, and every match shows
  whether it is _Real_, _Picked_ or _Sim_.

## Cross-era comparisons

`eraDominance` (`packages/data/src/eras.ts`) measures each team at each edition (a _run_) only
against that edition's field, because raw Elo from different years isn't comparable: the rating
pool and its spread change (early fields sit close together). From `ratingsHistory`, it gives the
run's series and game records (forfeits count as series, not games), its rating going in against
the field's mean and best other team, in points and in standard deviations of the field, and a
**performance rating**: the rating at which its expected wins against the opponents it played, at
their pre-series ratings, equal the games it won, with two imaginary even games against the
field's mean so perfect or short runs stay finite. The headline is that performance minus the
field's mean, shown as the chance of beating the field's average team in one game. The first
edition has no earlier games, so its field-relative measures are left empty. `/stats/eras/` ranks
runs of at least 8 games by it and compares any two. Its head-to-head puts two runs on one scale by
assuming the two fields' average teams were equally strong, which nothing in the data can check,
so the page labels it as speculative; nothing from it goes into `data/`.

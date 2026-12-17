# Data ingestion

`lol-ingest` (in `ingest/`) turns provider data into the canonical files under `data/`. Every
change reaches `main` through a pull request, so a failed or questionable import never touches
published data.

## Pipeline

For each edition selected from [`data/editions.yaml`](../data/editions.yaml):

1. **Fetch.** One snapshot of every Leaguepedia table the edition needs: schedule, games,
   drafts, player stats, rosters, group draws, results, team and player metadata. Requests are throttled
   and paged (500 rows per request, in a stable order). Rate limits, server errors and network
   failures are retried with backoff, waiting at least as long as a `Retry-After` header asks.
   Queries assert the bot login (`assert=user`), so an expired session logs in again instead of
   continuing as an anonymous user.
2. **Normalize** into canonical records with stable IDs. Teams and players not yet in
   `data/entities/` are proposed as new entities in the same PR. Unknown values stay empty:
   Vikings Esports has no tag on Leaguepedia, so its `shortName` is absent rather than guessed.
   Group draws (`TournamentGroups`) are matched to a stage by the series their teams played;
   a group whose teams aren't decided yet, or haven't played, is recorded as a gap.
3. **Validate.**
   - References: every team, player and region exists.
   - Series: the winner matches the score, Bo-N scores are complete, and game winners add up
     to the series score.
   - Games: sides agree with player stats.
   - Completed editions have every result.
   - Errors stop the run before anything is written. Warnings go in the report.
4. **Correct.** Reviewed corrections from `data/overrides/<edition>.yaml` are applied to the
   normalized records (see [Corrections](#corrections)), and the result is validated.
5. **Merge** with the committed edition:

   | Situation                             | Default                     | With `--force` |
   | ------------------------------------- | --------------------------- | -------------- |
   | New record                            | added                       | added          |
   | Changed record, still `provisional`   | updated                     | updated        |
   | Changed record, `verified`            | **blocked**, old value kept | updated        |
   | Record the provider no longer returns | **blocked**, kept           | removed        |

   Records of completed editions are `verified`; records of upcoming or live editions are
   `provisional`. Blocked changes are listed in the report and labelled on the PR. They are
   never written, so the rest of the import is unaffected. A difference that only a correction
   makes, while the provider's own record is unchanged, is applied without `--force`.

6. **Write** atomically. The edition is written to a staging directory and swapped into place,
   along with a log in `data/_meta/import-runs/`. Output is deterministic, so re-running against
   unchanged provider data produces no diff and no PR.

## Running locally

Copy `.env.example` to `.env` and fill in a Leaguepedia bot password. Create it at
Special:BotPasswords with the Cargo grant. Anonymous Cargo queries are rate-limited to the
point of being unusable. Then, from `ingest/`:

```sh
uv run --env-file ../.env lol-ingest run --tournament worlds --year 2024 --op dry-run
uv run --env-file ../.env lol-ingest run --tournament worlds --year 2024 --op import
uv run lol-ingest run --op validate   # offline, checks everything committed
```

| Operation  | Fetches                    | Writes |
| ---------- | -------------------------- | ------ |
| `dry-run`  | yes (uses the local cache) | no     |
| `import`   | yes (uses the local cache) | yes    |
| `refresh`  | yes (always re-fetches)    | yes    |
| `validate` | no                         | no     |

Provider responses are cached in `.cache/leaguepedia/`. Delete the folder, or use `refresh`, to
see provider updates. Reports are written to `.cache/reports/report.{md,json}`.

Every operation that fetches (`refresh` included, which bypasses the response cache) also saves
each edition's raw snapshot, all the Leaguepedia rows it was normalized from, to
`.cache/snapshots/<edition>-<hash>.json` (`--snapshot-dir` to change it). `<hash>` is the
first 12 characters of the report's snapshot hash, and the file's SHA-256 is the full
`snapshotSha256`, so a data PR can be traced to exactly what the provider returned. Like the
response cache, snapshots are raw source data and are never committed.

## GitHub Actions

The **Data import** workflow (`.github/workflows/ingest.yml`, manual trigger) takes these
inputs: tournament, year, operation, provider, force (which requires typing a confirmation
phrase), status (only editions with that status) and auto-merge.

- It runs the CLI with the `LEAGUEPEDIA_BOT_*` secrets, without a response cache, so it
  always sees current provider data.
- The report goes to the job summary. The report, raw responses and edition snapshots are
  uploaded as an artifact for 30 days.
- For `import` and `refresh` with changes, it opens a PR on `data/<tournament>-<year>-<run>`,
  using the report as the description, and closes older open PRs for the same selection.
- Labels: `data`, plus `blocked-changes` or `modifies-verified` when they apply.

CI runs on PRs opened with the default `GITHUB_TOKEN` wait for approval ("action required"), so
the workflow approves the PR's run once it appears. A run dispatched on the same commit would
not count as the PR's required checks. A GitHub App (the `DATA_BOT_APP_ID` variable and `DATA_BOT_PRIVATE_KEY`
secret) is used instead when configured.

With auto-merge on, the PR merges itself once CI passes, but only if the report's
`autoMergeSafe` is true: no errors, nothing forced, no edition finished, and no blocked changes
on a completed edition. Anything else waits for review and is assigned to the repository owner.

Blocked changes on a live or upcoming edition don't hold up the merge: they are left out of the
files, reported again on every run, and listed on the `edition-completed` PR, which is where to
resolve them (with `force`, once the provider is confirmed right). Holding the live PRs for them
instead stalled Worlds 2026 from its quarterfinals to its final.

## Live events

An edition's lifecycle in `data/editions.yaml` is `upcoming` → `live` → `completed`. Upcoming and
live editions are imported as `provisional`, so the schedule appearing, results filling in,
rounds being drawn and places being decided all apply as ordinary updates.

- An `upcoming` edition becomes `live` when an import finds its first result. That PR can
  auto-merge: it is the expected next step.

- Series whose teams aren't decided yet (`TBD` or empty on Leaguepedia) are skipped and listed
  as gaps, and so are placements without a team. They arrive on a later run.
- A series with no length (`BestOf`) on Leaguepedia is never assumed to be a Bo1. A finished
  series that wasn't forfeited takes its length from the winner's score (3 wins: a Bo5). An
  unplayed one is skipped as a gap, and any other is an error.
- The **Live sync** workflow (`.github/workflows/live-sync.yml`) runs twice an hour. It calls
  the import workflow with status `active`, operation `refresh` and auto-merge on:
  - every run while an edition is live, or upcoming with its start date reached;
  - once a day (06:07 UTC) while editions are only upcoming, since a schedule posted weeks
    ahead rarely changes and each import is a dozen Leaguepedia queries;
  - and whenever it is started by hand.

  Live PRs use the `data/live-<run>` branches and supersede each other. Branches of auto-merged PRs
  aren't deleted by GitHub, so the weekly upkeep deletes `data/` branches without an open PR.

- Auto-merges are made with the default token, whose pushes don't trigger the deploy workflow,
  so each live sync run also dispatches a deploy when `main` has changed since the last one.
  The site, its live forecast included, is at most about half an hour behind the data.
- When the event is over (every participant placed, every series played), the live import
  re-imports it as `completed`, so its records are promoted to `verified`, and only once that
  succeeds sets its status in `data/editions.yaml` (a failed re-import leaves it `live`). The
  status edit changes that one line and nothing else, checked before the file is written. That PR is labelled `edition-completed`, assigned to the repository
  owner, and never auto-merges: review the final results and merge it.
- If an edition is still `live` more than two days after its end date (the sync stalled, or its
  `edition-completed` PR is waiting), the site shows it as **Results pending** with the date of
  its last import, instead of claiming it is in progress. The live sync rebuilds the site daily
  while an edition is live so that this takes effect, and its `overdue` job fails once a day
  (06 UTC) until the edition is completed, so GitHub notifies you. The live sync pauses while it is open, so it is not
  superseded. From then on, changes need review like any other verified data. (Setting the
  status by hand and running an import does the same.)

The repository needs **Allow auto-merge** enabled in its settings for live PRs to merge
themselves.

## Corrections

Fix wrong data on Leaguepedia when you can: the next import picks it up. For what can't be fixed
there, a reviewed correction in `data/overrides/<tournament>-<year>.yaml` (the edition's slug in
`data/editions.yaml`) changes the records on every import:

```yaml
# An illustration of the format, not a real correction.
corrections:
  - id: worlds-2024-final-patch # unique across every file; provenance refers to it
    author: your-github-name
    date: "2026-12-17"
    reason: Why Leaguepedia's value is wrong, and what the source shows.
    sources: [https://example.org/patch-notes] # at least one, so it can be checked
    set:
      record: series:ser:worlds-2024-knockout-finals-01
      fields:
        patch: { from: "14.18", to: "14.19" } # camelCase, as in the JSON files
```

A correction does exactly one of these:

- `set` changes fields of a record. `from` is the provider's value it replaces (`null` for an
  empty field). If the provider later has another value, the import stops with
  `correction-stale` instead of hiding the change. If the provider has the corrected value, the
  report warns `correction-redundant`, and the correction can be deleted.
- `add` adds a record the provider lacks, under its kind: `series`, `game`, `stats`, `roster`,
  `group` or `placement`. It is an error (`correction-conflict`) once the provider has a
  different record with the same key.
- `remove` takes out a record by its key.

Record keys are the ones in `provenance.json`. Values are checked like any provider record, and
the edition is validated after corrections. A corrected record's provenance lists the
correction IDs, and `providerHash` keeps the provider's version, so later provider changes to
other fields are still blocked as usual. The site marks corrected records on the edition and
match pages.

To make one: open a PR that adds the correction. CI's `validate` warns `correction-pending`
until an import writes it; after merging, run the import workflow with `refresh` for the
edition (live editions pick it up on the next live sync). That data PR lists the corrections it
applied, and for a completed edition it waits for review. Deleting a correction restores the
provider's value on the next import, the same way.

## Organization lineage

Imports create one organization per new team identity, so a rebrand (SK Telecom T1 → T1) starts
out as two organizations. `lol-ingest lineage` fixes that from Leaguepedia's `TeamRenames`
table, following chains through names that never played internationally (Samsung Galaxy →
KSV → Gen.G):

- `rename` and `rebrand` put identities under one organization: the one of the most recently
  named identity. Organizations left without identities are removed.
- `acquire` keeps the organizations apart and records an `acquisition` link on the buyer.
- Other verbs (`partner`) are listed in the report and ignored. The table's misspellings
  (`acuire`, `reband`) and casing are accepted.

Stats count titles and records per organization, so this decides whose history is whose. It
runs weekly in the **Weekly upkeep** workflow (`.github/workflows/discover.yml`), which opens a
PR labelled `lineage` only when Leaguepedia has new renames. That PR never auto-merges, and the
weekly run skips while it is open. To run it yourself: `uv run --env-file ../.env lol-ingest
lineage` (add `--write` to apply), or the import workflow with operation `lineage`.

## Adding an edition

New editions of Worlds, MSI and First Stand are drafted for you. The **Weekly upkeep**
workflow (`.github/workflows/discover.yml`, Mondays) runs `lol-ingest discover`, which reads
Leaguepedia's `Tournaments` table. For each unregistered edition that starts within 60 days, it
copies the tournament's previous edition: its stages, each page's tab mapping (matched by page
name, such as `/Main Event`) and its ruleset, marked as a draft. It opens a PR labelled
`new-edition` that lists the tabs Leaguepedia has so far, against the copied mapping. Formats
change most years, so review it:

- Fix the stages, the tab mapping and the ruleset where the format changed, and remove the
  ruleset's DRAFT note.
- Pages with no counterpart in the previous edition get a guessed mapping and are flagged.
- Run a `dry-run` of the edition to catch new region spellings.

The PR never auto-merges, and discovery skips its weekly run while it is open, so your fixes on
its branch are kept. Locally: `uv run --env-file ../.env lol-ingest discover` (add `--write` to
apply). Once merged, the live sync takes it from there.

To add an edition by hand (or another tournament):

1. Add it to `data/editions.yaml`: stages, the Leaguepedia pages, and how each page's schedule
   tabs map onto stages.
2. Make sure every Leaguepedia region code it uses maps to exactly one region in
   `data/entities/regions.json` for that date. Unmapped codes fail the import.
3. Run a `dry-run`, review the report, then `import`.
4. Add its ruleset under `rulesets/`. For an edition still being played, the replay test checks
   what has been played so far (see `docs/simulation.md`).

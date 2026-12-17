/**
 * Data shaping for the cross-era page. Pure: it takes the era measures from `@lol/data` and
 * label callbacks, not the archive, so it can be tested on small inputs.
 */
import { type EraDominance, type TeamEdition, idSlug, mostDominant, placeText } from "@lol/data";
import type { EraEdition, EraPayload, EraRun } from "../stats/eras";

/** Runs shorter than this many games stay off the leaderboard: too few games to tell. */
export const MIN_GAMES = 8;
/** Runs on the leaderboard. */
export const TOP_RUNS = 25;
/** Events in the clearest-favourites table. */
export const TOP_FAVOURITES = 10;
/** The pair the comparison opens on, when both are in the archive. */
export const INITIAL_PAIR = [
  ["ed:worlds-2015", "team:sk-telecom-t1"],
  ["ed:worlds-2024", "team:t1"],
] as const;

export function runId(row: Pick<TeamEdition, "edition" | "team">): string {
  return `${idSlug(row.edition)}/${idSlug(row.team)}`;
}

export interface TeamLabel {
  name: string;
  /** Region abbreviation. */
  region: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function toRun(row: TeamEdition, edition: number, label: TeamLabel): EraRun {
  return {
    id: runId(row),
    edition,
    ...label,
    place: placeText(row.place),
    series: [row.series.wins, row.series.losses],
    games: [row.games.wins, row.games.losses],
    before: Math.round(row.before),
    rank: row.rank,
    debut: row.debut,
    ...(row.aboveField === undefined ? {} : { aboveField: Math.round(row.aboveField) }),
    ...(row.z === undefined ? {} : { z: round2(row.z) }),
    ...(row.gapToNext === undefined ? {} : { gapToNext: Math.round(row.gapToNext) }),
    ...(row.opposition === undefined ? {} : { opposition: Math.round(row.opposition) }),
    ...(row.performanceGap === undefined ? {} : { performanceGap: Math.round(row.performanceGap) }),
  };
}

/** Best place first; teams without a place last. */
const byPlace = (a: TeamEdition, b: TeamEdition) =>
  (a.place?.[0] ?? Infinity) - (b.place?.[0] ?? Infinity) ||
  (b.performanceGap ?? -Infinity) - (a.performanceGap ?? -Infinity) ||
  a.team.localeCompare(b.team);

/**
 * The comparison tool's payload. `editions` come in archive order (oldest first) with their
 * IDs; the payload lists them newest first.
 */
export function eraPayload(
  dominance: Pick<EraDominance, "teams">,
  editions: readonly (EraEdition & { id: string })[],
  label: (row: TeamEdition) => TeamLabel,
  teamBase: string,
): EraPayload {
  const newestFirst = [...editions].reverse();
  const runs = newestFirst.flatMap((edition, index) =>
    dominance.teams
      .filter((row) => row.edition === edition.id)
      .sort(byPlace)
      .map((row) => toRun(row, index, label(row))),
  );
  const ids = new Set(runs.map((run) => run.id));
  const wanted = INITIAL_PAIR.map(([edition, team]) => runId({ edition, team }));
  const [first, second] = mostDominant(dominance.teams, MIN_GAMES).map(runId);
  const [wantedFirst, wantedSecond] = wanted;
  const initial: [string, string] =
    wantedFirst && wantedSecond && ids.has(wantedFirst) && ids.has(wantedSecond)
      ? [wantedFirst, wantedSecond]
      : [first ?? runs[0]?.id ?? "", second ?? runs[1]?.id ?? ""];
  return {
    editions: newestFirst.map(({ name, fullName, rankings, teams }) => ({
      name,
      fullName,
      rankings,
      teams,
    })),
    runs,
    initial,
    teamBase,
  };
}

/**
 * Events by the top-rated team's lead over the second going in, in standard deviations of the
 * field, biggest first.
 */
export function clearestFavourites(
  teams: readonly TeamEdition[],
  count = TOP_FAVOURITES,
): (TeamEdition & { gapToNext: number; gapToNextSd: number })[] {
  return teams
    .filter(
      (row): row is TeamEdition & { gapToNext: number; gapToNextSd: number } =>
        row.gapToNext !== undefined && row.gapToNextSd !== undefined && row.gapToNext > 0,
    )
    .sort((a, b) => b.gapToNextSd - a.gapToNextSd || a.edition.localeCompare(b.edition))
    .slice(0, count);
}

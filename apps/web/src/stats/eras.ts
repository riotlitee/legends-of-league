/**
 * The cross-era page's data and formatting, shared by the static page and the comparison island.
 * Client-safe: no archive access here (see `lib/eras.ts` for the build-time shaping).
 */
import { eloWinProbability, seriesWinProbability } from "@lol/sim";

/** One edition, for labels and links. */
export interface EraEdition {
  /** "Worlds 2015". */
  name: string;
  /** "2015 World Championship". */
  fullName: string;
  /** The edition's power ranking page. */
  rankings: string;
  /** Teams in the field. */
  teams: number;
}

/**
 * A run: one team at one edition, with the era-relative measures of `@lol/data`'s `TeamEdition`
 * rounded for display. A measure the record can't support is left out.
 */
export interface EraRun {
  /** "worlds-2015/sk-telecom-t1": the edition and team slugs. */
  id: string;
  /** Index into the payload's editions. */
  edition: number;
  name: string;
  region: string;
  /** "1st", "5th–8th" or "—". */
  place: string;
  series: [number, number];
  games: [number, number];
  /** Rating going in, its rank in the field, and whether it was the team's first event. */
  before: number;
  rank: number;
  debut: boolean;
  /** Rating going in minus the field's mean, in points and in standard deviations. */
  aboveField?: number;
  z?: number;
  /** Rating going in minus the best other team's. */
  gapToNext?: number;
  /** Mean rating of the opponents it played. */
  opposition?: number;
  /** Performance rating minus the field's mean. */
  performanceGap?: number;
}

/** The comparison tool's data, served as /stats/eras.json. */
export interface EraPayload {
  /** Newest first. */
  editions: EraEdition[];
  /** Grouped by edition, newest first; each edition's teams by place. */
  runs: EraRun[];
  /** The pair shown first. */
  initial: [string, string];
  /** Team pages are at `${teamBase}<team slug>/`; the slug is the second half of a run's ID. */
  teamBase: string;
}

/** A run's team page. */
export function teamPath(payload: Pick<EraPayload, "teamBase">, run: Pick<EraRun, "id">): string {
  return `${payload.teamBase}${run.id.slice(run.id.indexOf("/") + 1)}/`;
}

/** A signed whole number: "+116", "−43", "±0". */
export function signed(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "±0";
  return rounded > 0 ? `+${rounded}` : `−${-rounded}`;
}

/** Standard deviations with a sign and two decimals: "+1.93", "−0.35". */
export function signedSd(value: number): string {
  const text = Math.abs(value).toFixed(2);
  if (text === "0.00") return "0.00";
  return value > 0 ? `+${text}` : `−${text}`;
}

export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** A win-loss record: "15–1". */
export function record([wins, losses]: readonly [number, number]): string {
  return `${wins}–${losses}`;
}

/** The share won of a record, when any were played. */
export function winShare([wins, losses]: readonly [number, number]): number | undefined {
  return wins + losses > 0 ? wins / (wins + losses) : undefined;
}

/** The chance of beating the event's average team in one game, at a performance gap. */
export function fieldWinChance(performanceGap: number): number {
  return eloWinProbability(performanceGap, 0);
}

/** The speculative head-to-head is a best-of-five, the format of every international final. */
export const HEAD_TO_HEAD_BEST_OF = 5;

/**
 * A speculative head-to-head between runs from different editions: each run's performance above
 * its own field's mean, on one scale, as if the two fields' average teams were equally strong.
 * The same as `crossEraGameChance` in `@lol/data`, on rounded gaps.
 */
export function speculativeHeadToHead(
  a: Pick<EraRun, "performanceGap">,
  b: Pick<EraRun, "performanceGap">,
  bestOf = HEAD_TO_HEAD_BEST_OF,
): { game: number; series: number } | undefined {
  if (a.performanceGap === undefined || b.performanceGap === undefined) return undefined;
  const game = eloWinProbability(a.performanceGap, b.performanceGap);
  return { game, series: seriesWinProbability(game, bestOf) };
}

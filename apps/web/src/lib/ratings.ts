/**
 * Data shaping for the power rankings and upsets pages. Pure: it takes the ratings history from
 * `@lol/data`, not the archive, so it can be tested on small inputs.
 */
import { type RatingsHistory, type SeriesOdds, winnerChance } from "@lol/data";
import { MAX_CHART_TEAMS, type TimelineTeam } from "../stats/RatingHistory";

export { MAX_CHART_TEAMS, type TimelineTeam };

/** Biggest upsets listed on the upsets page. */
export const TOP_UPSETS = 25;
/** Teams listed in the upsets-by-team table. */
export const TOP_UPSET_TEAMS = 20;
/** Calibration bins: the favourite's chance, from each edge to the next (the last to 100%). */
export const CALIBRATION_EDGES = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];

/** Every rating key's rating after each edition it played, by display name. */
export function ratingTimeline(
  history: RatingsHistory,
  label: (key: string) => { name: string; tag: string },
): TimelineTeam[] {
  const lines = new Map<string, TimelineTeam>();
  history.editions.forEach((entry, index) => {
    for (const row of entry.teams) {
      if (row.after === undefined) continue;
      const line = lines.get(row.key) ?? { key: row.key, ...label(row.key), points: [] };
      line.points.push([index, Math.round(row.after)]);
      lines.set(row.key, line);
    }
  });
  return [...lines.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The chart's first lines: the highest-rated teams after the latest editions, latest first, so
 * the chart opens on the current top teams.
 */
export function defaultChartTeams(
  timeline: readonly TimelineTeam[],
  count = MAX_CHART_TEAMS,
): string[] {
  const latest = (team: TimelineTeam) => team.points.at(-1) ?? [-1, 0];
  return [...timeline]
    .sort((a, b) => latest(b)[0] - latest(a)[0] || latest(b)[1] - latest(a)[1])
    .slice(0, count)
    .map((team) => team.key);
}

/** The y-axis range: whole hundreds around every rating. */
export function ratingRange(timeline: readonly TimelineTeam[]): [number, number] {
  const ratings = timeline.flatMap((team) => team.points.map(([, rating]) => rating));
  if (ratings.length === 0) return [1400, 1600];
  return [
    Math.floor(Math.min(...ratings) / 100) * 100,
    Math.ceil(Math.max(...ratings) / 100) * 100,
  ];
}

/** The biggest upset at each edition that had one, by edition ID. */
export function biggestUpsetByEdition(series: readonly SeriesOdds[]): Map<string, SeriesOdds> {
  const biggest = new Map<string, SeriesOdds>();
  for (const odds of series) {
    if (winnerChance(odds) >= 0.5) continue;
    const current = biggest.get(odds.edition);
    if (!current || winnerChance(odds) < winnerChance(current)) biggest.set(odds.edition, odds);
  }
  return biggest;
}

export interface TeamUpsets {
  key: string;
  /** Series won as the underdog. */
  wins: number;
  /** Series lost as the favourite. */
  losses: number;
  /** The least likely of the wins. */
  biggest: SeriesOdds;
}

/** Rating keys by series won as the underdog, most first; only keys with at least one. */
export function upsetsByTeam(series: readonly SeriesOdds[]): TeamUpsets[] {
  const rows = new Map<string, { wins: number; losses: number; biggest?: SeriesOdds }>();
  const row = (key: string) => {
    const entry = rows.get(key) ?? { wins: 0, losses: 0 };
    rows.set(key, entry);
    return entry;
  };
  for (const odds of series) {
    if (winnerChance(odds) >= 0.5) continue;
    const winner = row(odds.keys[odds.winner]);
    winner.wins++;
    if (!winner.biggest || winnerChance(odds) < winnerChance(winner.biggest)) winner.biggest = odds;
    row(odds.keys[odds.winner === 0 ? 1 : 0]).losses++;
  }
  return [...rows]
    .flatMap(([key, { wins, losses, biggest }]) =>
      biggest ? [{ key, wins, losses, biggest }] : [],
    )
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.key.localeCompare(b.key));
}

/** The winner and loser of a series, as team IDs at the time. */
export function sides(odds: SeriesOdds): { winner: string; loser: string } {
  return {
    winner: odds.teams[odds.winner],
    loser: odds.teams[odds.winner === 0 ? 1 : 0],
  };
}

/** A score with the winner's games first and the format: "3–1 (Bo5)". */
export function scoreLine(odds: SeriesOdds): string {
  const [a, b] = odds.score;
  const [won, lost] = odds.winner === 0 ? [a, b] : [b, a];
  return `${won}–${lost} (Bo${odds.bestOf})`;
}

/** A rating change with its sign: "+12", "−8", "±0". */
export function ratingChange(before: number, after: number): string {
  const delta = Math.round(after) - Math.round(before);
  if (delta === 0) return "±0";
  return delta > 0 ? `+${delta}` : `−${-delta}`;
}

/** A date as a fractional year, for time axes: 2024-07-02 is about 2024.5. */
export function fractionalYear(date: string): number {
  const when = Date.parse(date);
  const year = new Date(when).getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  return year + (when - start) / (Date.UTC(year + 1, 0, 1) - start);
}

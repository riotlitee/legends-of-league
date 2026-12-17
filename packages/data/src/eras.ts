/**
 * Era-relative dominance: how far a team stood above the rest of the field at one edition, so
 * teams from different eras can be compared. Raw Elo from different years is not comparable (the
 * rating pool, the spread and the field all change), so every measure here is relative to the
 * same edition's field. Computed from recorded results and the ratings history only.
 */
import { type TeamId, type WinLoss, eloWinProbability } from "@lol/sim";
import type { EditionBundle } from "./load";
import type { RatingsHistory } from "./ratings";

/** Prior on a performance rating: this many virtual games, half won, against the field's mean. */
export const PERFORMANCE_PRIOR_GAMES = 2;

/** The field of one edition: its participants' ratings going in. */
export interface EraField {
  edition: string;
  teams: number;
  /**
   * Whether the field's ratings say anything: false when every team went in at the same rating
   * (the archive's first event, with no earlier games), and the field-relative measures are empty.
   */
  rated: boolean;
  /** Mean and population standard deviation of the ratings going in. */
  mean: number;
  sd: number;
}

export interface TeamEdition {
  edition: string;
  team: TeamId;
  /** Rating key (see `ratingKeys`). */
  key: string;
  region: string;
  place?: [number, number];
  /** Played series (forfeits count) and games (forfeits don't: no game was played). */
  series: WinLoss;
  games: WinLoss;
  /** Shares won, when the team played any. */
  seriesRate?: number;
  gameRate?: number;
  /** Games won minus games lost. */
  gameDiff: number;
  /** Rating going in, and its rank in the field (1 is the highest; ties share the better rank). */
  before: number;
  rank: number;
  /** No earlier international games: the rating going in is the region's mean. */
  debut: boolean;
  /** Rating after the team's last game of the edition. */
  after?: number;
  /** Rating going in minus the field's mean, in points and in field standard deviations. */
  aboveField?: number;
  z?: number;
  /**
   * Rating going in minus the best other team's (positive only for the top-rated team: its lead
   * over the second), in points and in field standard deviations.
   */
  gapToNext?: number;
  gapToNextSd?: number;
  /** Mean rating going into each game of the teams it played (game-weighted). */
  opposition?: number;
  /**
   * Performance rating: the rating at which the team's expected wins against the opponents it
   * actually played (at their pre-match ratings) equal the games it won, with a small prior of
   * `PERFORMANCE_PRIOR_GAMES` even games against the field's mean so short or perfect runs stay
   * finite.
   */
  performance?: number;
  /** `performance` minus the field's mean: the headline, era-relative strength. */
  performanceGap?: number;
  /** The chance of beating the field's average team in one game, at `performanceGap`. */
  fieldWinChance?: number;
}

export interface EraDominance {
  fields: EraField[];
  /** Every participant of every edition, in archive and then ranking order. */
  teams: TeamEdition[];
}

function meanSd(values: readonly number[]): { mean: number; sd: number } {
  if (values.length === 0) return { mean: Number.NaN, sd: Number.NaN };
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return { mean, sd: Math.sqrt(variance) };
}

/**
 * The rating whose expected score against `opponents` (each `[rating, games]`) equals `wins`.
 * Expected score rises with the rating, so bisection finds it. Callers keep `wins` strictly
 * between 0 and the games played (the prior does), so the answer is finite.
 */
export function performanceRating(
  opponents: readonly (readonly [rating: number, games: number])[],
  wins: number,
): number {
  const total = opponents.reduce((sum, [, games]) => sum + games, 0);
  if (total <= 0 || wins <= 0 || wins >= total) return Number.NaN;
  const expected = (rating: number) =>
    opponents.reduce(
      (sum, [opponent, games]) => sum + games * eloWinProbability(rating, opponent),
      0,
    );
  const ratings = opponents.map(([rating]) => rating);
  let low = Math.min(...ratings) - 4000;
  let high = Math.max(...ratings) + 4000;
  for (let i = 0; i < 100 && high - low > 1e-9; i++) {
    const middle = (low + high) / 2;
    if (expected(middle) < wins) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Era-relative measures for every team at every edition: records and place, the rating going in
 * against the field, and a performance rating from the results. A measure is left out where the
 * record can't support it (no games played, or a field with no earlier ratings).
 */
export function eraDominance(
  editions: readonly EditionBundle[],
  history: Pick<RatingsHistory, "editions" | "series">,
): EraDominance {
  const ratingsOf = new Map(history.editions.map((entry) => [entry.edition, entry]));
  const oddsOf = new Map(history.series.map((odds) => [odds.series, odds]));
  const fields: EraField[] = [];
  const teams: TeamEdition[] = [];

  for (const bundle of editions) {
    const entry = ratingsOf.get(bundle.edition.id);
    if (!entry || entry.teams.length === 0) continue;
    const ratings = entry.teams.map((row) => row.before);
    const { mean, sd } = meanSd(ratings);
    const rated = sd > 1e-9;
    fields.push({ edition: entry.edition, teams: ratings.length, rated, mean, sd });

    const places = new Map(
      bundle.placements.map((p) => [p.team, [p.placeFrom, p.placeTo] as [number, number]]),
    );
    const tally = new Map<
      TeamId,
      { series: WinLoss; games: WinLoss; opponents: [number, number][] }
    >();
    const row = (team: TeamId) => {
      let found = tally.get(team);
      if (!found) {
        found = { series: { wins: 0, losses: 0 }, games: { wins: 0, losses: 0 }, opponents: [] };
        tally.set(team, found);
      }
      return found;
    };
    for (const series of bundle.series) {
      const odds = oddsOf.get(series.id);
      if (!odds) continue;
      for (const side of [0, 1] as const) {
        const other = side === 0 ? 1 : 0;
        const own = row(odds.teams[side]);
        own.series[odds.winner === side ? "wins" : "losses"]++;
        if (series.forfeit) continue;
        const won = odds.score[side];
        const lost = odds.score[other];
        own.games.wins += won;
        own.games.losses += lost;
        if (won + lost > 0) own.opponents.push([odds.ratings[other], won + lost]);
      }
    }

    for (const rating of entry.teams) {
      const record = tally.get(rating.team) ?? {
        series: { wins: 0, losses: 0 },
        games: { wins: 0, losses: 0 },
        opponents: [],
      };
      const { series, games, opponents } = record;
      const played = games.wins + games.losses;
      const seriesPlayed = series.wins + series.losses;
      const others = entry.teams.filter((other) => other !== rating);
      const best = Math.max(...others.map((other) => other.before));
      const place = places.get(rating.team);
      const out: TeamEdition = {
        edition: entry.edition,
        team: rating.team,
        key: rating.key,
        region: rating.region,
        ...(place ? { place } : {}),
        series,
        games,
        ...(seriesPlayed > 0 ? { seriesRate: series.wins / seriesPlayed } : {}),
        ...(played > 0 ? { gameRate: games.wins / played } : {}),
        gameDiff: games.wins - games.losses,
        before: rating.before,
        rank: 1 + entry.teams.filter((other) => other.before > rating.before).length,
        debut: rating.debut,
        ...(rating.after === undefined ? {} : { after: rating.after }),
      };
      if (rated) {
        out.aboveField = rating.before - mean;
        out.z = out.aboveField / sd;
        if (others.length > 0) {
          out.gapToNext = rating.before - best;
          out.gapToNextSd = out.gapToNext / sd;
        }
        if (played > 0) {
          out.opposition =
            opponents.reduce((sum, [r, g]) => sum + r * g, 0) /
            opponents.reduce((sum, [, g]) => sum + g, 0);
          const prior = PERFORMANCE_PRIOR_GAMES;
          out.performance = performanceRating(
            [...opponents, [mean, prior]],
            games.wins + prior / 2,
          );
          out.performanceGap = out.performance - mean;
          out.fieldWinChance = eloWinProbability(out.performance, mean);
        }
      }
      teams.push(out);
    }
  }
  return { fields, teams };
}

/**
 * Team-editions by `performanceGap`, most dominant first, among those with at least `minGames`
 * games. Ties fall back to the better game record.
 */
export function mostDominant(
  teams: readonly TeamEdition[],
  minGames: number,
): (TeamEdition & { performanceGap: number })[] {
  return teams
    .filter(
      (row): row is TeamEdition & { performanceGap: number } =>
        row.performanceGap !== undefined && row.games.wins + row.games.losses >= minGames,
    )
    .sort(
      (a, b) =>
        b.performanceGap - a.performanceGap ||
        b.gameDiff - a.gameDiff ||
        a.edition.localeCompare(b.edition) ||
        a.team.localeCompare(b.team),
    );
}

/**
 * A speculative single-game chance that `a` beats `b`, each from a different edition: both
 * strengths are put on one scale by assuming the two fields' average teams were equally strong,
 * so only the gaps above each field's mean count. A what-if, not a historical estimate.
 */
export function crossEraGameChance(
  a: Pick<TeamEdition, "performanceGap">,
  b: Pick<TeamEdition, "performanceGap">,
): number | undefined {
  if (a.performanceGap === undefined || b.performanceGap === undefined) return undefined;
  return eloWinProbability(a.performanceGap, b.performanceGap);
}

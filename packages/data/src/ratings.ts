/**
 * Elo through the archive's history: each series' pre-match odds and each edition's ratings
 * going in and coming out. Model estimates from recorded international games, not simulations.
 */
import {
  DEFAULT_ELO,
  EloBook,
  type EloOptions,
  type RatedGame,
  type TeamId,
  eloWinProbability,
  seriesWinProbability,
} from "@lol/sim";
import type { EditionBundle } from "./load";
import { ratedGames } from "./sim";
import type { Archive } from "./views";

/**
 * Walks `games` in date order and calls `visit(book, i)` once the book holds exactly the games
 * strictly before `cutoffs[i]` (epoch ms), the same games `ratingsBefore` would use. Cutoffs can
 * come in any order; each is visited once, earliest first. Linear in games plus cutoffs, where
 * calling `ratingsBefore` per cutoff would rebuild the book every time.
 */
export function walkRatings(
  games: readonly RatedGame[],
  cutoffs: readonly number[],
  visit: (book: EloBook, index: number) => void,
  options: EloOptions = DEFAULT_ELO,
): EloBook {
  const book = new EloBook(options);
  // The same stable sort as `ratingsBefore`, so ties keep their input order.
  const ordered = games
    .map((game) => ({ game, when: Date.parse(game.date) }))
    .filter(({ when }) => !Number.isNaN(when))
    .sort((x, y) => x.when - y.when);
  const order = cutoffs.map((_, i) => i).sort((x, y) => (cutoffs[x] ?? 0) - (cutoffs[y] ?? 0));
  let next = 0;
  for (const index of order) {
    const cutoff = cutoffs[index] ?? Number.NaN;
    for (let entry = ordered[next]; entry && entry.when < cutoff; entry = ordered[++next]) {
      book.record(entry.game);
    }
    visit(book, index);
  }
  return book;
}

/**
 * Who a rating belongs to. Ratings follow organizations, so a rebrand keeps its rating (DWG KIA
 * carries on from DAMWON Gaming). An organization that ever sent two teams to one edition
 * (Samsung White and Samsung Blue in 2014) has its teams rated apart instead.
 */
export function ratingKeys(
  archive: Pick<Archive, "editions" | "entities">,
): (team: TeamId) => string {
  const orgOf = (team: TeamId) => archive.entities.teams.get(team)?.org ?? team;
  const split = new Set<string>();
  for (const bundle of archive.editions) {
    const seen = new Set<string>();
    for (const { team } of bundle.edition.participants) {
      const org = orgOf(team);
      if (seen.has(org)) split.add(org);
      seen.add(org);
    }
  }
  return (team) => (split.has(orgOf(team)) ? team : orgOf(team));
}

/** `ratedGames` with each team replaced by its rating key. */
export function keyedGames(
  games: readonly RatedGame[],
  key: (team: TeamId) => string,
): RatedGame[] {
  return games.map((game) => ({
    ...game,
    teams: [key(game.teams[0]), key(game.teams[1])],
    winner: key(game.winner),
  }));
}

export interface SeriesOdds {
  series: string;
  edition: string;
  /** The ratings come from games strictly before this time: the series' earliest recorded time. */
  before: string;
  bestOf: number;
  teams: [TeamId, TeamId];
  /** Rating keys (see `ratingKeys`). */
  keys: [string, string];
  /** Each side's rating going into the series. */
  ratings: [number, number];
  /** Pre-match chance that the first team wins one game. */
  pGame: number;
  /** Pre-match chance that the first team wins the series, for its best-of. */
  pSeries: number;
  score: [number, number];
  /** Index of the winner in `teams`. */
  winner: 0 | 1;
}

export interface TeamRating {
  team: TeamId;
  key: string;
  region: string;
  /** The rating carried into the edition: before its first game, after any break regression. */
  before: number;
  /** No earlier games, so the rating going in is the region's mean. */
  debut: boolean;
  /** The rating after the team's last game of the edition, when it has played. */
  after?: number;
  /** Games recorded at the edition. */
  games: number;
}

export interface EditionRatings {
  edition: string;
  /** The ratings going in come from games strictly before this time. */
  before: string;
  /** Participants, highest rating going in first. */
  teams: TeamRating[];
}

export interface RatingsHistory {
  /** Every played series, in the order of their cutoffs. */
  series: SeriesOdds[];
  /** Every edition, in archive order. */
  editions: EditionRatings[];
}

const iso = (when: number) => new Date(when).toISOString();

/** Earliest and latest recorded time of each series (its start and its games' starts). */
function seriesTimes(bundle: EditionBundle): Map<string, { first: number; last: number }> {
  const times = new Map<string, { first: number; last: number }>();
  const note = (series: string, value: string | null | undefined) => {
    const when = value ? Date.parse(value) : Number.NaN;
    if (Number.isNaN(when)) return;
    const entry = times.get(series);
    if (entry) {
      entry.first = Math.min(entry.first, when);
      entry.last = Math.max(entry.last, when);
    } else times.set(series, { first: when, last: when });
  };
  const seriesStart = new Map(bundle.series.map((s) => [s.id, s.start]));
  for (const series of bundle.series) note(series.id, series.start);
  // A game without a start is dated by its series, as `ratedGames` does.
  for (const game of bundle.games) note(game.series, game.start ?? seriesStart.get(game.series));
  return times;
}

/**
 * Pre-match Elo for every played series and every edition, from games strictly before each one.
 * Recorded times are not always consistent (some games are dated before their series' start), so
 * a series' cutoff is the earliest of its start and its games' starts, and none of its own games
 * ever count towards its odds. The result equals `ratingsBefore(keyedGames(...), before)` read
 * through `EloBook.ratingAt`, computed in one pass.
 */
export function ratingsHistory(
  archive: Pick<Archive, "editions" | "entities">,
  options: EloOptions = DEFAULT_ELO,
): RatingsHistory {
  const key = ratingKeys(archive);
  const games = keyedGames(ratedGames(archive.editions), key);

  type Checkpoint =
    | { kind: "series"; bundle: EditionBundle; index: number }
    | { kind: "start" | "end"; bundle: EditionBundle };
  const checkpoints: Checkpoint[] = [];
  const cutoffs: number[] = [];
  const add = (checkpoint: Checkpoint, cutoff: number) => {
    if (Number.isNaN(cutoff)) return;
    checkpoints.push(checkpoint);
    cutoffs.push(cutoff);
  };

  for (const bundle of archive.editions) {
    const times = seriesTimes(bundle);
    bundle.series.forEach((series, index) => {
      if (series.score) add({ kind: "series", bundle, index }, times.get(series.id)?.first ?? NaN);
    });
    const all = [...times.values()];
    const startDate = bundle.edition.dates.start ? Date.parse(bundle.edition.dates.start) : NaN;
    const firsts = [startDate, ...all.map((t) => t.first)].filter((t) => !Number.isNaN(t));
    if (firsts.length > 0) add({ kind: "start", bundle }, Math.min(...firsts));
    const played = new Set(bundle.games.map((game) => game.series));
    const lasts = [...times].filter(([id]) => played.has(id)).map(([, t]) => t.last);
    if (lasts.length > 0) add({ kind: "end", bundle }, Math.max(...lasts) + 1);
  }

  const series: { odds: SeriesOdds; cutoff: number }[] = [];
  const editions = new Map<string, EditionRatings>();
  walkRatings(
    games,
    cutoffs,
    (book, i) => {
      const checkpoint = checkpoints[i];
      const cutoff = cutoffs[i];
      if (!checkpoint || cutoff === undefined) return;
      const { edition } = checkpoint.bundle;
      const regionOf = new Map(edition.participants.map((p) => [p.team, p.region]));
      if (checkpoint.kind === "series") {
        const s = checkpoint.bundle.series[checkpoint.index];
        const score = s?.score;
        if (!s || !score) return;
        const keys: [string, string] = [key(s.teams[0]), key(s.teams[1])];
        const ratings: [number, number] = [
          book.ratingAt(keys[0], regionOf.get(s.teams[0]) ?? "", cutoff),
          book.ratingAt(keys[1], regionOf.get(s.teams[1]) ?? "", cutoff),
        ];
        const pGame = eloWinProbability(ratings[0], ratings[1]);
        const winner = s.winner ? (s.winner === s.teams[0] ? 0 : 1) : score[0] > score[1] ? 0 : 1;
        series.push({
          cutoff,
          odds: {
            series: s.id,
            edition: edition.id,
            before: iso(cutoff),
            bestOf: s.bestOf,
            teams: s.teams,
            keys,
            ratings,
            pGame,
            pSeries: seriesWinProbability(pGame, s.bestOf),
            score,
            winner,
          },
        });
      } else if (checkpoint.kind === "start") {
        editions.set(edition.id, {
          edition: edition.id,
          before: iso(cutoff),
          teams: edition.participants.map((p) => ({
            team: p.team,
            key: key(p.team),
            region: p.region,
            before: book.ratingAt(key(p.team), p.region, cutoff),
            debut: !book.ratings.has(key(p.team)),
            games: 0,
          })),
        });
      } else {
        const entry = editions.get(edition.id);
        const played = new Map<string, number>();
        for (const game of checkpoint.bundle.games)
          for (const team of [game.blue, game.red]) played.set(team, (played.get(team) ?? 0) + 1);
        for (const row of entry?.teams ?? []) {
          row.games = played.get(row.team) ?? 0;
          const rating = book.ratings.get(row.key);
          if (row.games > 0 && rating !== undefined) row.after = rating;
        }
      }
    },
    options,
  );

  return {
    series: series.sort((a, b) => a.cutoff - b.cutoff).map(({ odds }) => odds),
    editions: archive.editions.flatMap((bundle) => {
      const entry = editions.get(bundle.edition.id);
      if (!entry) return [];
      entry.teams.sort((a, b) => b.before - a.before);
      return [entry];
    }),
  };
}

/** The winner's pre-match chance of winning the series. */
export function winnerChance(odds: Pick<SeriesOdds, "pSeries" | "winner">): number {
  return odds.winner === 0 ? odds.pSeries : 1 - odds.pSeries;
}

/** Series the pre-match underdog won, least likely first. */
export function upsets(series: readonly SeriesOdds[]): SeriesOdds[] {
  return series
    .filter((odds) => winnerChance(odds) < 0.5)
    .sort((a, b) => winnerChance(a) - winnerChance(b) || a.before.localeCompare(b.before));
}

export interface CalibrationBin {
  /** The favourite's pre-match chance, from `low` (inclusive) to `high` (exclusive; 1 included). */
  low: number;
  high: number;
  series: number;
  /** Mean predicted chance of the favourites in the bin. */
  predicted: number;
  /** Favourites that won. */
  won: number;
}

/**
 * Favourites' predicted against actual series wins, binned by the favourite's chance. `edges`
 * are the bins' lower bounds from 0.5; the last bin runs to 1. An even match (exactly 50%) counts
 * the first team as the favourite.
 */
export function calibration(
  series: readonly SeriesOdds[],
  edges: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.9],
): CalibrationBin[] {
  const bins = edges.map((low, i) => ({
    low,
    high: edges[i + 1] ?? 1,
    series: 0,
    predicted: 0,
    won: 0,
  }));
  for (const odds of series) {
    const favourite = odds.pSeries >= 0.5 ? 0 : 1;
    const chance = favourite === 0 ? odds.pSeries : 1 - odds.pSeries;
    const bin = bins.findLast((b) => chance >= b.low);
    if (!bin) continue;
    bin.series++;
    bin.predicted += chance;
    if (odds.winner === favourite) bin.won++;
  }
  return bins.map((bin) => ({ ...bin, predicted: bin.series ? bin.predicted / bin.series : 0 }));
}

/** Brier score of the series predictions (0 is perfect, 0.25 is a coin flip). */
export function brierScore(series: readonly SeriesOdds[]): number {
  if (series.length === 0) return Number.NaN;
  const total = series.reduce(
    (sum, odds) => sum + (odds.pSeries - (odds.winner === 0 ? 1 : 0)) ** 2,
    0,
  );
  return total / series.length;
}

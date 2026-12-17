import { type RatedGame, ratingsBefore, seriesWinProbability } from "@lol/sim";
import { describe, expect, it } from "vitest";
import {
  type SeriesOdds,
  calibration,
  keyedGames,
  loadArchive,
  ratedGames,
  ratingKeys,
  ratingsHistory,
  upsets,
  walkRatings,
  winnerChance,
} from "../src";

const archive = loadArchive();
const history = ratingsHistory(archive);
const key = ratingKeys(archive);
const games = keyedGames(ratedGames(archive.editions), key);

describe("walkRatings", () => {
  it("visits each cutoff with the book ratingsBefore would build", () => {
    const cutoffs = ["2016-10-01", "2013-01-01", "2024-05-05T12:00:00Z", "2030-01-01"].map((d) =>
      Date.parse(d),
    );
    const seen: number[] = [];
    walkRatings(games, cutoffs, (book, i) => {
      seen.push(i);
      const expected = ratingsBefore(games, new Date(cutoffs[i]!).toISOString());
      expect(new Map(book.ratings)).toEqual(new Map(expected.ratings));
    });
    // Earliest cutoff first, whatever the input order.
    expect(seen).toEqual([1, 0, 2, 3]);
  });

  it("keeps the input order of games played at the same time", () => {
    const tied: RatedGame[] = [
      { date: "2024-01-01", teams: ["a", "b"], winner: "a", regions: ["x", "y"] },
      { date: "2024-01-01", teams: ["a", "b"], winner: "b", regions: ["x", "y"] },
    ];
    const cutoff = Date.parse("2024-02-01");
    walkRatings(tied, [cutoff], (book) => {
      expect(book.rating("a")).toBe(ratingsBefore(tied, "2024-02-01").rating("a"));
    });
  });
});

describe("ratingKeys", () => {
  it("follows organizations through rebrands", () => {
    expect(key("team:damwon-gaming")).toBe(key("team:dplus-kia"));
    expect(key("team:sk-telecom-t1")).toBe(key("team:t1"));
  });

  it("rates sister teams at one edition apart", () => {
    const worlds2014 = archive.editions.find((b) => b.edition.id === "ed:worlds-2014");
    const samsung = worlds2014?.edition.participants
      .map((p) => p.team)
      .filter((team) => archive.entities.teams.get(team)?.org === "org:samsung-galaxy");
    expect(samsung).toHaveLength(2);
    expect(new Set(samsung?.map(key)).size).toBe(2);
  });
});

describe("ratingsHistory", () => {
  it("gives every played series its odds", () => {
    const played = archive.editions.flatMap((b) => b.series.filter((s) => s.score));
    expect(history.series).toHaveLength(played.length);
    expect(history.editions).toHaveLength(archive.editions.length);
  });

  it("never counts a series' own games towards its odds", () => {
    const own = new Map<string, number[]>();
    for (const bundle of archive.editions) {
      const start = new Map(bundle.series.map((s) => [s.id, s.start]));
      for (const game of bundle.games) {
        const when = Date.parse(game.start ?? start.get(game.series) ?? "");
        own.set(game.series, [...(own.get(game.series) ?? []), when]);
      }
    }
    for (const odds of history.series) {
      for (const when of own.get(odds.series) ?? []) {
        expect(when).toBeGreaterThanOrEqual(Date.parse(odds.before));
      }
    }
  });

  it("matches ratingsBefore at each series", () => {
    const step = Math.floor(history.series.length / 25);
    const sample = history.series.filter((_, i) => i % step === 0);
    for (const odds of sample) {
      const book = ratingsBefore(games, odds.before);
      const bundle = archive.editions.find((b) => b.edition.id === odds.edition);
      const region = (team: string) =>
        bundle?.edition.participants.find((p) => p.team === team)?.region ?? "";
      const when = Date.parse(odds.before);
      const ratings = odds.teams.map((team, i) => book.ratingAt(odds.keys[i]!, region(team), when));
      expect(odds.ratings).toEqual(ratings);
      expect(odds.pSeries).toBe(seriesWinProbability(odds.pGame, odds.bestOf));
    }
  });

  it("matches ratingsBefore at the start of each edition", () => {
    for (const entry of history.editions) {
      const book = ratingsBefore(games, entry.before);
      const when = Date.parse(entry.before);
      for (const row of entry.teams) {
        expect(row.before).toBe(book.ratingAt(row.key, row.region, when));
      }
      const ordered = entry.teams.map((row) => row.before);
      expect(ordered).toEqual([...ordered].sort((a, b) => b - a));
    }
  });

  it("rates every team that played after its edition", () => {
    for (const entry of history.editions) {
      for (const row of entry.teams) {
        expect(row.after === undefined).toBe(row.games === 0);
      }
    }
    const t1 = history.editions
      .find((e) => e.edition === "ed:worlds-2023")
      ?.teams.find((row) => row.team === "team:t1");
    // T1 won Worlds 2023, so it left rated higher than it came in.
    expect(t1?.after).toBeGreaterThan(t1?.before ?? Infinity);
  });
});

const odds = (pSeries: number, winner: 0 | 1, before = "2024-01-01"): SeriesOdds => ({
  series: `ser:${pSeries}-${winner}`,
  edition: "ed:test",
  before,
  bestOf: 1,
  teams: ["team:a", "team:b"],
  keys: ["team:a", "team:b"],
  ratings: [1500, 1500],
  pGame: pSeries,
  pSeries,
  score: winner === 0 ? [1, 0] : [0, 1],
  winner,
});

describe("upsets and calibration", () => {
  it("lists underdog wins, least likely first", () => {
    const list = upsets([odds(0.8, 1), odds(0.3, 0), odds(0.6, 0), odds(0.5, 0), odds(0.9, 1)]);
    expect(list.map(winnerChance).map((p) => p.toFixed(2))).toEqual(["0.10", "0.20", "0.30"]);
  });

  it("bins favourites by their chance", () => {
    const bins = calibration([
      odds(0.55, 0),
      odds(0.45, 0),
      odds(0.75, 0),
      odds(0.25, 0),
      odds(1, 0),
    ]);
    expect(bins.map((b) => [b.low, b.series, b.won])).toEqual([
      [0.5, 2, 1],
      [0.6, 0, 0],
      [0.7, 2, 1],
      [0.8, 0, 0],
      [0.9, 1, 1],
    ]);
    expect(bins[0]?.predicted).toBeCloseTo(0.55, 12);
    expect(bins[1]?.predicted).toBe(0);
  });

  it("finds famous upsets among the biggest", () => {
    // Plausibility check against the record, not a fixed list: the archive's biggest upsets
    // were won by teams with well under a one-in-three chance.
    const [biggest] = upsets(history.series);
    expect(winnerChance(biggest!)).toBeLessThan(0.33);
  });
});

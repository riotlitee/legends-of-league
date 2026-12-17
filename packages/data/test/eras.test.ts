import { eloWinProbability } from "@lol/sim";
import { describe, expect, it } from "vitest";
import {
  type EditionBundle,
  type RatingsHistory,
  type SeriesOdds,
  type TeamRating,
  PERFORMANCE_PRIOR_GAMES,
  crossEraGameChance,
  editionStandings,
  eraDominance,
  loadArchive,
  mostDominant,
  performanceRating,
  ratingsHistory,
} from "../src";

describe("performanceRating", () => {
  it("is the opponents' rating at an even record", () => {
    expect(performanceRating([[1600, 10]], 5)).toBeCloseTo(1600, 6);
  });

  it("follows the Elo curve: 3 wins in 4 is 400·log10(3) above the opposition", () => {
    expect(performanceRating([[1500, 4]], 3)).toBeCloseTo(1500 + 400 * Math.log10(3), 6);
  });

  it("solves expected wins against mixed opposition", () => {
    const opponents = [
      [1400, 3],
      [1700, 5],
    ] as const;
    const rating = performanceRating(opponents, 5);
    const expected = opponents.reduce((s, [r, g]) => s + g * eloWinProbability(rating, r), 0);
    expect(expected).toBeCloseTo(5, 6);
  });

  it("has no finite answer for a perfect or winless record", () => {
    expect(performanceRating([[1500, 3]], 3)).toBeNaN();
    expect(performanceRating([[1500, 3]], 0)).toBeNaN();
    expect(performanceRating([], 0)).toBeNaN();
  });
});

/** A two-edition toy archive: the first unrated, the second with a spread of ratings. */
function toy() {
  const rating = (team: string, before: number, debut = false): TeamRating => ({
    team,
    key: team,
    region: "r",
    before,
    debut,
    games: 0,
  });
  const odds = (
    series: string,
    edition: string,
    teams: [string, string],
    ratings: [number, number],
    score: [number, number],
  ): SeriesOdds => ({
    series,
    edition,
    before: "2020-01-01T00:00:00.000Z",
    bestOf: 3,
    teams,
    keys: teams,
    ratings,
    pGame: eloWinProbability(...ratings),
    pSeries: 0.5,
    score,
    winner: score[0] > score[1] ? 0 : 1,
  });
  const history: RatingsHistory = {
    editions: [
      { edition: "ed:one", before: "", teams: [rating("a", 1500), rating("b", 1500)] },
      {
        edition: "ed:two",
        before: "",
        teams: [rating("a", 1600), rating("b", 1500), rating("c", 1400, true)],
      },
    ],
    series: [
      odds("s1", "ed:one", ["a", "b"], [1500, 1500], [2, 0]),
      odds("s2", "ed:two", ["a", "b"], [1600, 1500], [2, 1]),
      odds("s3", "ed:two", ["a", "c"], [1600, 1400], [2, 0]),
      odds("s4", "ed:two", ["b", "c"], [1500, 1400], [1, 0]),
    ],
  };
  const bundle = (id: string, series: { id: string; forfeit?: boolean }[]) =>
    ({
      edition: { id },
      series,
      placements: [{ team: "a", placeFrom: 1, placeTo: 1 }],
    }) as unknown as EditionBundle;
  const editions = [
    bundle("ed:one", [{ id: "s1" }]),
    bundle("ed:two", [{ id: "s2" }, { id: "s3" }, { id: "s4", forfeit: true }]),
  ];
  return eraDominance(editions, history);
}

describe("eraDominance on a toy archive", () => {
  const { fields, teams } = toy();
  const row = (edition: string, team: string) =>
    teams.find((t) => t.edition === edition && t.team === team)!;

  it("leaves field-relative measures empty when the field has no ratings yet", () => {
    expect(fields[0]).toMatchObject({ edition: "ed:one", rated: false, mean: 1500, sd: 0 });
    const a = row("ed:one", "a");
    expect(a.games).toEqual({ wins: 2, losses: 0 });
    expect(a.place).toEqual([1, 1]);
    for (const key of ["z", "aboveField", "gapToNext", "performance", "fieldWinChance"])
      expect(a).not.toHaveProperty(key);
  });

  it("measures the rating going in against the field", () => {
    const sd = Math.sqrt((100 ** 2 + 0 + 100 ** 2) / 3);
    expect(fields[1]).toMatchObject({ rated: true, mean: 1500 });
    expect(fields[1]!.sd).toBeCloseTo(sd, 9);
    const a = row("ed:two", "a");
    expect(a).toMatchObject({ rank: 1, aboveField: 100, gapToNext: 100 });
    expect(a.z).toBeCloseTo(100 / sd, 9);
    expect(row("ed:two", "c")).toMatchObject({ rank: 3, gapToNext: -200, debut: true });
  });

  it("counts forfeits as series but not as games", () => {
    const b = row("ed:two", "b");
    expect(b.series).toEqual({ wins: 1, losses: 1 });
    expect(b.games).toEqual({ wins: 1, losses: 2 });
    const c = row("ed:two", "c");
    expect(c.series).toEqual({ wins: 0, losses: 2 });
    expect(c.games).toEqual({ wins: 0, losses: 2 });
    expect(c.seriesRate).toBe(0);
  });

  it("rates performance from the opponents played, with an even prior at the field's mean", () => {
    const a = row("ed:two", "a");
    expect(a.games).toEqual({ wins: 4, losses: 1 });
    expect(a.opposition).toBeCloseTo((1500 * 3 + 1400 * 2) / 5, 9);
    const prior = PERFORMANCE_PRIOR_GAMES;
    const expected = performanceRating(
      [
        [1500, 3],
        [1400, 2],
        [1500, prior],
      ],
      4 + prior / 2,
    );
    expect(a.performance).toBeCloseTo(expected, 9);
    expect(a.performanceGap).toBeCloseTo(expected - 1500, 9);
    expect(a.fieldWinChance).toBeCloseTo(eloWinProbability(expected, 1500), 9);
    // A winless run still gets a finite, below-field performance.
    expect(row("ed:two", "c").performanceGap).toBeLessThan(0);
  });

  it("ranks by performance and drops short runs", () => {
    const ranked = mostDominant(teams, 3);
    expect(ranked.map((t) => t.team)).toEqual(["a", "b"]);
    expect(mostDominant(teams, 6)).toEqual([]);
  });
});

describe("crossEraGameChance", () => {
  it("compares gaps above each field's mean", () => {
    expect(crossEraGameChance({ performanceGap: 300 }, { performanceGap: 300 })).toBe(0.5);
    const p = crossEraGameChance({ performanceGap: 400 }, { performanceGap: 200 })!;
    expect(p).toBeCloseTo(eloWinProbability(400, 200), 12);
    expect(p + crossEraGameChance({ performanceGap: 200 }, { performanceGap: 400 })!).toBeCloseTo(
      1,
    );
    expect(crossEraGameChance({}, { performanceGap: 200 })).toBeUndefined();
  });
});

describe("eraDominance on the archive", () => {
  const archive = loadArchive();
  const { fields, teams } = eraDominance(archive.editions, ratingsHistory(archive));

  it("has every participant of every edition once", () => {
    const participants = archive.editions.flatMap((b) =>
      b.edition.participants.map((p) => `${b.edition.id} ${p.team}`),
    );
    expect(teams.map((t) => `${t.edition} ${t.team}`).sort()).toEqual(participants.sort());
    expect(fields).toHaveLength(archive.editions.length);
  });

  it("matches each edition's standings", () => {
    for (const bundle of archive.editions) {
      for (const standing of editionStandings(bundle)) {
        const row = teams.find((t) => t.edition === bundle.edition.id && t.team === standing.team);
        expect(row?.series, `${bundle.edition.id} ${standing.team}`).toEqual(standing.series);
        expect(row?.games).toEqual(standing.games);
        expect(row?.place).toEqual(standing.place);
      }
    }
  });

  it("normalizes each rated field to mean 0 and standard deviation 1", () => {
    for (const field of fields.filter((f) => f.rated)) {
      const z = teams.filter((t) => t.edition === field.edition).map((t) => t.z!);
      const mean = z.reduce((s, v) => s + v, 0) / z.length;
      expect(mean).toBeCloseTo(0, 9);
      expect(z.reduce((s, v) => s + (v - mean) ** 2, 0) / z.length).toBeCloseTo(1, 9);
    }
    // The archive's first event has no earlier games, so it isn't rated.
    expect(fields[0]?.rated).toBe(false);
  });

  it("puts SK Telecom T1's near-perfect 2015 Worlds run near the top", () => {
    const skt = teams.find(
      (t) => t.edition === "ed:worlds-2015" && t.team === "team:sk-telecom-t1",
    );
    expect(skt).toMatchObject({ games: { wins: 15, losses: 1 }, series: { wins: 9, losses: 0 } });
    const top = mostDominant(teams, 8).slice(0, 5);
    expect(top.map((t) => `${t.edition} ${t.team}`)).toContain("ed:worlds-2015 team:sk-telecom-t1");
    // Champions dominate the top of the list.
    expect(top.every((t) => t.place?.[0] === 1)).toBe(true);
  });
});

import type { RatingsHistory, SeriesOdds } from "@lol/data";
import { describe, expect, it } from "vitest";
import {
  biggestUpsetByEdition,
  defaultChartTeams,
  fractionalYear,
  ratingChange,
  ratingRange,
  ratingTimeline,
  scoreLine,
  sides,
  upsetsByTeam,
} from "./ratings";

const row = (key: string, before: number, after?: number) => ({
  team: `team:${key}`,
  key: `org:${key}`,
  region: "region:x",
  before,
  debut: false,
  games: after === undefined ? 0 : 5,
  ...(after === undefined ? {} : { after }),
});

const history: RatingsHistory = {
  series: [],
  editions: [
    { edition: "ed:a", before: "2020-01-01", teams: [row("t1", 1600, 1650.4), row("gen", 1500)] },
    {
      edition: "ed:b",
      before: "2021-01-01",
      teams: [row("gen", 1550, 1580), row("blg", 1500, 1520)],
    },
  ],
};
const label = (key: string) => ({ name: key.slice(4).toUpperCase(), tag: key.slice(4) });

describe("ratingTimeline", () => {
  it("lists each team's rating after the editions it played, by name", () => {
    const timeline = ratingTimeline(history, label);
    expect(timeline.map((team) => [team.key, team.points])).toEqual([
      ["org:blg", [[1, 1520]]],
      ["org:gen", [[1, 1580]]],
      ["org:t1", [[0, 1650]]],
    ]);
  });

  it("opens on the top teams after the latest edition, then earlier ones", () => {
    const timeline = ratingTimeline(history, label);
    expect(defaultChartTeams(timeline, 3)).toEqual(["org:gen", "org:blg", "org:t1"]);
    expect(ratingRange(timeline)).toEqual([1500, 1700]);
  });
});

const odds = (
  edition: string,
  keys: [string, string],
  pSeries: number,
  winner: 0 | 1,
): SeriesOdds => ({
  series: `ser:${edition}-${keys.join("-")}-${pSeries}`,
  edition,
  before: "2024-01-01",
  bestOf: 5,
  teams: [`team:${keys[0]}`, `team:${keys[1]}`],
  keys: [`org:${keys[0]}`, `org:${keys[1]}`],
  ratings: [1500, 1500],
  pGame: 0.5,
  pSeries,
  score: winner === 0 ? [3, 1] : [1, 3],
  winner,
});

describe("upsets", () => {
  const series = [
    odds("ed:a", ["t1", "g2"], 0.8, 1),
    odds("ed:a", ["t1", "fnc"], 0.7, 1),
    odds("ed:a", ["g2", "fnc"], 0.4, 0),
    odds("ed:b", ["t1", "g2"], 0.9, 0),
  ];

  it("finds each edition's biggest upset", () => {
    const biggest = biggestUpsetByEdition(series);
    expect([...biggest.keys()]).toEqual(["ed:a"]);
    expect(biggest.get("ed:a")?.pSeries).toBe(0.8);
  });

  it("counts upset wins and losses per team", () => {
    expect(upsetsByTeam(series).map((r) => [r.key, r.wins, r.losses, r.biggest.pSeries])).toEqual([
      ["org:g2", 2, 0, 0.8],
      ["org:fnc", 1, 1, 0.7],
    ]);
  });

  it("names the winner first", () => {
    const [first] = series;
    expect(sides(first!)).toEqual({ winner: "team:g2", loser: "team:t1" });
    expect(scoreLine(first!)).toBe("3–1 (Bo5)");
  });
});

describe("formatting", () => {
  it("signs rating changes", () => {
    expect(ratingChange(1500, 1512.4)).toBe("+12");
    expect(ratingChange(1500.4, 1492)).toBe("−8");
    expect(ratingChange(1500, 1500.2)).toBe("±0");
  });

  it("turns dates into fractional years", () => {
    expect(fractionalYear("2024-01-01")).toBe(2024);
    expect(fractionalYear("2023-07-02T12:00:00Z")).toBeCloseTo(2023.5, 2);
  });
});

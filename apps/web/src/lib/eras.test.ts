import type { TeamEdition } from "@lol/data";
import { eloWinProbability, seriesWinProbability } from "@lol/sim";
import { describe, expect, it } from "vitest";
import {
  fieldWinChance,
  percent,
  record,
  signed,
  signedSd,
  speculativeHeadToHead,
  teamPath,
  winShare,
} from "../stats/eras";
import { INITIAL_PAIR, clearestFavourites, eraPayload, runId, toRun } from "./eras";

const run = (
  edition: string,
  team: string,
  extra: Partial<TeamEdition> = {},
  games: [number, number] = [10, 2],
): TeamEdition => ({
  edition,
  team,
  key: team,
  region: "region:lck",
  series: { wins: 4, losses: 1 },
  games: { wins: games[0], losses: games[1] },
  gameDiff: games[0] - games[1],
  before: 1600.4,
  rank: 1,
  debut: false,
  ...extra,
});

const editions = [
  {
    id: "ed:worlds-2015",
    name: "Worlds 2015",
    fullName: "2015 Worlds",
    rankings: "/r/15/",
    teams: 3,
  },
  {
    id: "ed:worlds-2024",
    name: "Worlds 2024",
    fullName: "2024 Worlds",
    rankings: "/r/24/",
    teams: 2,
  },
];
const label = (row: TeamEdition) => ({ name: row.team, region: "LCK" });

describe("toRun", () => {
  it("rounds the measures and leaves missing ones out", () => {
    const full = toRun(
      run("ed:worlds-2015", "team:sk-telecom-t1", {
        place: [1, 1],
        z: 1.92693,
        aboveField: 116.2,
        gapToNext: 21.17,
        opposition: 1570.86,
        performanceGap: 413.96,
      }),
      0,
      label({ team: "team:sk-telecom-t1" } as TeamEdition),
    );
    expect(full).toEqual({
      id: "worlds-2015/sk-telecom-t1",
      edition: 0,
      name: "team:sk-telecom-t1",
      region: "LCK",
      place: "1st",
      series: [4, 1],
      games: [10, 2],
      before: 1600,
      rank: 1,
      debut: false,
      aboveField: 116,
      z: 1.93,
      gapToNext: 21,
      opposition: 1571,
      performanceGap: 414,
    });
    const bare = toRun(run("ed:worlds-2011", "team:fnatic"), 3, label(run("", "x")));
    expect(bare.place).toBe("—");
    for (const key of ["z", "aboveField", "gapToNext", "opposition", "performanceGap"])
      expect(bare).not.toHaveProperty(key);
  });
});

describe("eraPayload", () => {
  const teams = [
    run("ed:worlds-2015", "team:koo-tigers", { place: [2, 2], performanceGap: 170 }),
    run("ed:worlds-2015", "team:sk-telecom-t1", { place: [1, 1], performanceGap: 414 }),
    run("ed:worlds-2015", "team:no-place", { performanceGap: 500 }),
    run("ed:worlds-2024", "team:t1", { place: [1, 1], performanceGap: 313 }),
    run("ed:worlds-2024", "team:blg", { place: [2, 2], performanceGap: 212 }),
  ];

  it("lists editions newest first, each with its teams by place", () => {
    const payload = eraPayload({ teams }, editions, label, "/teams/");
    expect(payload.editions.map((e) => e.name)).toEqual(["Worlds 2024", "Worlds 2015"]);
    expect(payload.editions[0]).not.toHaveProperty("id");
    expect(payload.runs.map((r) => [r.edition, r.id])).toEqual([
      [0, "worlds-2024/t1"],
      [0, "worlds-2024/blg"],
      [1, "worlds-2015/sk-telecom-t1"],
      [1, "worlds-2015/koo-tigers"],
      [1, "worlds-2015/no-place"],
    ]);
  });

  it("opens on the chosen pair when both exist, else on the two most dominant runs", () => {
    expect(eraPayload({ teams }, editions, label, "/teams/").initial).toEqual(
      INITIAL_PAIR.map(([edition, team]) => runId({ edition, team })),
    );
    const without = teams.filter((t) => t.team !== "team:t1");
    expect(eraPayload({ teams: without }, editions, label, "/teams/").initial).toEqual([
      "worlds-2015/no-place",
      "worlds-2015/sk-telecom-t1",
    ]);
  });
});

describe("clearestFavourites", () => {
  it("keeps only top-rated teams, by their lead in standard deviations", () => {
    const rows = [
      run("ed:a", "x", { gapToNext: 50, gapToNextSd: 0.5 }),
      run("ed:b", "y", { gapToNext: 200, gapToNextSd: 2.5 }),
      run("ed:b", "z", { gapToNext: -200, gapToNextSd: -2.5 }),
      run("ed:c", "w"),
    ];
    expect(clearestFavourites(rows).map((r) => r.team)).toEqual(["y", "x"]);
    expect(clearestFavourites(rows, 1)).toHaveLength(1);
  });
});

describe("formatting", () => {
  it("signs numbers with a true minus", () => {
    expect([signed(116.2), signed(-43.4), signed(0.3)]).toEqual(["+116", "−43", "±0"]);
    expect([signedSd(1.927), signedSd(-0.351), signedSd(0.001)]).toEqual([
      "+1.93",
      "−0.35",
      "0.00",
    ]);
  });

  it("links a run's team page from its ID", () => {
    expect(teamPath({ teamBase: "/base/teams/" }, { id: "worlds-2015/sk-telecom-t1" })).toBe(
      "/base/teams/sk-telecom-t1/",
    );
  });

  it("formats records and shares", () => {
    expect(record([15, 1])).toBe("15–1");
    expect(winShare([15, 1])).toBe(15 / 16);
    expect(winShare([0, 0])).toBeUndefined();
    expect(percent(0.9155)).toBe("92%");
  });
});

describe("speculativeHeadToHead", () => {
  it("compares performance gaps on one scale, as a best-of-five", () => {
    const odds = speculativeHeadToHead({ performanceGap: 414 }, { performanceGap: 313 })!;
    expect(odds.game).toBeCloseTo(eloWinProbability(414, 313), 12);
    expect(odds.series).toBeCloseTo(seriesWinProbability(odds.game, 5), 12);
    expect(odds.series).toBeGreaterThan(odds.game);
    expect(speculativeHeadToHead({ performanceGap: 0 }, {})).toBeUndefined();
  });

  it("puts an even performance at a coin flip against the field", () => {
    expect(fieldWinChance(0)).toBe(0.5);
    expect(fieldWinChance(400)).toBeCloseTo(10 / 11, 12);
  });
});

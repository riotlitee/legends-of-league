import { describe, expect, it } from "vitest";
import { type ScheduledSeries, replayTournament } from "../src/replay";
import { parseRuleset } from "../src/ruleset";
import type { TournamentInput } from "../src/tournament";
import type { PlayedMatch } from "../src/types";
import { teams } from "./helpers";

/** Replays of events still in progress: what is recorded so far, played out with coin flips. */

const groupsRuleset = (count: number) =>
  parseRuleset({
    id: "groups",
    name: "Groups Cup",
    editions: [],
    stages: [
      {
        id: "groups",
        name: "Groups",
        format: {
          type: "groups",
          count,
          format: { type: "roundRobin", legs: 1, bestOf: 1, tiebreakers: [], advance: 1 },
        },
        entrants: [{ entry: true }],
      },
    ],
    placements: [
      { stage: "groups", bucket: "qualified", place: [1, count] },
      { stage: "groups", bucket: "eliminated", place: [count + 1, 99] },
    ],
  });

const groupsInput = (count: number, ids: string[]): TournamentInput => {
  const ruleset = groupsRuleset(count);
  const rule = ruleset.placements[1]!;
  rule.place = [count + 1, ids.length];
  return { ruleset, participants: ids.map((team) => ({ team, entryStage: "groups" })) };
};

/** Series are ordered as created. */
let scheduled = 0;
const series = (
  stage: string,
  a: string,
  b: string,
  bestOf: number,
  score?: [number, number],
): ScheduledSeries => ({
  stage,
  teams: [a, b],
  bestOf,
  number: scheduled++,
  ...(score ? { score } : {}),
});

/** The group each team was placed in by the replay. */
const groupsOf = (matches: PlayedMatch[]): Map<string, string> =>
  new Map(matches.flatMap((m) => m.teams.map((team) => [team, m.group ?? ""] as const)));

describe("a group stage in progress without a recorded draw", () => {
  const ids = teams(8);
  const [t1, t2, t3, t4, t5, t6, t7, t8] = ids;
  // Day one: four series, so who played whom forms four clusters for two groups.
  const dayOne = [
    series("groups", t1!, t2!, 1, [1, 0]),
    series("groups", t3!, t4!, 1, [1, 0]),
    series("groups", t5!, t6!, 1, [0, 1]),
    series("groups", t7!, t8!, 1, [1, 0]),
  ];

  it("keeps teams that have played each other together", () => {
    for (const played of [dayOne, dayOne.slice(0, 3), dayOne.slice(0, 2)]) {
      const { result, unused } = replayTournament(groupsInput(2, ids), played, {
        inProgress: true,
      });
      expect(unused).toEqual([]);
      const group = groupsOf(result.matches);
      for (const s of played) expect(group.get(s.teams[0])).toBe(group.get(s.teams[1]));
      const sizes = [...new Set(group.values())].map(
        (name) => [...group.values()].filter((g) => g === name).length,
      );
      expect(sizes).toEqual([4, 4]);
      expect(result.matches.filter((m) => m.source === "actual")).toHaveLength(played.length);
    }
  });

  it("fills groups of unequal sizes around the clusters", () => {
    // Seven teams in two groups (four and three): t1-t4 are one cluster, so the rest share a group.
    const seven = ids.slice(0, 7);
    const played = [
      series("groups", t1!, t2!, 1, [1, 0]),
      series("groups", t2!, t3!, 1, [1, 0]),
      series("groups", t3!, t4!, 1, [1, 0]),
      series("groups", t5!, t6!, 1, [1, 0]),
    ];
    const { result, unused } = replayTournament(groupsInput(2, seven), played, {
      inProgress: true,
    });
    expect(unused).toEqual([]);
    const group = groupsOf(result.matches);
    expect(new Set([t1, t2, t3, t4].map((t) => group.get(t!))).size).toBe(1);
    expect(new Set([t5, t6, t7].map((t) => group.get(t!))).size).toBe(1);
    // The cluster that played first is group A, as when the series name every group.
    expect(group.get(t1!)).toBe("A");
  });

  it("is reproducible and still fails a strict replay", () => {
    const run = () =>
      replayTournament(groupsInput(2, ids), dayOne.slice(0, 2), { inProgress: true }).result;
    expect(run().matches).toEqual(run().matches);
    expect(() => replayTournament(groupsInput(2, ids), dayOne)).toThrow(/form 4 groups/);
  });

  it("fails when what was played cannot fit the groups", () => {
    // Five teams who played each other cannot share a group of four.
    const chain = [t2, t3, t4, t5].map((team) => series("groups", t1!, team!, 1, [1, 0]));
    expect(() => replayTournament(groupsInput(2, ids), chain, { inProgress: true })).toThrow(
      /cannot be drawn into groups/,
    );
  });
});

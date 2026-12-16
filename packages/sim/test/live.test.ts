import { describe, expect, it } from "vitest";
import { runSingleElimination } from "../src/formats/elimination";
import { ReplayResolver, type ScheduledSeries, replayTournament } from "../src/replay";
import { parseRuleset } from "../src/ruleset";
import type { Format } from "../src/ruleset";
import type { TournamentInput } from "../src/tournament";
import type { Entrant, PlayedMatch } from "../src/types";
import { context, teams } from "./helpers";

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

type Bracket = Extract<Format, { type: "singleElimination" }>;
const bracket = (seeding: Bracket["seeding"]): Bracket => ({
  type: "singleElimination",
  bestOf: [5, 5, 5],
  seeding,
});

/** Semifinal pairs as sorted keys, from a bracket run on known quarterfinals. */
function semifinals(
  seeding: Bracket["seeding"],
  field: Entrant[],
  known: ScheduledSeries[],
  seed: number,
): string[] {
  const resolver = new ReplayResolver(known, { lenient: true });
  const outcome = runSingleElimination(
    bracket(seeding),
    "knockout",
    field,
    context(seed, { resolver }),
  );
  expect(resolver.unused()).toEqual([]);
  return outcome.matches
    .filter((m) => m.label === "Semifinal")
    .map((m) => [...m.teams].sort().join(" vs "))
    .sort();
}

const won = (a: string, b: string) => series("knockout", a, b, 5, [3, 0]);

describe("a knockout in progress whose later rounds are not recorded", () => {
  const seeds = teams(8);
  const [s1, s2, s3, s4, s5, s6, s7, s8] = seeds as string[];

  it("pairs standard seeding's quarterfinals as the format seeds them", () => {
    // Played in seed order, which is not bracket order (1-8 and 4-5 meet in the semifinals).
    const known = [won(s1!, s8!), won(s2!, s7!), won(s3!, s6!), won(s4!, s5!)];
    for (const seed of [1, 2, 3]) {
      expect(
        semifinals(
          "standard",
          seeds.map((team) => ({ team })),
          known,
          seed,
        ),
      ).toEqual([`${s1} vs ${s4}`, `${s2} vs ${s3}`]);
    }
  });

  it("completes a partly scheduled first round in bracket order", () => {
    const known = [won(s1!, s8!), won(s2!, s7!)];
    expect(
      semifinals(
        "standard",
        seeds.map((team) => ({ team })),
        known,
        1,
      ),
    ).toEqual([`${s1} vs ${s4}`, `${s2} vs ${s3}`]);
  });

  it("keeps group mates in opposite halves of a group draw", () => {
    // Winners of groups A-D, then runners-up. Group A's teams meet in the first and second
    // quarterfinals, so those two can't be neighbours.
    const field: Entrant[] = seeds.map((team, i) => ({ team, group: "ABCD".charAt(i % 4) }));
    const [wa, wb, wc, wd, ra, rb, rc, rd] = seeds as string[];
    const known = [won(wa!, rb!), won(wb!, ra!), won(wc!, rd!), won(wd!, rc!)];
    const forbidden = [`${wa} vs ${wb}`, `${wc} vs ${wd}`];
    for (let seed = 1; seed <= 20; seed++) {
      const semis = semifinals("groupDraw", field, known, seed);
      for (const pair of forbidden) expect(semis).not.toContain(pair);
    }
  });

  it("keeps undefeated Swiss teams apart", () => {
    const record = (losses: number) => ({ wins: 3, losses });
    const field: Entrant[] = seeds.map((team, i) => ({
      team,
      record: record(i < 2 ? 0 : i < 5 ? 1 : 2),
    }));
    // 3-0 teams s1 and s2 play the first two quarterfinals against 3-2 teams.
    const known = [won(s1!, s6!), won(s2!, s7!), won(s3!, s4!), won(s5!, s8!)];
    for (let seed = 1; seed <= 20; seed++) {
      expect(semifinals("swissKnockout", field, known, seed)).not.toContain(`${s1} vs ${s2}`);
    }
  });

  it("follows a later round that is only partly scheduled", () => {
    // The first semifinal is set (winners of the first and third quarterfinals); the second
    // must then be between the other two winners.
    const [a, b, c, d, e, f, g, h] = seeds as string[];
    const known = [
      won(a!, b!),
      won(c!, d!),
      won(e!, f!),
      won(g!, h!),
      series("knockout", a!, e!, 5),
    ];
    for (let seed = 1; seed <= 10; seed++) {
      expect(
        semifinals(
          "random",
          seeds.map((team) => ({ team })),
          known,
          seed,
        ),
      ).toEqual([`${a} vs ${e}`, `${c} vs ${g}`]);
    }
  });
});

describe("a large knockout in progress", () => {
  it("keeps the schedule's order instead of comparing every bracket", () => {
    // 32 teams: about 6e8 brackets, far too many to list. The first round is all scheduled.
    const field = teams(32);
    const known = Array.from({ length: 16 }, (_, i) => won(field[2 * i]!, field[2 * i + 1]!));
    const resolver = new ReplayResolver(known, { lenient: true });
    const outcome = runSingleElimination(
      { type: "singleElimination", bestOf: [5, 5, 5, 5, 5], seeding: "random" },
      "knockout",
      field.map((team) => ({ team })),
      context(1, { resolver }),
    );
    expect(resolver.unused()).toEqual([]);
    const second = outcome.matches.filter(
      (m) => !known.some((k) => k.teams.join() === m.teams.join()),
    );
    // Schedule order: winners of series 2k and 2k+1 meet next.
    expect(second[0]?.teams).toEqual([field[0], field[2]]);
  });
});

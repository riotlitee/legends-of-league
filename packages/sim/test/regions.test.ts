import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  runDoubleElimination,
  runSingleElimination,
  seedBracket,
} from "../src/formats/elimination";
import { runGroups } from "../src/formats/groups";
import { runSwiss } from "../src/formats/swiss";
import {
  dealAcrossRegions,
  fewestClashes,
  pairAcrossRegions,
  regionClashes,
  regionsOf,
} from "../src/regions";
import { createRng } from "../src/rng";
import type { Format } from "../src/ruleset";
import type { Entrant } from "../src/types";
import { context, teams } from "./helpers";

/** Teams with regions: `sizes[r]` teams from region r. */
const field = (sizes: readonly number[]): Entrant[] =>
  sizes.flatMap((size, r) =>
    teams(size, `team:r${r}-`).map((team) => ({ team, region: `region:${r}` })),
  );
const regionOf = (list: readonly Entrant[]) => regionsOf(list);
/** Region counts that sum to `total`, none larger than `max`. */
const regionSizes = (total: number, max: number) =>
  fc.array(fc.integer({ min: 1, max }), { minLength: 1, maxLength: total }).map((sizes) => {
    const out: number[] = [];
    let left = total;
    for (const size of sizes) {
      if (left === 0) break;
      out.push(Math.min(size, left));
      left -= Math.min(size, left);
    }
    while (left > 0) {
      out.push(Math.min(max, left));
      left -= Math.min(max, left);
    }
    return out;
  });

describe("pairing across regions", () => {
  it("pairs every team with another region whenever no region holds more than half", () => {
    fc.assert(
      fc.property(regionSizes(16, 8), fc.integer(), (sizes, seed) => {
        const list = field(sizes);
        const order = createRng(seed).shuffle(list.map((e) => e.team));
        const pairs = pairAcrossRegions(order, regionOf(list));
        expect(pairs).toBeDefined();
        expect(pairs!.flat().sort()).toEqual([...order].sort());
        expect(regionClashes(pairs!, regionOf(list))).toBe(0);
      }),
      { numRuns: 200 },
    );
  });

  it("gives up when one region holds more than half, or a pairing would be a rematch", () => {
    const list = field([5, 3]);
    expect(
      pairAcrossRegions(
        list.map((e) => e.team),
        regionOf(list),
      ),
    ).toBeUndefined();
    const two = field([1, 1]);
    const [a, b] = two.map((e) => e.team) as [string, string];
    expect(pairAcrossRegions([a, b], regionOf(two), new Set([[a, b].sort().join("|")]))).toBe(
      undefined,
    );
  });

  it("treats teams without a region as their own region", () => {
    const of = regionsOf([{ team: "a" }, { team: "b" }]);
    expect(of("a")).not.toBe(of("b"));
  });
});

describe("dealing groups across regions", () => {
  it("spreads every region as evenly as the groups allow", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 4 }),
        fc.integer({ min: 3, max: 6 }),
        fc.integer(),
        (count, size, seed) => {
          const total = count * size;
          const sizes = fc.sample(regionSizes(total, count + 1), { seed, numRuns: 1 })[0]!;
          const list = field(sizes);
          const groups = dealAcrossRegions(
            list.map((e) => e.team),
            Array.from({ length: count }, () => size),
            regionOf(list),
            createRng(seed),
          );
          expect(groups.map((g) => g.length)).toEqual(groups.map(() => size));
          expect(groups.flat().sort()).toEqual(list.map((e) => e.team).sort());
          sizes.forEach((members, r) => {
            const most = Math.max(
              ...groups.map((g) => g.filter((t) => t.startsWith(`team:r${r}-`)).length),
            );
            expect(most).toBe(Math.ceil(members / count));
          });
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("fewest clashes", () => {
  it("keeps the first clash-free draw, else the draw with the fewest clashes", () => {
    const list = field([2, 2]);
    const [a1, a2, b1, b2] = list.map((e) => e.team) as [string, string, string, string];
    const draws: [string, string][][] = [
      [
        [a1, a2],
        [b1, b2],
      ],
      [
        [a1, b1],
        [a2, b2],
      ],
    ];
    let next = 0;
    expect(fewestClashes(() => draws[next++]!, regionOf(list))).toEqual(draws[1]);
    expect(next).toBe(2);
    expect(fewestClashes(() => draws[0]!, regionOf(list), 5)).toEqual(draws[0]);
  });
});

const plain: Extract<Format, { type: "swiss" }> = {
  type: "swiss",
  wins: 3,
  losses: 3,
  bestOf: { default: 1, decisive: 3 },
  rematches: "avoid",
};
const swiss = { ...plain, separateRegions: true };

describe("region protection in formats", () => {
  // Worlds-like: four teams from each of two regions, three from two more, two others.
  const worlds = field([4, 4, 3, 3, 1, 1]);

  it("keeps Swiss round 1 free of same-region pairs, and later rounds as before", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const outcome = runSwiss(swiss, "swiss", worlds, context(seed));
        const round1 = outcome.matches.filter((m) => m.label === "Round 1");
        expect(round1).toHaveLength(8);
        expect(
          regionClashes(
            round1.map((m) => m.teams),
            regionOf(worlds),
          ),
        ).toBe(0);
        expect(outcome.buckets["qualified"]).toHaveLength(8);
      }),
      { numRuns: 50 },
    );
  });

  it("draws Swiss round 1 exactly as before when it is off", () => {
    const on = runSwiss({ ...plain, separateRegions: false }, "swiss", worlds, context(3));
    const off = runSwiss(plain, "swiss", worlds, context(3));
    expect(on.matches).toEqual(off.matches);
  });

  it("puts teams from one region in different groups", () => {
    const format: Extract<Format, { type: "groups" }> = {
      type: "groups",
      count: 4,
      format: {
        type: "roundRobin",
        legs: 1,
        legsBySize: {},
        bestOf: 1,
        tiebreakers: [],
        advance: 2,
      },
      separateRegions: true,
    };
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const outcome = runGroups(format, "groups", worlds, context(seed));
        const groupOf = new Map(outcome.matches.flatMap((m) => m.teams.map((t) => [t, m.group])));
        for (const a of worlds) {
          for (const b of worlds) {
            if (a !== b && a.region === b.region) {
              expect(groupOf.get(a.team)).not.toBe(groupOf.get(b.team));
            }
          }
        }
      }),
      { numRuns: 50 },
    );
  });

  it("keeps a drawn first round free of same-region pairs", () => {
    const eight = field([2, 2, 2, 1, 1]);
    const single: Extract<Format, { type: "singleElimination" }> = {
      type: "singleElimination",
      bestOf: [5, 5, 5],
      seeding: "random",
      separateRegions: true,
    };
    const double: Extract<Format, { type: "doubleElimination" }> = {
      type: "doubleElimination",
      bestOf: 5,
      seeding: "random",
      separateRegions: true,
    };
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        for (const outcome of [
          runSingleElimination(single, "ko", eight, context(seed)),
          runDoubleElimination(double, "ko", eight, context(seed)),
        ]) {
          const first = outcome.matches.slice(0, 4).map((m) => m.teams);
          expect(regionClashes(first, regionOf(eight))).toBe(0);
        }
      }),
      { numRuns: 50 },
    );
  });

  it("keeps the post-Swiss and group-stage draws' own rules first", () => {
    // Swiss records: two undefeated, three 3-1, three 3-2.
    const records = [0, 0, 1, 1, 1, 2, 2, 2];
    const swissField = field([2, 2, 2, 2]).map((e, i) => ({
      ...e,
      record: { wins: 3, losses: records[i]! },
    }));
    // Group winners A-D first, then runners-up A-D; A's two teams share a region, as do B's.
    const groupField: Entrant[] = ["A", "B", "C", "D", "A", "B", "C", "D"].map((group, i) => ({
      team: `team:${group}${i < 4 ? 1 : 2}`,
      group,
      region: ["x", "y", "x", "y", "z", "w", "z", "w"][i]!,
    }));
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const knockout = seedBracket("swissKnockout", swissField, createRng(seed), true);
        expect(regionClashes(knockout, regionOf(swissField))).toBe(0);
        const undefeated = new Set(
          swissField.filter((e) => e.record.losses === 0).map((e) => e.team),
        );
        const halves = [knockout.slice(0, 2).flat(), knockout.slice(2).flat()];
        expect(halves.map((h) => h.filter((t) => undefeated.has(t)).length)).toEqual([1, 1]);

        const drawn = seedBracket("groupDraw", groupField, createRng(seed), true);
        expect(regionClashes(drawn, regionOf(groupField))).toBe(0);
        const group = (team: string) => team.slice(5, 6);
        expect(drawn.every(([w, r]) => group(w) !== group(r))).toBe(true);
      }),
      { numRuns: 50 },
    );
  });
});

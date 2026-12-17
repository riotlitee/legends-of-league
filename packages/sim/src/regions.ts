/**
 * Region protection for draws: teams from the same region kept apart where the field allows it.
 * Rulesets switch it on per stage (`separateRegions`); without it, draws ignore regions. Every
 * helper here is deterministic for a given Rng, and none draws more than the draw it replaces.
 */
import { at } from "./context";
import type { Rng } from "./rng";
import { pairKey } from "./schedule";
import type { Entrant, TeamId } from "./types";

/** A team's region; a team without one only clashes with itself. */
export type RegionOf = (team: TeamId) => string;

export function regionsOf(entrants: readonly Entrant[]): RegionOf {
  const regions = new Map(entrants.map((e) => [e.team, e.region]));
  return (team) => regions.get(team) ?? `team|${team}`;
}

/** How many pairs are between two teams of the same region. */
export function regionClashes(pairs: readonly [TeamId, TeamId][], regionOf: RegionOf): number {
  return pairs.filter(([a, b]) => regionOf(a) === regionOf(b)).length;
}

/**
 * Draws up to `attempts` times and keeps the first draw without a same-region pair, or else the
 * one with the fewest.
 */
export function fewestClashes(
  draw: () => [TeamId, TeamId][],
  regionOf: RegionOf,
  attempts = 100,
): [TeamId, TeamId][] {
  let best = draw();
  let fewest = regionClashes(best, regionOf);
  for (let attempt = 1; attempt < attempts && fewest > 0; attempt++) {
    const pairs = draw();
    const clashes = regionClashes(pairs, regionOf);
    if (clashes < fewest) [best, fewest] = [pairs, clashes];
  }
  return best;
}

function largestRegion(teams: readonly TeamId[], regionOf: RegionOf): number {
  const counts = new Map<string, number>();
  for (const team of teams) counts.set(regionOf(team), (counts.get(regionOf(team)) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}

/**
 * Pairs the teams (taken in `order`) so that no pair shares a region and no pair has met
 * (`played`). Undefined when that's impossible. A pairing across regions exists exactly when no
 * region holds more than half the teams, so the search never follows a pair that breaks this.
 */
export function pairAcrossRegions(
  order: readonly TeamId[],
  regionOf: RegionOf,
  played: ReadonlySet<string> = new Set(),
): [TeamId, TeamId][] | undefined {
  const search = (remaining: TeamId[]): [TeamId, TeamId][] | undefined => {
    const [first, ...rest] = remaining;
    if (first === undefined) return [];
    for (const partner of rest) {
      if (regionOf(partner) === regionOf(first) || played.has(pairKey(first, partner))) continue;
      const left = rest.filter((team) => team !== partner);
      if (largestRegion(left, regionOf) * 2 > left.length) continue;
      const tail = search(left);
      if (tail) return [[first, partner], ...tail];
    }
    return undefined;
  };
  if (order.length % 2 !== 0 || largestRegion(order, regionOf) * 2 > order.length) return undefined;
  return search([...order]);
}

/**
 * Deals teams into groups of the given sizes, spreading every region as evenly as the sizes
 * allow: the largest regions are placed first, each team into a group with the fewest teams of
 * its region (then the most room left), ties drawn at random.
 */
export function dealAcrossRegions(
  teams: readonly TeamId[],
  sizes: readonly number[],
  regionOf: RegionOf,
  rng: Rng,
): TeamId[][] {
  const groups: TeamId[][] = sizes.map(() => []);
  const byRegion = new Map<string, TeamId[]>();
  for (const team of rng.shuffle(teams)) {
    byRegion.set(regionOf(team), [...(byRegion.get(regionOf(team)) ?? []), team]);
  }
  const regions = [...byRegion.entries()].sort(([, a], [, b]) => b.length - a.length);
  for (const [region, members] of regions) {
    for (const team of members) {
      const open = groups
        .map((group, g) => ({
          g,
          same: group.filter((t) => regionOf(t) === region).length,
          room: at(sizes, g) - group.length,
        }))
        .filter(({ room }) => room > 0);
      const fewest = Math.min(...open.map((o) => o.same));
      const most = Math.max(...open.filter((o) => o.same === fewest).map((o) => o.room));
      const choices = open.filter((o) => o.same === fewest && o.room === most);
      at(groups, at(choices, rng.int(choices.length)).g).push(team);
    }
  }
  return groups;
}

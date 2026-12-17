import { type Context, SimulationError, at, must } from "../context";
import { dealAcrossRegions, regionsOf } from "../regions";
import type { Rng } from "../rng";
import type { Format } from "../ruleset";
import type { Entrant, PlayedMatch, StageOutcome, TeamId } from "../types";
import { runGsl } from "./gsl";
import { runRoundRobin } from "./roundRobin";

type GroupsFormat = Extract<Format, { type: "groups" }>;

/**
 * Several parallel groups of the same format. Bucket lists are merged group by group, so
 * "qualified:1" lists every group winner in group order.
 */
export function runGroups(
  format: GroupsFormat,
  stage: string,
  entrants: readonly Entrant[],
  ctx: Context,
): StageOutcome {
  const teams = entrants.map((e) => e.team);
  const groups = ctx.groups({ stage, count: format.count, teams }, (together) => {
    const sizes = Array.from(
      { length: format.count },
      (_, i) => Math.floor(teams.length / format.count) + (i < teams.length % format.count ? 1 : 0),
    );
    if (together.length === 0 && format.separateRegions) {
      return dealAcrossRegions(teams, sizes, regionsOf(entrants), ctx.rng);
    }
    if (together.length === 0) {
      const dealt: TeamId[][] = Array.from({ length: format.count }, () => []);
      ctx.rng.shuffle(teams).forEach((team, i) => at(dealt, i % format.count).push(team));
      return dealt;
    }
    const drawn = drawAround(teams, sizes, together, ctx.rng);
    if (!drawn) {
      throw new SimulationError(
        `${stage}: the teams that have met cannot be drawn into groups of ${sizes.join(", ")}`,
      );
    }
    return drawn;
  });

  const matches: PlayedMatch[] = [];
  const buckets: StageOutcome["buckets"] = {};
  for (const { name: group, teams: members } of groups) {
    const groupEntrants = members.map((team): Entrant => ({
      ...must(
        entrants.find((e) => e.team === team),
        team,
      ),
      group,
    }));
    const label = `Group ${group}`;
    const outcome =
      format.format.type === "gsl"
        ? runGsl(format.format, stage, groupEntrants, ctx, label)
        : runRoundRobin(format.format, stage, groupEntrants, ctx, label);
    matches.push(...outcome.matches.map((match) => ({ ...match, group })));
    for (const [name, list] of Object.entries(outcome.buckets)) {
      buckets[name] = [...(buckets[name] ?? []), ...list];
    }
  }
  return { stage, matches, buckets };
}

/**
 * Draws teams into groups of the given sizes, keeping each set in `together` in one group:
 * sets go largest first into random groups with room (backtracking if one doesn't fit), then
 * the other teams fill the gaps at random. Groups are ordered by the first set they hold, so
 * when the sets are listed in the order they first played, the group that played first is "A".
 * Undefined if the sets can't fit.
 */
export function drawAround(
  teams: readonly TeamId[],
  sizes: readonly number[],
  together: readonly TeamId[][],
  rng: Rng,
): TeamId[][] | undefined {
  const groups: TeamId[][] = sizes.map(() => []);
  const room = (g: number) => at(sizes, g) - at(groups, g).length;
  const sets = rng.shuffle(together).sort((a, b) => b.length - a.length);
  const place = (index: number): boolean => {
    const set = sets[index];
    if (!set) return true;
    const tried = new Set<number>();
    for (const g of rng.shuffle(sizes.map((_, i) => i))) {
      // Groups with the same room left are interchangeable for what still has to fit.
      if (room(g) < set.length || tried.has(room(g))) continue;
      tried.add(room(g));
      at(groups, g).push(...set);
      if (place(index + 1)) return true;
      at(groups, g).splice(-set.length);
    }
    return false;
  };
  if (!place(0)) return undefined;
  const placed = new Set(together.flat());
  const open = sizes.flatMap((_, g) => Array.from({ length: room(g) }, () => g));
  rng
    .shuffle(teams.filter((team) => !placed.has(team)))
    .forEach((team, i) => at(groups, at(open, i)).push(team));
  const first = (group: TeamId[]) => {
    const index = together.findIndex((set) => set.some((team) => group.includes(team)));
    return index === -1 ? together.length : index;
  };
  return groups
    .map((group, g) => ({ group, g }))
    .sort((a, b) => first(a.group) - first(b.group) || a.g - b.g)
    .map(({ group }) => group);
}

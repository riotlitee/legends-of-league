/** The shapes a bracket's first round can take: which series' winners meet in later rounds. */
import type { TeamId } from "./types";

type Pair = readonly [TeamId, TeamId];

function combinations<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  return items.flatMap((item, i) =>
    combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  );
}

/**
 * Every distinct bracket a first round's pairs can form (a power of two of them), each in
 * bracket order: the winners of pairs 2k and 2k+1 meet next, and so on up. Brackets that only
 * swap halves are the same bracket and are listed once.
 */
export function bracketOrders<P extends Pair>(pairs: readonly P[]): P[][] {
  const [first, ...rest] = pairs;
  if (!first || pairs.length <= 2) return [[...pairs]];
  return combinations(rest, pairs.length / 2 - 1).flatMap((mates) => {
    const others = rest.filter((pair) => !mates.includes(pair));
    return bracketOrders([first, ...mates]).flatMap((top) =>
      bracketOrders(others).map((bottom) => [...top, ...bottom]),
    );
  });
}

/** The same key for two orders of a first round that make the same bracket. */
export function bracketKey(order: readonly Pair[]): string {
  if (order.length === 1) return `(${[...(order[0] ?? [])].sort().join(" ")})`;
  const half = order.length / 2;
  const sides = [bracketKey(order.slice(0, half)), bracketKey(order.slice(half))].sort();
  return `(${sides.join(" ")})`;
}

/** The half of the bracket (0 or 1) each team starts in. */
export function bracketHalves(order: readonly Pair[]): Map<TeamId, number> {
  return new Map(
    order.flatMap((pair, i) => pair.map((team) => [team, i < order.length / 2 ? 0 : 1] as const)),
  );
}

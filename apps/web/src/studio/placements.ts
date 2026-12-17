/**
 * Placement distributions from a Monte Carlo result, for the odds table and placement chart.
 * Pure, so it is unit tested.
 *
 * `MonteCarloResult.teams[team].placements` maps the engine's place labels ("1", "3-4", "5-8")
 * to the share of runs that ended there. Teams eliminated together share a range of places,
 * and each range stays one bucket here: it is never split into single places.
 *
 * Where ties stay shared (2013–2022 groups), the ranges overlap: one run's group ends 9th, the
 * next run's three-way tie 9th–11th, another's 10th–15th. The compact views merge overlapping
 * ranges into tiers (here 9th–16th), so every tier is disjoint and "this place or better" is
 * exact; the exact ranges stay listed within each tier.
 */
import type { MonteCarloResult, TeamOutlook } from "@lol/sim";

export interface PlaceBucket {
  /** The engine's label, the key into `placements`. */
  key: string;
  from: number;
  to: number;
  /** Short label, e.g. "3–4". */
  label: string;
  /** Spelled out, e.g. "3rd–4th". */
  ordinal: string;
}

export interface PlaceShare {
  bucket: PlaceBucket;
  /** Share of runs ending in this bucket. */
  share: number;
}

/** Overlapping buckets merged into one range of places. */
export interface PlaceTier {
  from: number;
  to: number;
  label: string;
  ordinal: string;
  /** The exact buckets in the tier, best first. */
  buckets: PlaceBucket[];
}

export interface TierShare {
  tier: PlaceTier;
  /** Share of runs ending in this tier. */
  share: number;
  /** Share of runs ending in this tier or a better one. */
  orBetter: number;
  /** The exact buckets the team reached within the tier. */
  parts: PlaceShare[];
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st, … */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** A place range as text: `3–4`, or `3rd–4th` with `ordinals`. */
export function rangeLabel([from, to]: readonly [number, number], ordinals = false): string {
  const show = ordinals ? ordinal : String;
  return from === to ? show(from) : `${show(from)}–${show(to)}`;
}

function parseKey(key: string): PlaceBucket {
  const [from, to = from] = key.split("-").map(Number) as [number, number?];
  return {
    key,
    from,
    to,
    label: rangeLabel([from, to]),
    ordinal: rangeLabel([from, to], true),
  };
}

/** Every place bucket any team reached, best first, so every team is read on the same scale. */
export function placeBuckets(result: MonteCarloResult): PlaceBucket[] {
  const keys = new Set(Object.values(result.teams).flatMap((t) => Object.keys(t.placements)));
  return [...keys].map(parseKey).sort((a, b) => a.from - b.from || a.to - b.to);
}

/** A team's share of runs in each bucket (zero where it never finished there). */
export function placeShares(outlook: TeamOutlook, buckets: PlaceBucket[]): PlaceShare[] {
  return buckets.map((bucket) => ({ bucket, share: outlook.placements[bucket.key] ?? 0 }));
}

/** Buckets (sorted as `placeBuckets` gives them) merged wherever their ranges overlap. */
export function placeTiers(buckets: PlaceBucket[]): PlaceTier[] {
  const tiers: PlaceTier[] = [];
  for (const bucket of buckets) {
    const last = tiers.at(-1);
    if (last && bucket.from <= last.to) {
      last.to = Math.max(last.to, bucket.to);
      last.buckets.push(bucket);
    } else
      tiers.push({ from: bucket.from, to: bucket.to, label: "", ordinal: "", buckets: [bucket] });
  }
  return tiers.map((tier) => ({
    ...tier,
    label: rangeLabel([tier.from, tier.to]),
    ordinal: rangeLabel([tier.from, tier.to], true),
  }));
}

/** A team's share of runs in each tier, with the running share of that tier or better. */
export function tierShares(outlook: TeamOutlook, tiers: PlaceTier[]): TierShare[] {
  let orBetter = 0;
  return tiers.map((tier) => {
    const parts = placeShares(outlook, tier.buckets).filter((p) => p.share > 0);
    const share = parts.reduce((sum, p) => sum + p.share, 0);
    orBetter += share;
    return { tier, share, orBetter: Math.min(orBetter, 1), parts };
  });
}

/** The largest share any team has of any one tier, for drawing every team on one scale. */
export function largestShare(result: MonteCarloResult, tiers: PlaceTier[]): number {
  return Math.max(
    0,
    ...Object.values(result.teams).flatMap((t) => tierShares(t, tiers).map((s) => s.share)),
  );
}

/** Share of runs where the team finished at or above `position`. */
export function atLeast(placements: Record<string, number>, position: number): number {
  return Object.entries(placements)
    .filter(([label]) => Number(label.split("-")[0]) <= position)
    .reduce((sum, [, share]) => sum + share, 0);
}

/** Teams by championship, then final, then top-4 share: the odds table's order. */
export function rankTeams(result: MonteCarloResult) {
  return Object.entries(result.teams)
    .map(([team, outlook]) => ({
      team,
      outlook,
      final: atLeast(outlook.placements, 2),
      top4: atLeast(outlook.placements, 4),
    }))
    .sort(
      (a, b) => b.outlook.champion - a.outlook.champion || b.final - a.final || b.top4 - a.top4,
    );
}

/** A share as a percentage: a dash for never, `<0.1%` for rare. */
export const percent = (share: number) =>
  share === 0 ? "–" : share < 0.001 ? "<0.1%" : `${(share * 100).toFixed(1)}%`;

export type RankedTeam = ReturnType<typeof rankTeams>[number];

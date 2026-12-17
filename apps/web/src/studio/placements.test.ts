import type { MonteCarloResult } from "@lol/sim";
import { describe, expect, it } from "vitest";
import { archive } from "../lib/archive";
import { buildPayload } from "../lib/studio-data";
import {
  largestShare,
  ordinal,
  percent,
  placeBuckets,
  placeShares,
  placeTiers,
  rangeLabel,
  rankTeams,
  tierShares,
} from "./placements";

const result: MonteCarloResult = {
  iterations: 4,
  seed: 1,
  teams: {
    "team:a": { champion: 0.5, placements: { "1": 0.5, "3-4": 0.25, "9-11": 0.25 }, reached: {} },
    "team:b": { champion: 0.5, placements: { "1": 0.5, "2": 0.5 }, reached: {} },
    "team:c": { champion: 0, placements: { "2": 0.5, "12-13": 0.25, "9-10": 0.25 }, reached: {} },
  },
};

describe("placement distributions", () => {
  it("spells out places", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "111th",
    ]);
    expect(rangeLabel([3, 4])).toBe("3–4");
    expect(rangeLabel([5, 5], true)).toBe("5th");
    expect(rangeLabel([21, 22], true)).toBe("21st–22nd");
  });

  it("keeps shared places as ranges, best first, across every team", () => {
    expect(placeBuckets(result).map((b) => b.key)).toEqual([
      "1",
      "2",
      "3-4",
      "9-10",
      "9-11",
      "12-13",
    ]);
    expect(placeBuckets(result)[2]).toEqual({
      key: "3-4",
      from: 3,
      to: 4,
      label: "3–4",
      ordinal: "3rd–4th",
    });
  });

  it("gives each team a share per bucket", () => {
    const shares = placeShares(result.teams["team:a"]!, placeBuckets(result));
    expect(shares.map((s) => s.share)).toEqual([0.5, 0, 0.25, 0, 0.25, 0]);
  });

  it("merges overlapping ranges into tiers, keeping the exact ranges", () => {
    const tiers = placeTiers(placeBuckets(result));
    expect(tiers.map((t) => [t.label, t.ordinal, t.buckets.map((b) => b.key)])).toEqual([
      ["1", "1st", ["1"]],
      ["2", "2nd", ["2"]],
      ["3–4", "3rd–4th", ["3-4"]],
      ["9–11", "9th–11th", ["9-10", "9-11"]],
      ["12–13", "12th–13th", ["12-13"]],
    ]);
    const a = tierShares(result.teams["team:a"]!, tiers);
    expect(a.map((s) => s.share)).toEqual([0.5, 0, 0.25, 0.25, 0]);
    expect(a.map((s) => s.orBetter)).toEqual([0.5, 0.5, 0.75, 1, 1]);
    expect(a[3]!.parts.map((p) => [p.bucket.key, p.share])).toEqual([["9-11", 0.25]]);
    const c = tierShares(result.teams["team:c"]!, tiers);
    expect(c.map((s) => s.share)).toEqual([0, 0.5, 0, 0.25, 0.25]);
    expect(largestShare(result, tiers)).toBe(0.5);
  });

  it("chains ranges that only overlap through each other", () => {
    const placements = Object.fromEntries(
      ["9", "9-10", "10-15", "16", "17-20"].map((k) => [k, 0.2]),
    );
    const buckets = placeBuckets({
      iterations: 5,
      seed: 1,
      teams: { "team:a": { champion: 0, placements, reached: {} } },
    });
    expect(placeTiers(buckets).map((t) => t.label)).toEqual(["9–15", "16", "17–20"]);
  });

  it("ranks teams by title, then final, then top-4 odds", () => {
    expect(rankTeams(result).map((r) => [r.team, r.final, r.top4])).toEqual([
      ["team:b", 1, 1],
      ["team:a", 0.5, 0.75],
      ["team:c", 0.5, 0.5],
    ]);
  });

  it("formats shares", () => {
    expect([0, 0.0004, 0.25].map(percent)).toEqual(["–", "<0.1%", "25.0%"]);
  });

  it("adds up to every run for every team in a real edition's odds", () => {
    const bundle = archive.editions.find((b) => b.edition.id === "ed:worlds-2024")!;
    const odds = buildPayload(bundle).preEvent;
    const tiers = placeTiers(placeBuckets(odds));
    // No ties are shared there, so every bucket is its own tier, covering all 20 places.
    expect(tiers.map((t) => t.label)).toEqual([
      "1",
      "2",
      "3–4",
      "5–8",
      "9–11",
      "12–14",
      "15–16",
      "17–18",
      "19–20",
    ]);
    for (const outlook of Object.values(odds.teams)) {
      const shares = tierShares(outlook, tiers);
      expect(shares.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 9);
      expect(shares.at(-1)!.orBetter).toBeCloseTo(1, 9);
    }
  });

  it("merges shared group ties into one tier per stage", () => {
    const bundle = archive.editions.find((b) => b.edition.id === "ed:worlds-2019")!;
    const odds = buildPayload(bundle).preEvent;
    const buckets = placeBuckets(odds);
    const tiers = placeTiers(buckets);
    expect(tiers.map((t) => t.label)).toEqual(["1", "2", "3–4", "5–8", "9–16", "17–20", "21–24"]);
    expect(buckets.length).toBeGreaterThan(tiers.length);
    for (const outlook of Object.values(odds.teams))
      expect(tierShares(outlook, tiers).reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 9);
  });
});

import { describe, expect, it } from "vitest";
import { editionPhase, isUnderway, lastImported } from "./phase";

const live = { status: "live" as const, dates: { start: "2026-10-15", end: "2026-11-14" } };

describe("editionPhase", () => {
  it.each([
    ["during the event", "2026-11-01T12:00:00Z", "live"],
    ["on its last day", "2026-11-14T23:00:00Z", "live"],
    ["within the grace period", "2026-11-16T23:59:59Z", "live"],
    ["once the grace period is over", "2026-11-17T00:00:01Z", "awaiting-results"],
    ["a month later", "2026-12-16T00:00:00Z", "awaiting-results"],
  ])("a live edition %s is %s", (_, now, expected) => {
    expect(editionPhase(live, new Date(now))).toBe(expected);
  });

  it("trusts a live edition with no end date", () => {
    expect(editionPhase({ ...live, dates: { start: "2026-10-15" } }, new Date("2030-01-01"))).toBe(
      "live",
    );
  });

  it.each(["upcoming", "completed"] as const)("keeps %s as it is", (status) => {
    expect(editionPhase({ ...live, status }, new Date("2030-01-01"))).toBe(status);
  });

  it("counts live and awaiting results as underway", () => {
    expect(
      ["upcoming", "live", "awaiting-results", "completed"].map((p) => isUnderway(p as never)),
    ).toEqual([false, true, true, false]);
  });
});

describe("lastImported", () => {
  it("returns the newest import run's time", () => {
    expect(
      lastImported([
        { importRun: "worlds-2026-20261022T010857Z" },
        { importRun: "worlds-2026-20261103T171427Z" },
        { importRun: "first-stand-2026-20260301T000000Z" },
      ]),
    ).toBe("2026-11-03T17:14:27Z");
  });

  it("ignores runs it can't date", () => {
    expect(lastImported([{ importRun: "hand-curated" }])).toBeUndefined();
  });
});

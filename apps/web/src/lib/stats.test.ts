import type { CrossRegionRecord, OrganizationRecord } from "@lol/data";
import { describe, expect, it } from "vitest";
import {
  regionLabel,
  seriesWinRates,
  tournamentsByAge,
  trendSeries,
  winRate,
  yearSpan,
  yearsIn,
} from "./stats";

const edition = (tournament: string, year: number) => ({ edition: { tournament, year } });

describe("tournamentsByAge", () => {
  it("orders tournaments by their first edition", () => {
    const editions = [edition("msi", 2015), edition("first-stand", 2025), edition("worlds", 2011)];
    expect(tournamentsByAge(["first-stand", "msi", "worlds"], editions)).toEqual([
      "worlds",
      "msi",
      "first-stand",
    ]);
  });
});

describe("winRate", () => {
  it("is a percentage to one decimal, or a dash with nothing played", () => {
    expect(winRate(2, 1)).toBe("66.7%");
    expect(winRate(0, 0)).toBe("—");
  });
});

describe("regionLabel", () => {
  it("adds a region's older abbreviations", () => {
    expect(regionLabel({ label: "LEC", abbreviations: ["EU", "EU LCS", "LEC"] })).toBe(
      "LEC (EU, EU LCS)",
    );
    expect(regionLabel({ label: "LCK", abbreviations: ["LCK"] })).toBe("LCK");
  });
});

describe("seriesWinRates", () => {
  const org = (id: string, wins: number, losses: number): OrganizationRecord => ({
    org: id,
    appearances: 1,
    series: { wins, losses },
    games: { wins: 0, losses: 0 },
  });

  it("leaves out small samples and sorts by rate, then by wins", () => {
    const rows = seriesWinRates(
      [org("a", 5, 5), org("b", 1, 1), org("c", 12, 4), org("d", 6, 2)],
      8,
    );
    expect(rows.map((r) => [r.org, r.rate])).toEqual([
      ["c", 0.75],
      ["d", 0.75],
      ["a", 0.5],
    ]);
  });
});

describe("trendSeries", () => {
  const region = (key: string, byYear: CrossRegionRecord["byYear"]): CrossRegionRecord => ({
    family: {
      key,
      label: key.toUpperCase(),
      abbreviations: ["OLD", key.toUpperCase()],
      regions: [],
    },
    total: { wins: 0, losses: 0 },
    byYear,
  });

  it("keeps the first regions and the years with enough series, in order", () => {
    const series = trendSeries(
      [
        region("lck", { 2016: { wins: 4, losses: 1 }, 2015: { wins: 3, losses: 3 } }),
        region("lpl", { 2015: { wins: 1, losses: 1 } }),
        region("lec", { 2015: { wins: 9, losses: 9 } }),
      ],
      2,
      5,
    );
    expect(series).toEqual([
      {
        label: "LCK",
        eras: "OLD, LCK",
        points: [
          { year: 2015, wins: 3, losses: 3 },
          { year: 2016, wins: 4, losses: 1 },
        ],
      },
      { label: "LPL", eras: "OLD, LPL", points: [] },
    ]);
  });
});

describe("years", () => {
  it("span the first to the last year, inclusive", () => {
    const span = yearSpan([2013, 2011, 2014, 2013]);
    expect(span).toEqual([2011, 2014]);
    expect(yearsIn(span)).toEqual([2011, 2012, 2013, 2014]);
  });
});

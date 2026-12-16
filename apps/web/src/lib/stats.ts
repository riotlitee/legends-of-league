/** Data shaping for the stats page. Pure: it takes the archive's stats rows, not the archive. */
import type { CrossRegionRecord, OrganizationRecord, RegionFamily } from "@lol/data";
import type { TrendSeries } from "../stats/RegionTrend";
import { percent } from "./format";

/** Win rates need a sample: organizations with fewer international series are left out. */
export const MIN_SERIES = 15;
/** Points on the trend chart need this many cross-region series in the year. */
export const MIN_SERIES_PER_YEAR = 5;
/** The chart palette has five validated colours. */
export const TREND_REGIONS = 5;
export const TOP_PLAYERS = 15;

/** Tournament IDs, the one first held earliest first (Worlds, MSI, First Stand). */
export function tournamentsByAge(
  tournaments: Iterable<string>,
  editions: readonly { edition: { tournament: string; year: number } }[],
): string[] {
  const firstYear = (tournament: string) =>
    Math.min(
      ...editions.filter((b) => b.edition.tournament === tournament).map((b) => b.edition.year),
    );
  return [...tournaments].sort((a, b) => firstYear(a) - firstYear(b));
}

/** A win rate to one decimal, or a dash with nothing played. */
export function winRate(wins: number, losses: number): string {
  return percent(wins, wins + losses, 1);
}

/** A region family's latest abbreviation, with its older ones in brackets: "LEC (EU, EU LCS)". */
export function regionLabel(family: Pick<RegionFamily, "label" | "abbreviations">): string {
  const older = family.abbreviations.filter((a) => a !== family.label);
  return older.length > 0 ? `${family.label} (${older.join(", ")})` : family.label;
}

/** Organizations with at least `minSeries` series, best series win rate first. */
export function seriesWinRates(
  records: readonly OrganizationRecord[],
  minSeries = MIN_SERIES,
): (OrganizationRecord & { rate: number })[] {
  return records
    .filter((row) => row.series.wins + row.series.losses >= minSeries)
    .map((row) => ({ ...row, rate: row.series.wins / (row.series.wins + row.series.losses) }))
    .sort((a, b) => b.rate - a.rate || b.series.wins - a.series.wins);
}

/**
 * The trend chart's lines: the first `count` regions (the rows come most series first), each
 * with the years in which it played at least `minPerYear` cross-region series.
 */
export function trendSeries(
  crossRegion: readonly CrossRegionRecord[],
  count = TREND_REGIONS,
  minPerYear = MIN_SERIES_PER_YEAR,
): TrendSeries[] {
  return crossRegion.slice(0, count).map((row) => ({
    label: row.family.label,
    eras: row.family.abbreviations.join(", "),
    points: Object.entries(row.byYear)
      .map(([year, record]) => ({ year: Number(year), ...record }))
      .filter((p) => p.wins + p.losses >= minPerYear)
      .sort((a, b) => a.year - b.year),
  }));
}

/** The first and last of `years`. */
export function yearSpan(years: readonly number[]): [number, number] {
  return [Math.min(...years), Math.max(...years)];
}

/** Every year from the first to the last, inclusive. */
export function yearsIn([first, last]: readonly [number, number]): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

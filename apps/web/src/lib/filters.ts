import { idSlug } from "@lol/data";
import type { EditionBundle } from "@lol/data";
import { archive } from "./archive";

/** One international appearance, as the list filters match it. */
export interface Appearance {
  tournament: string;
  year: number;
  region: string;
  role?: string;
}

export type Option = [value: string, label: string];

export interface FilterOptions {
  regions: Option[];
  tournaments: Option[];
  years: number[];
}

/**
 * The filter value of a region: its abbreviation, so a league that was re-founded under the same
 * name (CBLOL until 2024 and from 2026) is one choice.
 */
export function regionValue(region: string): string {
  const name = archive.entities.regions.get(region)?.abbreviation ?? idSlug(region);
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/** A team's appearance at `bundle`, with its region at the time. */
export function appearanceAt(bundle: EditionBundle, team: string, role?: string): Appearance {
  const region = bundle.edition.participants.find((p) => p.team === team)?.region;
  return {
    tournament: idSlug(bundle.edition.tournament),
    year: bundle.edition.year,
    region: region ? regionValue(region) : "",
    ...(role ? { role } : {}),
  };
}

/** Appearances as a row's `data-appearances`: "worlds:2014:lpl:mid msi:2015:lck:mid". */
export function appearanceTokens(appearances: readonly Appearance[]): string {
  return appearances
    .map((a) => [a.tournament, a.year, a.region, ...(a.role ? [a.role] : [])].join(":"))
    .join(" ");
}

/** The choices the filters offer: only values some row has. */
export function filterOptions(rows: readonly (readonly Appearance[])[]): FilterOptions {
  const regions = new Map<string, string>();
  const tournaments = new Set<string>();
  const years = new Set<number>();
  for (const appearance of rows.flat()) {
    if (appearance.region) regions.set(appearance.region, appearance.region);
    tournaments.add(appearance.tournament);
    years.add(appearance.year);
  }
  for (const region of archive.entities.regions.values()) {
    const value = regionValue(region.id);
    if (regions.has(value)) regions.set(value, region.abbreviation);
  }
  const tournamentName = (slug: string) =>
    archive.entities.tournaments.get(`tour:${slug}`)?.name ?? slug;
  return {
    regions: [...regions].sort((a, b) => a[1].localeCompare(b[1])),
    tournaments: [...tournaments]
      .map((slug): Option => [slug, tournamentName(slug)])
      .sort((a, b) => a[1].localeCompare(b[1])),
    years: [...years].sort((a, b) => a - b),
  };
}

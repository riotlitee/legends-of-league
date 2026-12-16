/** Where an edition stands, as of a given time. Pure, so it can be tested without the archive. */
import type { Edition, ProvenanceRecord } from "@lol/schema";

/**
 * `awaiting-results`: still `live` in the data, but its end date is past by more than
 * {@link RESULTS_GRACE_DAYS}. Leaguepedia fills in the final places within hours, so by then the
 * live sync has stalled or its completion PR is waiting for review; either way the page must not
 * claim the event is in progress.
 */
export type EditionPhase = Edition["status"] | "awaiting-results";

export const RESULTS_GRACE_DAYS = 2;
const DAY_MS = 86_400_000;

export function editionPhase(edition: Pick<Edition, "status" | "dates">, now: Date): EditionPhase {
  if (edition.status !== "live" || !edition.dates.end) return edition.status;
  const endOfLastDay = Date.parse(`${edition.dates.end}T00:00:00Z`) + DAY_MS;
  return now.getTime() > endOfLastDay + RESULTS_GRACE_DAYS * DAY_MS ? "awaiting-results" : "live";
}

/** Live or awaiting results: started, but not yet final. */
export function isUnderway(phase: EditionPhase): boolean {
  return phase === "live" || phase === "awaiting-results";
}

/** When the edition's data was last written by an import, as an ISO timestamp. */
export function lastImported(records: Pick<ProvenanceRecord, "importRun">[]): string | undefined {
  let latest: string | undefined;
  for (const { importRun } of records) {
    // Import runs are named `<edition>-<YYYYMMDDTHHMMSSZ>`.
    const match = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(importRun);
    if (!match) continue;
    const [, y, mo, d, h, mi, s] = match;
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
    if (!latest || iso > latest) latest = iso;
  }
  return latest;
}

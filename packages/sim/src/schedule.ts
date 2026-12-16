/** Helpers for matching and ordering scheduled series, shared by the engine and its callers. */
import type { TeamId } from "./types";

/** The same key for a pair of teams in either order. */
export function pairKey(a: TeamId, b: TeamId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Orders series by start time, then by their number within the day's schedule. */
export function bySchedule(
  a: { start?: string | null; number?: number | null },
  b: { start?: string | null; number?: number | null },
): number {
  return (a.start ?? "").localeCompare(b.start ?? "") || (a.number ?? 0) - (b.number ?? 0);
}

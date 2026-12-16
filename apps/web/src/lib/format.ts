/** Display formatting shared by pages and islands. Pure, so islands can import it. */

/** `part` of `whole` as a percentage, or a dash when there is nothing to divide. */
export function percent(part: number, whole: number, digits = 0): string {
  return whole === 0 ? "—" : `${((part / whole) * 100).toFixed(digits)}%`;
}

/** A series score as winner's games first, e.g. 3–1. */
export function finalScore(score: readonly [number, number]): string {
  return `${Math.max(...score)}–${Math.min(...score)}`;
}

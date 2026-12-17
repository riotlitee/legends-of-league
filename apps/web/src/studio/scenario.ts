/** A Studio scenario: everything needed to reproduce a simulation, small enough for a URL. */
import { z } from "zod";

export const RATING_MIN = 0;
export const RATING_MAX = 4000;

export const ScenarioSchema = z.object({
  v: z.literal(1),
  edition: z.string().regex(/^[a-z0-9-]+$/),
  seed: z.string().min(1).max(64),
  /**
   * Stage to simulate from; earlier stages keep their real results. Null simulates everything,
   * and `NOW` keeps every real result so far (events in progress).
   */
  from: z.string().nullable(),
  /** Picked winners by match: `${stage}|${teamA}|${teamB}` with the teams sorted. */
  picks: z.record(z.string(), z.string()),
  /** Rating overrides by team. */
  ratings: z.record(z.string(), z.number().min(RATING_MIN).max(RATING_MAX)),
  /**
   * Runs the field through another edition's format, named by that edition's slug. Absent: the
   * edition's own format. Optional, so links made before it existed still load unchanged.
   */
  format: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  /** Draw changes; absent: the format's own draws. */
  draw: z
    .object({
      /** Brackets drawn at random instead of by their seeding rule. */
      knockout: z.literal("random").optional(),
      /** Teams from one region kept apart in group draws, Swiss round 1 and drawn brackets. */
      regions: z.literal(true).optional(),
    })
    .optional(),
});

export type Scenario = z.infer<typeof ScenarioSchema>;

/** No ruleset stage has this ID. */
export const NOW = "now";

/** A fresh random seed: eight base-36 characters. */
export function newSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("");
}

export function defaultScenario(edition: string, live = false): Scenario {
  return { v: 1, edition, seed: "1", from: live ? NOW : null, picks: {}, ratings: {} };
}

/** The scenario with another format and draw changes (`undefined` removes them). */
export function withSetup(
  scenario: Scenario,
  format: string | undefined,
  draw: Scenario["draw"],
): Scenario {
  const next: Scenario = { ...scenario };
  delete next.format;
  delete next.draw;
  return { ...next, ...(format !== undefined ? { format } : {}), ...(draw ? { draw } : {}) };
}

/** A typed rating, or undefined while it isn't one (empty, partial or out of range). */
export function parseRating(text: string): number | undefined {
  if (text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) && value >= RATING_MIN && value <= RATING_MAX ? value : undefined;
}

export function pickKey(stage: string, teams: readonly string[]): string {
  return [stage, ...[...teams].sort()].join("|");
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function encodeScenario(scenario: Scenario): string {
  return toBase64Url(JSON.stringify(scenario));
}

export function decodeScenario(text: string): Scenario | undefined {
  try {
    const parsed = ScenarioSchema.safeParse(JSON.parse(fromBase64Url(text)));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Reads `#s=<scenario>` or `#ed=<edition>` (links from edition pages). */
export function scenarioFromHash(
  hash: string,
  defaults: (edition: string) => Scenario = defaultScenario,
): Scenario | undefined {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const encoded = params.get("s");
  if (encoded) return decodeScenario(encoded);
  const edition = params.get("ed");
  return edition && /^[a-z0-9-]+$/.test(edition) ? defaults(edition) : undefined;
}

export function parseScenarioFile(text: string): Scenario | undefined {
  try {
    const parsed = ScenarioSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

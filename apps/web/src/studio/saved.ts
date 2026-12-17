/**
 * Scenarios saved in this browser. A per-viewer convenience: storage can be empty or unavailable
 * (private windows, blocked site data), so every read and write is guarded and the Studio works
 * without it. Links and exported files are the way to keep or share a scenario for good.
 */
import { drawSummary } from "./alternatives";
import { NOW, type Scenario, ScenarioSchema, encodeScenario } from "./scenario";

const KEY = "lol-studio-saved";
/** Oldest saves are dropped beyond this many. */
export const MAX_SAVED = 20;

export interface SavedScenario {
  id: string;
  name: string;
  savedAt: string;
  scenario: Scenario;
}

export function readSaved(): SavedScenario[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item: unknown): SavedScenario[] => {
      if (typeof item !== "object" || item === null) return [];
      const { id, name, savedAt, scenario } = item as Record<string, unknown>;
      const parsed = ScenarioSchema.safeParse(scenario);
      return typeof id === "string" &&
        typeof name === "string" &&
        typeof savedAt === "string" &&
        parsed.success
        ? [{ id, name, savedAt, scenario: parsed.data }]
        : [];
    });
  } catch {
    return [];
  }
}

/** Returns false when the browser won't store it. */
export function writeSaved(saved: SavedScenario[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved.slice(0, MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
}

/**
 * A saved scenario's name: the edition, any other format or draws, where it simulates from, the
 * seed and how many picks it has. `stages` names the ruleset's stages; a stage it doesn't name
 * shows as its ID. `formatLabel` names another format; without it, the format shows as its slug.
 */
export function savedName(
  scenario: Scenario,
  editionName: string | undefined,
  stages: readonly { id: string; name: string }[] = [],
  formatLabel?: string,
): string {
  const from =
    scenario.from === null
      ? "from the start"
      : scenario.from === NOW
        ? "from now"
        : `from ${stages.find((s) => s.id === scenario.from)?.name ?? scenario.from}`;
  const picks = Object.keys(scenario.picks).length;
  return [
    editionName ?? scenario.edition,
    ...(scenario.format !== undefined ? [`${formatLabel ?? scenario.format} format`] : []),
    ...drawSummary(scenario.draw),
    from,
    `seed ${scenario.seed}`,
    ...(picks > 0 ? [`${picks} pick${picks === 1 ? "" : "s"}`] : []),
  ].join(" · ");
}

/** Puts `entry` first, replacing any save of the same scenario. */
export function withSaved(saved: readonly SavedScenario[], entry: SavedScenario): SavedScenario[] {
  const same = encodeScenario(entry.scenario);
  return [entry, ...saved.filter((s) => encodeScenario(s.scenario) !== same)];
}

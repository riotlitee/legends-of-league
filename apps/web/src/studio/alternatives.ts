/**
 * What-ifs that change how an edition is played rather than who wins: its field run through
 * another edition's format, and draws made another way. Both stay simulations, and both are
 * compared with the edition as it really was set up.
 */
import {
  type FieldFit,
  type Format,
  type FormatShape,
  type Ruleset,
  fitField,
  seedOrder,
} from "@lol/sim";
import type { EditionPayload } from "./payload";
import { type Scenario, withSetup } from "./scenario";

/** A format as one or more editions played it (`/simulate/formats.json`). */
export interface FormatOption extends FormatShape {
  /** Slugs of the editions that played exactly this format and field shape, oldest first. */
  editions: string[];
  /** "Worlds 2014–2016". */
  label: string;
  /** The tournament's ID, e.g. "tour:worlds". */
  tournament: string;
}

export interface FormatsIndex {
  formats: FormatOption[];
}

export type FormatFit = Extract<FieldFit, { fits: true }>;

export interface FormatChoice {
  option: FormatOption;
  fit: FormatFit;
}

export interface FormatMisfit {
  option: FormatOption;
  reason: string;
}

/** The option for an edition's format (the edition's slug or any edition that shares it). */
export function findFormat(index: FormatsIndex, slug: string): FormatOption | undefined {
  return index.formats.find((option) => option.editions.includes(slug));
}

/** The edition's field in its own seeding order (see `seedOrder`), with pre-event ratings. */
function seededField(payload: EditionPayload) {
  return seedOrder(payload.participants, payload.ruleset, payload.ratings);
}

/**
 * Every other format, split into those that can take the edition's field and those that can't
 * (with why). Formats of the same tournament come first, newest first.
 */
export function formatChoices(
  payload: EditionPayload,
  index: FormatsIndex,
): { choices: FormatChoice[]; misfits: FormatMisfit[] } {
  const seeded = seededField(payload);
  const newest = (option: FormatOption) => option.editions.at(-1) ?? "";
  const options = index.formats
    .filter((option) => !option.editions.includes(payload.edition.slug))
    .sort(
      (a, b) =>
        Number(b.tournament === payload.edition.tournament) -
          Number(a.tournament === payload.edition.tournament) ||
        a.tournament.localeCompare(b.tournament) ||
        newest(b).localeCompare(newest(a)),
    );
  const choices: FormatChoice[] = [];
  const misfits: FormatMisfit[] = [];
  for (const option of options) {
    const fit = fitField(seeded, option);
    if (fit.fits) choices.push({ option, fit });
    else misfits.push({ option, reason: fit.reason });
  }
  return { choices, misfits };
}

/**
 * The edition's field set up in another format, as a payload with no real results (the field
 * never played this format). `format` marks it, so it is never mistaken for the real edition.
 */
export function formatPayload(
  payload: EditionPayload,
  index: FormatsIndex,
  slug: string,
): { payload: EditionPayload; fit: FormatFit; option: FormatOption } | { reason: string } {
  const option = findFormat(index, slug);
  if (!option) return { reason: "that format isn't in the archive" };
  if (option.editions.includes(payload.edition.slug)) {
    return { reason: "it is this edition's own format" };
  }
  const fit = fitField(seededField(payload), option);
  if (!fit.fits) return { reason: fit.reason };
  // A live forecast belongs to the real format.
  const rest = { ...payload };
  delete rest.forecast;
  const enterAt = fit.input.ruleset.stages[0]?.name ?? fit.enterAt;
  return {
    payload: {
      ...rest,
      edition: { ...payload.edition, live: false },
      ruleset: fit.input.ruleset,
      participants: [...fit.input.participants],
      actualSeries: [],
      scheduledSeries: [],
      groupDraws: [],
      format: { edition: slug, label: option.label, enterAt, skipped: fit.skipped },
    },
    fit,
    option,
  };
}

export type DrawChanges = NonNullable<Scenario["draw"]>;
type Elimination = Extract<Format, { type: "singleElimination" | "doubleElimination" }>;

const SEEDING_NAMES: Record<Elimination["seeding"], string> = {
  standard: "seeded by ranking",
  random: "drawn at random",
  swissKnockout: "drawn by Swiss record",
  groupDraw: "group winners against runners-up",
};

/** How a bracket's first round is set, in words ("drawn by Swiss record"). */
export const seedingName = (seeding: Elimination["seeding"]): string => SEEDING_NAMES[seeding];

const isElimination = (format: Format): format is Elimination =>
  format.type === "singleElimination" || format.type === "doubleElimination";

/**
 * The draw changes a ruleset can take: brackets not already drawn at random can be, and region
 * protection applies to Swiss stages (round 1), group draws and drawn brackets.
 */
export function drawChoices(
  ruleset: Ruleset,
  draw: DrawChanges = {},
): {
  /** Brackets that a random draw would change, with how they're seeded now. */
  brackets: { id: string; name: string; seeding: Elimination["seeding"] }[];
  /** Stages that region protection would change, as "Swiss Stage (round 1)". */
  regions: string[];
} {
  const brackets = ruleset.stages.flatMap((stage) =>
    isElimination(stage.format) && stage.format.seeding !== "random"
      ? [{ id: stage.id, name: stage.name, seeding: stage.format.seeding }]
      : [],
  );
  const regions = withDraws(ruleset, { ...draw, regions: true }).stages.flatMap((stage) => {
    const { format } = stage;
    if (format.type === "swiss") return [`${stage.name} (round 1)`];
    if (format.type === "groups") return [`${stage.name} (group draw)`];
    if (isElimination(format) && format.seeding !== "standard") {
      return [`${stage.name} (first round)`];
    }
    return [];
  });
  return { brackets, regions };
}

/** The ruleset with the draw changes applied; the same ruleset when there are none. */
export function withDraws(ruleset: Ruleset, draw: DrawChanges | undefined): Ruleset {
  if (!draw?.knockout && !draw?.regions) return ruleset;
  return {
    ...ruleset,
    stages: ruleset.stages.map((stage) => {
      let format: Format = stage.format;
      if (isElimination(format) && draw.knockout === "random") {
        format = { ...format, seeding: "random" };
      }
      if (
        draw.regions &&
        (format.type === "swiss" || format.type === "groups" || isElimination(format))
      ) {
        format = { ...format, separateRegions: true };
      }
      return format === stage.format ? stage : { ...stage, format };
    }),
  };
}

/** Whether the scenario changes the format or the draws. */
export const changesSetup = (scenario: Scenario): boolean =>
  scenario.format !== undefined || scenario.draw !== undefined;

/**
 * The same scenario in the edition's own format with its own draws: what a changed setup is
 * compared with. Picks were made in the other format's matches, so they don't carry over.
 */
export function baselineScenario(scenario: Scenario): Scenario {
  const own = withSetup(scenario, undefined, undefined);
  return scenario.format === undefined ? own : { ...own, picks: {} };
}

/** The draw changes in words, e.g. ["knockout drawn at random", "regions kept apart"]. */
export function drawSummary(draw: DrawChanges | undefined): string[] {
  return [
    ...(draw?.knockout === "random" ? ["knockout drawn at random"] : []),
    ...(draw?.regions ? ["regions kept apart"] : []),
  ];
}

/** Draw changes without empty fields; undefined when nothing is changed. */
export function normalizeDraw(draw: DrawChanges): DrawChanges | undefined {
  const clean: DrawChanges = {
    ...(draw.knockout ? { knockout: draw.knockout } : {}),
    ...(draw.regions ? { regions: draw.regions } : {}),
  };
  return Object.keys(clean).length > 0 ? clean : undefined;
}

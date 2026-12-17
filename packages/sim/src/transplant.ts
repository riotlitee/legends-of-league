/**
 * Format transplants: one edition's field run through another edition's format. Nothing is
 * invented or dropped: a field either fills a format exactly (from its first stage, or from a
 * later stage whose field is the same size), or the format can't take it.
 */
import { at } from "./context";
import { coinFlip } from "./model";
import { createRng } from "./rng";
import type { Ruleset, StageDefinition } from "./ruleset";
import { type Participant, type TournamentInput, simulateTournament } from "./tournament";
import type { TeamId } from "./types";

/** A format as an edition played it: its ruleset and how many teams entered at each stage. */
export interface FormatShape {
  ruleset: Ruleset;
  /** Direct entries by stage ID; stages it doesn't list take none. */
  entries: Record<string, number>;
}

export type FieldFit =
  | {
      fits: true;
      /** The stage the field enters at: the format's first stage, or a later one. */
      enterAt: string;
      /** Names of the stages before `enterAt`, which the field skips. */
      skipped: string[];
      input: TournamentInput;
    }
  | { fits: false; reason: string };

/**
 * How many teams play each stage: its direct entries plus the teams it takes from earlier
 * stages. Bucket sizes don't depend on results, so one coin-flip run of placeholder teams
 * measures them.
 */
export function stageSizes(shape: FormatShape): Record<string, number> {
  const participants = shape.ruleset.stages.flatMap((stage) =>
    Array.from({ length: shape.entries[stage.id] ?? 0 }, (_, i) => ({
      team: `slot:${stage.id}:${i}`,
      entryStage: stage.id,
    })),
  );
  const result = simulateTournament(
    { ruleset: shape.ruleset, participants },
    { rng: createRng("stage-sizes"), model: coinFlip },
  );
  return Object.fromEntries(
    shape.ruleset.stages.map((stage) => [
      stage.id,
      stage.entrants.reduce(
        (sum, source) =>
          sum +
          ("entry" in source
            ? (shape.entries[stage.id] ?? 0)
            : (result.stages[source.stage]?.buckets[source.bucket]?.length ?? 0)),
        0,
      ),
    ]),
  );
}

/**
 * A field in seeding order, as its own edition seeded it as far as the archive knows: teams
 * that entered at a later stage (skipping earlier ones) first, then by rating, then by ID.
 * The archive doesn't record region seeds, so they play no part.
 */
export function seedOrder(
  participants: readonly Participant[],
  ruleset: Ruleset,
  ratings: Readonly<Record<TeamId, number>>,
): Participant[] {
  const stageIndex = (p: Participant) => ruleset.stages.findIndex((s) => s.id === p.entryStage);
  return [...participants].sort(
    (a, b) =>
      stageIndex(b) - stageIndex(a) ||
      (ratings[b.team] ?? 0) - (ratings[a.team] ?? 0) ||
      (a.team < b.team ? -1 : a.team > b.team ? 1 : 0),
  );
}

/**
 * Why the field can't start at `index`, or undefined if it can: every later stage must take
 * its teams from this stage on (no direct entries, nothing from a skipped stage), the stage
 * must not seed from an earlier stage's results, and the skipped stages' placements must be
 * the places below the field's.
 */
function laterStartProblem(shape: FormatShape, index: number, size: number): string | undefined {
  const { stages, placements } = shape.ruleset;
  const stage = at(stages, index);
  const kept = new Set(stages.slice(index).map((s) => s.id));
  const feedsFromSkipped = stages
    .slice(index + 1)
    .some((later) =>
      later.entrants.some((source) =>
        "entry" in source ? (shape.entries[later.id] ?? 0) > 0 : !kept.has(source.stage),
      ),
    );
  if (feedsFromSkipped) return `later stages also take teams from before the ${stage.name}`;
  const { format } = stage;
  if (
    format.type === "singleElimination" &&
    (format.seeding === "swissKnockout" || format.seeding === "groupDraw")
  ) {
    return `the ${stage.name} is seeded from earlier results`;
  }
  const keptPlaces = placements.filter((rule) => kept.has(rule.stage));
  const lowest = Math.max(0, ...keptPlaces.map((rule) => rule.place[1]));
  const skippedBest = Math.min(
    ...placements.filter((rule) => !kept.has(rule.stage)).map((rule) => rule.place[0]),
  );
  if (lowest !== size || skippedBest <= size) {
    return `the ${stage.name}'s places aren't 1 to ${size}`;
  }
  return undefined;
}

/** "16 teams". */
const teamCount = (n: number) => `${n} team${n === 1 ? "" : "s"}`;

/**
 * Fits a field (in seeding order, see `seedOrder`) to a format. A field the size of the
 * format's whole field takes its entry slots in seeding order, best seeds to the latest entry
 * stage. Otherwise the field enters at the first later stage that plays exactly as many teams,
 * skipping the stages before it, if the rest of the format stands on its own from there.
 */
export function fitField(seeded: readonly Participant[], shape: FormatShape): FieldFit {
  const { ruleset, entries } = shape;
  const n = seeded.length;
  const total = ruleset.stages.reduce((sum, stage) => sum + (entries[stage.id] ?? 0), 0);
  if (n === total) {
    let next = 0;
    const participants = [...ruleset.stages].reverse().flatMap((stage) =>
      Array.from({ length: entries[stage.id] ?? 0 }, (): Participant => {
        const { team, region } = at(seeded, next++);
        return region === undefined
          ? { team, entryStage: stage.id }
          : { team, region, entryStage: stage.id };
      }),
    );
    return {
      fits: true,
      enterAt: at(ruleset.stages, 0).id,
      skipped: [],
      input: { ruleset, participants: order(participants, ruleset.stages) },
    };
  }
  let sizes: Record<string, number>;
  try {
    sizes = stageSizes(shape);
  } catch (error) {
    return { fits: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const starts: string[] = [];
  for (let index = 1; index < ruleset.stages.length; index++) {
    const stage = at(ruleset.stages, index);
    const size = sizes[stage.id] ?? 0;
    if (laterStartProblem(shape, index, size)) continue;
    if (size !== n) {
      starts.push(`${size} at the ${stage.name}`);
      continue;
    }
    const kept = new Set(ruleset.stages.slice(index).map((s) => s.id));
    const truncated: Ruleset = {
      ...ruleset,
      stages: [
        { ...stage, entrants: [{ entry: true }] },
        ...ruleset.stages.slice(index + 1).map((later): StageDefinition => ({
          ...later,
          entrants: later.entrants.filter((source) => !("entry" in source)),
        })),
      ],
      placements: ruleset.placements.filter((rule) => kept.has(rule.stage)),
    };
    return {
      fits: true,
      enterAt: stage.id,
      skipped: ruleset.stages.slice(0, index).map((s) => s.name),
      input: {
        ruleset: truncated,
        participants: seeded.map(({ team, region }) =>
          region === undefined
            ? { team, entryStage: stage.id }
            : { team, region, entryStage: stage.id },
        ),
      },
    };
  }
  const takes = [teamCount(total), ...starts].join(", or ");
  return { fits: false, reason: `takes ${takes}; this field has ${teamCount(n)}` };
}

/** Participants grouped by entry stage in ruleset order, keeping seeding order within each. */
function order(participants: Participant[], stages: readonly StageDefinition[]): Participant[] {
  return stages.flatMap((stage) => participants.filter((p) => p.entryStage === stage.id));
}

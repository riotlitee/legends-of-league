import type {
  ActualSeries,
  GroupDraw,
  MonteCarloResult,
  Participant,
  Ruleset,
  ScheduledSeries,
} from "@lol/sim";

/** Everything the Studio needs about one edition; built at site build time. */
export interface EditionPayload {
  edition: {
    id: string;
    slug: string;
    name: string;
    year: number;
    tournament: string;
    path: string;
    /** Still being played: the Studio starts from the results so far. */
    live: boolean;
  };
  ruleset: Ruleset;
  participants: Participant[];
  actualSeries: ActualSeries[];
  /** Upcoming series whose teams are already known (events in progress). */
  scheduledSeries: ScheduledSeries[];
  /** Recorded group draws, including ones made for stages not played yet. */
  groupDraws: GroupDraw[];
  actualPlacements: Record<string, [number, number]>;
  teams: Record<string, { name: string; tag: string; region: string }>;
  regions: Record<string, string>;
  /** Pre-event Elo, from games before the edition only. */
  ratings: Record<string, number>;
  /** Precomputed pre-event odds. */
  preEvent: MonteCarloResult;
  /** Live editions: precomputed odds from the results so far. */
  forecast?: MonteCarloResult;
  /**
   * Set only in the Studio, on a copy of the payload that runs the field through another
   * edition's format (`alternatives.ts`). Such a copy has no real results.
   */
  format?: {
    /** The scenario's `format`: an edition that played the format. */
    edition: string;
    /** "Worlds 2024". */
    label: string;
    /** Name of the stage the field enters at. */
    enterAt: string;
    /** Names of the format's stages the field skips. */
    skipped: string[];
  };
}

export interface EditionOption {
  slug: string;
  name: string;
  live: boolean;
}

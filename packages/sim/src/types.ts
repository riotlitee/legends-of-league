export type TeamId = string;
/** Games won by [teams[0], teams[1]]. */
export type Score = [number, number];
export type MatchSource = "actual" | "picked" | "simulated";

export interface MatchSpec {
  stage: string;
  /** Human-readable position, e.g. "Round 3" or "Group A winners' match". */
  label: string;
  teams: [TeamId, TeamId];
  bestOf: number;
}

export interface PlayedMatch extends MatchSpec {
  /** The group's name ("A") for matches played in one of a stage's parallel groups. */
  group?: string;
  score: Score;
  winner: TeamId;
  loser: TeamId;
  source: MatchSource;
}

export interface WinLoss {
  wins: number;
  losses: number;
}

/** A team entering a stage, carrying anything later seeding needs. */
export interface Entrant {
  team: TeamId;
  region?: string;
  /** Name of the group the team played in, for draws that keep group mates apart. */
  group?: string;
  /** Finishing position in a round robin; a range when the team shared it with others. */
  rank?: [number, number];
  record?: WinLoss;
}

export interface StageOutcome {
  stage: string;
  matches: PlayedMatch[];
  /** Named, ordered groups of teams, e.g. "qualified", "eliminated:1-3", "champion". */
  buckets: { [bucket: string]: Entrant[] };
}

export interface PairingRequest {
  stage: string;
  /** What the pairing is for, e.g. "round-3:2-0" or "group-a:opening". */
  purpose: string;
  teams: TeamId[];
}

export interface GroupsRequest {
  stage: string;
  count: number;
  teams: TeamId[];
}

/** One of a stage's parallel groups. Names are what the event used ("A", "B"). */
export interface Group {
  name: string;
  teams: TeamId[];
}

/**
 * Part of a stage's groups, for a draw not known yet (a stage in progress): each set of teams
 * must share a group, and the draw places them and everyone else.
 */
export interface PartialGroups {
  together: TeamId[][];
}

/** The possible orders of a bracket's first round, each listing its pairs in bracket order. */
export interface BracketRequest {
  stage: string;
  purpose: string;
  orders: [TeamId, TeamId][][];
}

/** A team's place in a recorded group draw. */
export interface GroupDraw {
  stage: string;
  group: string;
  team: TeamId;
}

/**
 * Supplies known facts to a simulation: locked results (actual or user-picked) and fixed draws.
 * Anything it does not answer is drawn or simulated.
 */
export interface Resolver {
  result?(match: MatchSpec): { score: Score; source: MatchSource } | undefined;
  pairing?(request: PairingRequest): [TeamId, TeamId][] | undefined;
  groups?(request: GroupsRequest): Group[] | PartialGroups | undefined;
  /**
   * Which orders of a bracket's first round agree with what is known of its later rounds. Asked
   * only when the resolver fixed some of the first round's pairs.
   */
  bracketOrders?(request: BracketRequest): [TeamId, TeamId][][];
  /**
   * Order of teams entering a tiebreaker bracket: [a, b] plays a vs b; [bye, a, b] plays a vs b,
   * then the winner vs bye; [a, b, c, d] plays a vs b and c vs d, then the winners.
   */
  tiebreakerSeeds?(request: { stage: string; teams: TeamId[] }): TeamId[] | undefined;
  /** A fresh copy for another run, for resolvers that track what one run has consumed. */
  fork?(): Resolver;
}

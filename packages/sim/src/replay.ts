import { SimulationError, groupLetter, must } from "./context";
import { type MatchupModel, coinFlip } from "./model";
import { createRng } from "./rng";
import { bySchedule, pairKey } from "./schedule";
import { type TournamentInput, type TournamentResult, simulateTournament } from "./tournament";
import type {
  BracketRequest,
  Group,
  GroupDraw,
  GroupsRequest,
  MatchSpec,
  PairingRequest,
  PartialGroups,
  Resolver,
  Score,
  TeamId,
} from "./types";

/** A series whose teams are known, played or not. */
export interface ScheduledSeries {
  stage: string;
  teams: [TeamId, TeamId];
  bestOf: number;
  /** Used to order series; earlier series are matched first. */
  start?: string;
  number?: number;
  score?: Score;
}

/** A series that really happened, as recorded in the archive. */
export interface ActualSeries extends ScheduledSeries {
  score: Score;
}

const neverSimulate: MatchupModel = {
  pGame: () => {
    throw new SimulationError("replays never simulate");
  },
};

export interface ReplayOptions {
  /** An event still in progress: anything not yet recorded is simulated, not an error. */
  lenient?: boolean;
  /** Recorded group draws. Stages without any are grouped by who played whom. */
  draws?: readonly GroupDraw[];
}

/**
 * Answers results and draws from recorded series. Every answer is checked against the
 * engine's request, so a ruleset that disagrees with history fails loudly.
 *
 * In lenient mode (an event still in progress), anything not yet recorded is left to the
 * simulation instead of being an error. Scheduled series without a score fix pairings only.
 */
export class ReplayResolver implements Resolver {
  private readonly byStage = new Map<string, ScheduledSeries[]>();
  private readonly used = new Set<ScheduledSeries>();

  constructor(
    private readonly series: readonly ScheduledSeries[],
    private readonly options: ReplayOptions = {},
  ) {
    const ordered = [...series].sort(bySchedule);
    for (const s of ordered) this.byStage.set(s.stage, [...(this.byStage.get(s.stage) ?? []), s]);
  }

  fork(): ReplayResolver {
    return new ReplayResolver(this.series, this.options);
  }

  /** Played series the simulation never asked for. */
  unused(): ScheduledSeries[] {
    return [...this.byStage.values()].flat().filter((s) => s.score && !this.used.has(s));
  }

  private pending(stage: string): ScheduledSeries[] {
    return (this.byStage.get(stage) ?? []).filter((s) => !this.used.has(s));
  }

  result(match: MatchSpec): { score: Score; source: "actual" } | undefined {
    const key = pairKey(...match.teams);
    const series = this.pending(match.stage).find((s) => pairKey(...s.teams) === key);
    if (!series?.score && this.options.lenient) {
      // A scheduled series is simulated now, so it must not be offered as a later pairing.
      if (series) this.used.add(series);
      return undefined;
    }
    if (!series?.score) {
      throw new SimulationError(
        `${match.stage} ${match.label}: ${match.teams.join(" vs ")} ${series ? "not played yet" : "never played"}`,
      );
    }
    const { score } = series;
    if (series.bestOf !== match.bestOf) {
      throw new SimulationError(
        `${match.stage} ${match.label}: ruleset expects Bo${match.bestOf}, ` +
          `${match.teams.join(" vs ")} was Bo${series.bestOf}`,
      );
    }
    this.used.add(series);
    const aligned = series.teams[0] === match.teams[0];
    return { score: aligned ? score : [score[1], score[0]], source: "actual" };
  }

  /**
   * Each team's next unplayed series must be against another team in the request. In lenient
   * mode, teams without one are left out for the engine to draw.
   */
  pairing(request: PairingRequest): [TeamId, TeamId][] {
    const pending = this.pending(request.stage);
    const pairs: [ScheduledSeries, [TeamId, TeamId]][] = [];
    const paired = new Set<TeamId>();
    for (const team of request.teams) {
      if (paired.has(team)) continue;
      const next = pending.find((s) => s.teams.includes(team));
      const partner = next?.teams.find((t) => t !== team);
      if (!next || !partner || !request.teams.includes(partner) || paired.has(partner)) {
        if (this.options.lenient) continue;
        throw new SimulationError(
          `${request.stage} ${request.purpose}: ${team}'s next series is not a valid pairing`,
        );
      }
      paired.add(team).add(partner);
      pairs.push([next, next.teams]);
    }
    const ordered = pairs
      .sort(([a], [b]) => pending.indexOf(a) - pending.indexOf(b))
      .map(([s]) => s);
    // A bracket's first round must be in bracket order (neighbours' winners meet next), which
    // the schedule order does not always follow; recover it from who met whom afterwards.
    const bracket = /^(upper-)?round-1$/.test(request.purpose)
      ? bracketOrder(
          ordered,
          pending.filter((s) => !ordered.includes(s)),
        )
      : ordered;
    return bracket.map((s) => s.teams);
  }

  /**
   * A tiebreaker bracket's order from the tied teams' remaining series: the first series is
   * the opening game; with three teams, the team not in it had the bye.
   */
  tiebreakerSeeds(request: { stage: string; teams: TeamId[] }): TeamId[] | undefined {
    const tied = new Set(request.teams);
    const pending = this.pending(request.stage).filter(
      (s) => tied.has(s.teams[0]) && tied.has(s.teams[1]),
    );
    const openers = request.teams.length === 4 ? pending.slice(0, 2) : pending.slice(0, 1);
    const seeded = openers.flatMap((s) => s.teams);
    const byes = request.teams.filter((team) => !seeded.includes(team));
    const valid =
      openers.length === (request.teams.length === 4 ? 2 : 1) &&
      new Set(seeded).size === seeded.length &&
      byes.length === request.teams.length - seeded.length &&
      byes.length <= 1;
    if (!valid) {
      if (this.options.lenient) return undefined;
      throw new SimulationError(
        `${request.stage}: no recorded tiebreaker games between ${request.teams.join(", ")}`,
      );
    }
    return [...byes, ...seeded];
  }

  /**
   * Of a bracket's possible first-round orders, those that the stage's later series fit. Each
   * series between two teams who have not lost yet in the stage is an upper-bracket match, so
   * its teams must have won the same number of series and come from neighbouring parts of the
   * bracket at that depth. Losers' matches (double elimination) don't constrain the order.
   */
  bracketOrders(request: BracketRequest): [TeamId, TeamId][][] {
    const series = this.pending(request.stage);
    return request.orders.filter((order) => fitsBracket(order, series));
  }

  /**
   * The stage's recorded draw, else the connected components of who played whom (named A, B,
   * ... in the order they first played). A draw must agree with the series played: strict
   * replays fail when it does not, lenient ones fall back to the series. A stage in progress
   * can have more components than groups; then only the teams in each component are known to
   * share a group, and the rest is left to the draw.
   */
  groups(request: GroupsRequest): Group[] | PartialGroups | undefined {
    const draw = this.drawnGroups(request);
    if (draw !== undefined) {
      const problem = this.disagreement(request, draw);
      if (!problem) return draw;
      if (!this.options.lenient) throw new SimulationError(`${request.stage}: ${problem}`);
    }
    return this.playedGroups(request);
  }

  private drawnGroups(request: GroupsRequest): Group[] | undefined {
    const entries = (this.options.draws ?? []).filter((d) => d.stage === request.stage);
    if (entries.length === 0) return undefined;
    const byName = new Map<string, TeamId[]>();
    for (const { group, team } of entries) byName.set(group, [...(byName.get(group) ?? []), team]);
    return [...byName.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
      .map(([name, teams]) => ({ name, teams }));
  }

  /** Why a draw can't be this stage's groups, if it can't. */
  private disagreement(request: GroupsRequest, draw: Group[]): string | undefined {
    const groupOf = new Map(draw.flatMap(({ name, teams }) => teams.map((t) => [t, name])));
    const drawn = [...groupOf.keys()];
    const missing = request.teams.filter((team) => !groupOf.has(team));
    const extra = drawn.filter((team) => !request.teams.includes(team));
    if (draw.length !== request.count) {
      return `the draw has ${draw.length} groups, ruleset expects ${request.count}`;
    }
    if (missing.length > 0) return `${missing.join(", ")} not in the group draw`;
    if (extra.length > 0) return `${extra.join(", ")} drawn but not in the stage`;
    if (drawn.length !== draw.flatMap((group) => group.teams).length) {
      return "a team is drawn twice";
    }
    const across = (this.byStage.get(request.stage) ?? []).find(
      (s) => groupOf.get(s.teams[0]) !== groupOf.get(s.teams[1]),
    );
    if (across) return `${across.teams.join(" vs ")} played across groups in the draw`;
    return undefined;
  }

  private playedGroups(request: GroupsRequest): Group[] | PartialGroups {
    const parent = new Map(request.teams.map((t) => [t, t]));
    const find = (t: TeamId): TeamId => {
      const p = must(parent.get(t), t);
      return p === t ? t : find(p);
    };
    for (const s of this.byStage.get(request.stage) ?? []) {
      if (parent.has(s.teams[0]) && parent.has(s.teams[1])) {
        parent.set(find(s.teams[0]), find(s.teams[1]));
      }
    }
    const components = new Map<TeamId, TeamId[]>();
    for (const team of request.teams) {
      components.set(find(team), [...(components.get(find(team)) ?? []), team]);
    }
    const firstSeen = (group: TeamId[]): number =>
      (this.byStage.get(request.stage) ?? []).findIndex((s) => group.includes(s.teams[0]));
    const groups = [...components.values()].sort((a, b) => firstSeen(a) - firstSeen(b));
    if (groups.length !== request.count && this.options.lenient) {
      return { together: groups.filter((teams) => teams.length > 1) };
    }
    if (groups.length !== request.count) {
      throw new SimulationError(
        `${request.stage}: series form ${groups.length} groups, ruleset expects ${request.count}`,
      );
    }
    return groups.map((teams, index) => ({ name: groupLetter(index), teams }));
  }
}

const winnerOf = (s: ScheduledSeries): TeamId | undefined =>
  s.score && s.teams[s.score[0] > s.score[1] ? 0 : 1];

/** Whether a stage's series fit a first round in this bracket order (see `bracketOrders`). */
function fitsBracket(
  order: readonly [TeamId, TeamId][],
  series: readonly ScheduledSeries[],
): boolean {
  const slot = new Map(order.flatMap((pair, i) => pair.map((team) => [team, i] as const)));
  const wins = new Map<TeamId, number>();
  const lost = new Set<TeamId>();
  for (const s of series) {
    const [a, b] = s.teams;
    const [slotA, slotB] = [slot.get(a), slot.get(b)];
    if (slotA === undefined || slotB === undefined || lost.has(a) || lost.has(b)) continue;
    const round = wins.get(a) ?? 0;
    if ((wins.get(b) ?? 0) !== round) return false;
    // In round r (from 0), teams meet within a block of 2^r first-round pairs, coming from
    // its two halves.
    const block = (i: number, depth: number) => Math.floor(i / 2 ** depth);
    const apart = round === 0 || block(slotA, round - 1) !== block(slotB, round - 1);
    if (block(slotA, round) !== block(slotB, round) || !apart) return false;
    const winner = winnerOf(s);
    if (!winner) continue;
    wins.set(winner, round + 1);
    lost.add(winner === a ? b : a);
  }
  return true;
}

/**
 * Orders a round's series so that the winners of series 2k and 2k+1 meet in a later series,
 * recursively. Returns the input order if the later rounds don't pin it down; the engine then
 * picks an order that fits what is known of them (`bracketOrders`) and the format's seeding.
 */
function bracketOrder(round: ScheduledSeries[], later: ScheduledSeries[]): ScheduledSeries[] {
  if (round.length <= 1) return round;
  const meeting = (a: ScheduledSeries, b: ScheduledSeries) => {
    const [winnerA, winnerB] = [winnerOf(a), winnerOf(b)];
    return winnerA && winnerB
      ? later.find((s) => pairKey(...s.teams) === pairKey(winnerA, winnerB))
      : undefined;
  };
  const remaining = [...round];
  const pairs: [ScheduledSeries, ScheduledSeries, ScheduledSeries][] = [];
  while (remaining.length > 0) {
    const first = remaining.shift();
    if (!first) break;
    // Winners can meet more than once (a semifinal, then a final): neighbours are the ones whose
    // winners meet earliest.
    const candidates = remaining
      .map((other) => ({ other, met: meeting(first, other) }))
      .filter((c): c is { other: ScheduledSeries; met: ScheduledSeries } => c.met !== undefined)
      .sort((a, b) => (a.met.start ?? "").localeCompare(b.met.start ?? ""));
    const best = candidates[0];
    if (!best) return round;
    remaining.splice(remaining.indexOf(best.other), 1);
    pairs.push([first, best.other, best.met]);
  }
  const next = pairs.map(([, , meetingSeries]) => meetingSeries);
  const nextOrdered = bracketOrder(
    next,
    later.filter((s) => !next.includes(s)),
  );
  return nextOrdered.flatMap((series) => {
    const pair = must(
      pairs.find(([, , m]) => m === series),
      "pair",
    );
    return [pair[0], pair[1]];
  });
}

export interface ReplayResult {
  result: TournamentResult;
  /** Played series the ruleset never asked for; should be empty. */
  unused: ScheduledSeries[];
}

/**
 * Re-runs a tournament from its recorded series and nothing else. An event in progress
 * (`inProgress`) is played out with coin flips past what has been recorded: only its matches
 * with source "actual" are real, and only the placements already decided are meaningful.
 */
export function replayTournament(
  input: TournamentInput,
  series: readonly ScheduledSeries[],
  { inProgress = false, draws = [] }: { inProgress?: boolean; draws?: readonly GroupDraw[] } = {},
): ReplayResult {
  const resolver = new ReplayResolver(series, { lenient: inProgress, draws });
  const result = simulateTournament(input, {
    rng: createRng("replay"),
    model: inProgress ? coinFlip : neverSimulate,
    resolver,
    strict: !inProgress,
  });
  return { result, unused: resolver.unused() };
}

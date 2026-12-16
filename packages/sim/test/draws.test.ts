import { describe, expect, it } from "vitest";
import { type ScheduledSeries, replayTournament } from "../src/replay";
import { parseRuleset } from "../src/ruleset";
import type { TournamentInput } from "../src/tournament";
import type { GroupDraw } from "../src/types";
import { teams } from "./helpers";

const ruleset = parseRuleset({
  id: "pairs",
  name: "Pairs Cup",
  editions: [],
  stages: [
    {
      id: "groups",
      name: "Groups",
      format: {
        type: "groups",
        count: 2,
        format: { type: "roundRobin", legs: 1, bestOf: 1, tiebreakers: [], advance: 1 },
      },
      entrants: [{ entry: true }],
    },
  ],
  placements: [
    { stage: "groups", bucket: "qualified", place: [1, 2] },
    { stage: "groups", bucket: "eliminated", place: [3, 4] },
  ],
});
const [a, b, c, d] = teams(4) as [string, string, string, string];
const input: TournamentInput = {
  ruleset,
  participants: [a, b, c, d].map((team) => ({ team, entryStage: "groups" })),
};
// a-b is played first, so without a draw their group is the first one, "A".
const series: ScheduledSeries[] = [
  { stage: "groups", teams: [a, b], bestOf: 1, score: [1, 0], start: "2024-01-01T10:00:00Z" },
  { stage: "groups", teams: [c, d], bestOf: 1, score: [0, 1], start: "2024-01-01T11:00:00Z" },
];
const draw = (groups: Record<string, string[]>): GroupDraw[] =>
  Object.entries(groups).flatMap(([group, members]) =>
    members.map((team) => ({ stage: "groups", group, team })),
  );
const groupOf = (draws: GroupDraw[] = [], inProgress = false) =>
  Object.fromEntries(
    replayTournament(input, series, { draws, inProgress }).result.matches.map((m) => [
      m.teams.join(" vs "),
      m.group,
    ]),
  );

describe("group draws", () => {
  it("name groups as drawn", () => {
    expect(groupOf(draw({ A: [c, d], B: [a, b] }))).toEqual({
      [`${a} vs ${b}`]: "B",
      [`${c} vs ${d}`]: "A",
    });
  });

  it("fall back to letters in the order groups first played", () => {
    expect(groupOf()).toEqual({ [`${a} vs ${b}`]: "A", [`${c} vs ${d}`]: "B" });
  });

  it("must agree with the series played", () => {
    const crossed = draw({ A: [a, c], B: [b, d] });
    expect(() => groupOf(crossed)).toThrow(/played across groups/);
    expect(() => groupOf(draw({ A: [a, b], B: [c] }))).toThrow(/not in the group draw/);
    expect(() => groupOf(draw({ A: [a, b], B: [c, d], C: ["team:x"] }))).toThrow(/3 groups/);
    // An event in progress keeps going on the series instead.
    expect(groupOf(crossed, true)).toEqual({ [`${a} vs ${b}`]: "A", [`${c} vs ${d}`]: "B" });
  });
});

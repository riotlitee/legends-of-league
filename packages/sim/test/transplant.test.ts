import { describe, expect, it } from "vitest";
import { coinFlip } from "../src/model";
import { createRng } from "../src/rng";
import { parseRuleset } from "../src/ruleset";
import { type Participant, type TournamentInput, simulateTournament } from "../src/tournament";
import { type FormatShape, fitField, seedOrder, stageSizes } from "../src/transplant";
import { teams } from "./helpers";

/** Like Worlds 2024: an 8-team play-in sends 2 to a 16-team Swiss stage, then 8 to a bracket. */
const swissEra: FormatShape = {
  ruleset: parseRuleset({
    id: "swiss-era",
    name: "Swiss era",
    editions: [],
    stages: [
      {
        id: "play-in",
        name: "Play-In",
        format: { type: "swiss", wins: 2, losses: 2, bestOf: { default: 3, decisive: 5 } },
        entrants: [{ entry: true }],
      },
      {
        id: "swiss",
        name: "Swiss Stage",
        format: { type: "swiss", wins: 3, losses: 3, bestOf: { default: 1, decisive: 3 } },
        entrants: [{ entry: true }, { stage: "play-in", bucket: "qualified" }],
      },
      {
        id: "knockout",
        name: "Knockout Stage",
        format: { type: "singleElimination", bestOf: [5, 5, 5], seeding: "swissKnockout" },
        entrants: [{ stage: "swiss", bucket: "qualified" }],
      },
    ],
    placements: [
      { stage: "knockout", bucket: "champion", place: [1, 1] },
      { stage: "knockout", bucket: "eliminated:final", place: [2, 2] },
      { stage: "knockout", bucket: "eliminated:semifinal", place: [3, 4] },
      { stage: "knockout", bucket: "eliminated:quarterfinal", place: [5, 8] },
      { stage: "swiss", bucket: "eliminated", place: [9, 16] },
      { stage: "play-in", bucket: "eliminated", place: [17, 20] },
    ],
  }),
  entries: { "play-in": 4, swiss: 14 },
};

/** Like Worlds 2016: four groups of four, then an eight-team bracket. */
const groupEra: FormatShape = {
  ruleset: parseRuleset({
    id: "group-era",
    name: "Group era",
    editions: [],
    stages: [
      {
        id: "groups",
        name: "Group Stage",
        format: {
          type: "groups",
          count: 4,
          format: { type: "roundRobin", legs: 2, bestOf: 1, tiebreakers: [], advance: 2 },
        },
        entrants: [{ entry: true }],
      },
      {
        id: "knockout",
        name: "Knockout Stage",
        format: { type: "singleElimination", bestOf: [5, 5, 5], seeding: "groupDraw" },
        entrants: [
          { stage: "groups", bucket: "rank:1" },
          { stage: "groups", bucket: "rank:2" },
        ],
      },
    ],
    placements: [
      { stage: "knockout", bucket: "champion", place: [1, 1] },
      { stage: "knockout", bucket: "eliminated:final", place: [2, 2] },
      { stage: "knockout", bucket: "eliminated:semifinal", place: [3, 4] },
      { stage: "knockout", bucket: "eliminated:quarterfinal", place: [5, 8] },
      { stage: "groups", bucket: "eliminated", place: [9, 16] },
    ],
  }),
  entries: { groups: 16 },
};

const field = (n: number, entryStage: string, region = "region:x"): Participant[] =>
  teams(n, `team:${entryStage}-`).map((team) => ({ team, region, entryStage }));

const play = (input: TournamentInput) =>
  simulateTournament(input, { rng: createRng(1), model: coinFlip });

describe("stage sizes", () => {
  it("count direct entries and the teams each stage takes from earlier ones", () => {
    expect(stageSizes(swissEra)).toEqual({ "play-in": 4, swiss: 16, knockout: 8 });
    expect(stageSizes(groupEra)).toEqual({ groups: 16, knockout: 8 });
  });
});

describe("seeding order", () => {
  it("puts teams that skipped earlier stages first, then the higher-rated", () => {
    const participants = [...field(2, "play-in"), ...field(2, "swiss")];
    const ratings = { "team:play-in-01": 1900, "team:swiss-01": 1400, "team:swiss-02": 1500 };
    expect(seedOrder(participants, swissEra.ruleset, ratings).map((p) => p.team)).toEqual([
      "team:swiss-02",
      "team:swiss-01",
      "team:play-in-01",
      "team:play-in-02",
    ]);
  });
});

describe("fitting a field to a format", () => {
  it("enters a smaller field at the stage that plays as many teams", () => {
    const sixteen = field(16, "groups");
    const fit = fitField(sixteen, swissEra);
    expect(fit).toMatchObject({ fits: true, enterAt: "swiss", skipped: ["Play-In"] });
    if (!fit.fits) return;
    expect(fit.input.ruleset.stages.map((s) => s.id)).toEqual(["swiss", "knockout"]);
    expect(fit.input.ruleset.stages[0]!.entrants).toEqual([{ entry: true }]);
    expect(fit.input.ruleset.placements.map((p) => p.stage)).not.toContain("play-in");
    expect(fit.input.participants.map((p) => p.team)).toEqual(sixteen.map((p) => p.team));
    expect(new Set(fit.input.participants.map((p) => p.entryStage))).toEqual(new Set(["swiss"]));
    expect(
      [...play(fit.input).placements.values()].map(([from]) => from).sort((a, b) => a - b),
    ).toEqual([1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 9, 9, 9, 9, 9]);
  });

  it("gives a full field's best seeds the latest entry slots", () => {
    const seeded = [...field(14, "groups"), ...field(4, "play-in")];
    const fit = fitField(seeded, swissEra);
    expect(fit).toMatchObject({ fits: true, enterAt: "play-in", skipped: [] });
    if (!fit.fits) return;
    expect(fit.input.ruleset).toBe(swissEra.ruleset);
    const entry = (stage: string) =>
      fit.input.participants.filter((p) => p.entryStage === stage).map((p) => p.team);
    expect(entry("swiss")).toEqual(seeded.slice(0, 14).map((p) => p.team));
    expect(entry("play-in")).toEqual(seeded.slice(14).map((p) => p.team));
    expect(play(fit.input).placements.size).toBe(18);
  });

  it("never drops or invents teams", () => {
    const fit = fitField(field(20, "groups"), groupEra);
    expect(fit).toEqual({ fits: false, reason: "takes 16 teams; this field has 20 teams" });
    // The Swiss era takes 18, or 16 at its Swiss stage; its bracket is seeded from the Swiss.
    expect(fitField(field(8, "groups"), swissEra)).toEqual({
      fits: false,
      reason: "takes 18 teams, or 16 at the Swiss Stage; this field has 8 teams",
    });
  });

  it("does not start at a stage that later stages bypass", () => {
    // The play-in's losers play off for 17th later on, so nothing can start after the play-in.
    const consolation: FormatShape = {
      ruleset: parseRuleset({
        ...swissEra.ruleset,
        stages: [
          ...swissEra.ruleset.stages,
          {
            id: "consolation",
            name: "Consolation",
            format: { type: "series", bestOf: 1 },
            entrants: [{ stage: "play-in", bucket: "eliminated" }],
          },
        ],
        placements: [
          ...swissEra.ruleset.placements.filter((rule) => rule.stage !== "play-in"),
          { stage: "consolation", bucket: "winners", place: [17, 17] },
          { stage: "consolation", bucket: "losers", place: [18, 18] },
        ],
      }),
      entries: swissEra.entries,
    };
    expect(fitField(field(16, "groups"), consolation)).toEqual({
      fits: false,
      reason: "takes 18 teams; this field has 16 teams",
    });
  });
});

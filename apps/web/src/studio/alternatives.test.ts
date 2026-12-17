import { describe, expect, it } from "vitest";
import { tournamentInput } from "@lol/data";
import { archive, ruleset } from "../lib/archive";
import { buildFormats, buildPayload } from "../lib/studio-data";
import {
  baselineScenario,
  drawChoices,
  findFormat,
  formatChoices,
  formatPayload,
  withDraws,
} from "./alternatives";
import { runChunked } from "./montecarlo";
import type { EditionPayload } from "./payload";
import { simulateScenario } from "./run";
import { savedName } from "./saved";
import {
  type Scenario,
  decodeScenario,
  defaultScenario,
  encodeScenario,
  parseScenarioFile,
  pickKey,
} from "./scenario";
import { setupScenario } from "./setup";

const payloadOf = (id: string) => buildPayload(archive.editions.find((b) => b.edition.id === id)!);
const worlds2016 = payloadOf("ed:worlds-2016");
const worlds2024 = payloadOf("ed:worlds-2024");
const index = buildFormats();

/** Sets up a payload for the scenario's format, failing the test if it can't. */
const setUp = (scenario: Scenario, real = worlds2016) => {
  if (scenario.format === undefined) return real;
  const set = formatPayload(real, index, scenario.format);
  if (!("payload" in set)) throw new Error(set.reason);
  return set.payload;
};

describe("the formats index", () => {
  it("has one entry per distinct format, naming the editions that played it", () => {
    const labels = index.formats.map((f) => f.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toContain("Worlds 2014–2016");
    expect(labels).toContain("Worlds 2024");
    expect(findFormat(index, "worlds-2015")?.editions).toEqual([
      "worlds-2014",
      "worlds-2015",
      "worlds-2016",
    ]);
    const editions = index.formats.flatMap((f) => f.editions);
    expect(editions.sort()).toEqual(archive.editions.map((b) => b.edition.id.slice(3)).sort());
  });

  it("stays small: stages, placements and entry counts only", () => {
    expect(JSON.stringify(index).length).toBeLessThan(60_000);
    for (const format of index.formats) {
      expect(format.ruleset.notes).toEqual([]);
      expect(format.ruleset.sources).toEqual([]);
    }
  });
});

describe("format choices", () => {
  it("offer only formats that take the field whole, the same tournament's first", () => {
    const { choices, misfits } = formatChoices(worlds2016, index);
    const labels = choices.map((c) => c.option.label);
    expect(labels[0]).toBe("Worlds 2026");
    expect(labels).toContain("Worlds 2024");
    expect(labels).not.toContain("Worlds 2014–2016");
    expect(choices.find((c) => c.option.label === "Worlds 2024")?.fit).toMatchObject({
      enterAt: "swiss",
      skipped: ["Play-In"],
    });
    expect(misfits.map((m) => m.option.label)).toContain("MSI 2024");
    for (const { reason } of misfits) expect(reason).toMatch(/this field has 16 teams$/);
  });

  it("can leave none for a field no other format takes", () => {
    expect(formatChoices(worlds2024, index).choices).toEqual([]);
    expect(formatPayload(worlds2024, index, "worlds-2016")).toEqual({
      reason: "takes 16 teams; this field has 20 teams",
    });
  });
});

describe("a field in another format", () => {
  const scenario: Scenario = { ...defaultScenario("worlds-2016"), format: "worlds-2024" };
  const set = formatPayload(worlds2016, index, "worlds-2024");
  if (!("payload" in set)) throw new Error(set.reason);
  const { payload } = set;

  it("keeps every team and rating, and no real results", () => {
    expect(payload.participants.map((p) => p.team).sort()).toEqual(
      worlds2016.participants.map((p) => p.team).sort(),
    );
    expect(payload.ratings).toEqual(worlds2016.ratings);
    expect(payload.actualSeries).toEqual([]);
    expect(payload.groupDraws).toEqual([]);
    expect(payload.format).toEqual({
      edition: "worlds-2024",
      label: "Worlds 2024",
      enterAt: "Swiss Stage",
      skipped: ["Play-In"],
    });
    expect(payload.ruleset.stages.map((s) => s.id)).toEqual(["swiss", "knockout"]);
  });

  it("simulates, with picks made in the other format's matches", () => {
    const run = simulateScenario(payload, scenario);
    expect(run.error).toBeNull();
    expect(run.stages.map((s) => s.id)).toEqual(["swiss", "knockout"]);
    expect(run.result?.placements.size).toBe(16);
    const final = run.stages.at(-1)!.matches.at(-1)!;
    const picked = simulateScenario(payload, {
      ...scenario,
      picks: { [pickKey("knockout", final.teams)]: final.loser! },
    });
    expect([...picked.result!.placements].find(([, p]) => p[0] === 1)?.[0]).toBe(final.loser);
  });

  it("is never run on the wrong payload", () => {
    expect(() => setupScenario(worlds2016, scenario)).toThrow(/needs a payload set up for it/);
    expect(() => setupScenario(payload, defaultScenario("worlds-2016"))).toThrow(
      /set up for another format/,
    );
  });

  it("is compared with the edition's own format, without its picks", () => {
    const changed = { ...scenario, picks: { a: "b" }, ratings: { "team:skt-t1": 2000 } };
    expect(baselineScenario(changed)).toEqual({
      ...defaultScenario("worlds-2016"),
      ratings: { "team:skt-t1": 2000 },
    });
    const result = runChunked(payload, scenario, 300);
    const baseline = runChunked(worlds2016, baselineScenario(scenario), 300);
    for (const odds of [result, baseline]) {
      expect(Object.keys(odds.teams).sort()).toEqual(Object.keys(worlds2016.ratings).sort());
      const champions = Object.values(odds.teams).reduce((sum, t) => sum + t.champion, 0);
      expect(champions).toBeCloseTo(1, 9);
    }
    expect(result.teams).not.toEqual(baseline.teams);
  });
});

describe("draw changes", () => {
  it("offer a random knockout draw and region protection where the format draws", () => {
    expect(drawChoices(worlds2024.ruleset)).toEqual({
      brackets: [{ id: "knockout", name: "Knockout Stage", seeding: "swissKnockout" }],
      regions: ["Play-In (round 1)", "Swiss Stage (round 1)", "Knockout Stage (first round)"],
    });
    // 2016's bracket draws group winners against runners-up; its groups are drawn too.
    expect(drawChoices(worlds2016.ruleset).regions).toEqual([
      "Group Stage (group draw)",
      "Knockout Stage (first round)",
    ]);
    // MSI 2015's bracket is seeded by standings, unless it is drawn at random instead.
    const msi2015 = payloadOf("ed:msi-2015").ruleset;
    expect(drawChoices(msi2015).regions).toEqual([]);
    expect(drawChoices(msi2015, { knockout: "random" }).regions).toEqual([
      "Knockout Stage (first round)",
    ]);
  });

  it("leave the ruleset untouched unless one is chosen", () => {
    expect(withDraws(worlds2024.ruleset, undefined)).toBe(worlds2024.ruleset);
    expect(withDraws(worlds2024.ruleset, {})).toBe(worlds2024.ruleset);
    const changed = withDraws(worlds2024.ruleset, { knockout: "random", regions: true });
    expect(changed.stages.map((s) => s.format)).toMatchObject([
      { type: "swiss", separateRegions: true },
      { type: "swiss", separateRegions: true },
      { type: "singleElimination", seeding: "random", separateRegions: true },
    ]);
  });

  it("change the simulation, and are compared with the format's own draws", () => {
    const scenario: Scenario = {
      ...defaultScenario("worlds-2024"),
      from: "knockout",
      draw: { knockout: "random" },
    };
    const knockout = (s: Scenario) =>
      simulateScenario(worlds2024, s).stages.find((stage) => stage.id === "knockout")!.matches;
    const seeds = ["1", "2", "3", "4", "5", "6", "7", "8"];
    // Swiss-record draws keep the two 3-0 teams apart; random draws sometimes pair them.
    const undefeated = new Set(
      worlds2024.actualSeries
        .filter((s) => s.stage === "swiss")
        .flatMap((s) => s.teams)
        .filter(
          (team) =>
            worlds2024.actualSeries.filter(
              (s) =>
                s.stage === "swiss" &&
                s.teams.includes(team) &&
                (s.score[0] > s.score[1] ? s.teams[0] : s.teams[1]) !== team,
            ).length === 0,
        ),
    );
    expect(undefeated.size).toBe(2);
    const meet = (s: Scenario) =>
      seeds.filter((seed) =>
        knockout({ ...s, seed })
          .slice(0, 4)
          .some((m) => m.teams.every((t) => undefeated.has(t))),
      ).length;
    expect(meet({ ...scenario, draw: undefined } as Scenario)).toBe(0);
    expect(meet(scenario)).toBeGreaterThan(0);
    expect(baselineScenario(scenario)).toEqual({
      ...defaultScenario("worlds-2024"),
      from: "knockout",
    });
  });
});

describe("scenarios with a changed setup", () => {
  it("round-trip through the URL and files", () => {
    const scenario: Scenario = {
      ...defaultScenario("worlds-2016"),
      format: "worlds-2024",
      draw: { knockout: "random", regions: true },
    };
    expect(decodeScenario(encodeScenario(scenario))).toEqual(scenario);
    expect(parseScenarioFile(JSON.stringify(scenario))).toEqual(scenario);
    expect(decodeScenario(encodeScenario({ ...scenario, format: "../x" }))).toBeUndefined();
  });

  it("leave links made before them unchanged", () => {
    // A link from before formats and draws existed.
    const old =
      "eyJ2IjoxLCJlZGl0aW9uIjoid29ybGRzLTIwMjQiLCJzZWVkIjoiMSIsImZyb20iOm51bGwsInBpY2tzIjp7fSwicmF0aW5ncyI6e319";
    expect(decodeScenario(old)).toEqual(defaultScenario("worlds-2024"));
    expect(encodeScenario(decodeScenario(old)!)).toBe(old);
    expect(Object.keys(decodeScenario(old)!)).not.toContain("format");
  });

  it("are named with the format and draws when saved", () => {
    const scenario: Scenario = {
      ...defaultScenario("worlds-2016"),
      format: "worlds-2024",
      draw: { regions: true },
    };
    expect(savedName(scenario, "Worlds 2016", [], "Worlds 2024")).toBe(
      "Worlds 2016 · Worlds 2024 format · regions kept apart · from the start · seed 1",
    );
  });

  it("simulate every format choice of every edition, with every draw change", () => {
    // The precomputed odds don't matter here, so skip building them.
    const light = (bundle: (typeof archive.editions)[number]): EditionPayload => ({
      ...worlds2016,
      edition: { ...worlds2016.edition, slug: bundle.edition.id.slice(3) },
      ruleset: ruleset(bundle),
      participants: tournamentInput(bundle, ruleset(bundle)).participants.map((p) => ({ ...p })),
      ratings: {},
    });
    let runs = 0;
    for (const bundle of archive.editions) {
      const real = light(bundle);
      for (const { option } of formatChoices(real, index).choices) {
        const scenario: Scenario = {
          ...defaultScenario(real.edition.slug),
          format: option.editions.at(-1)!,
          draw: { knockout: "random", regions: true },
        };
        const run = simulateScenario(setUp(scenario, real), scenario);
        expect(run.error, `${real.edition.slug} in ${option.label}`).toBeNull();
        runs++;
      }
      const drawn = simulateScenario(real, {
        ...defaultScenario(real.edition.slug),
        draw: { knockout: "random", regions: true },
      });
      expect(drawn.error, real.edition.slug).toBeNull();
    }
    expect(runs).toBeGreaterThan(50);
  });
});

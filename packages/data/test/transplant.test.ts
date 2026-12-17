import { type FormatShape, coinFlip, fitField, runMonteCarlo, seedOrder } from "@lol/sim";
import { describe, expect, it } from "vitest";
import { loadEditions, loadRulesets, rulesetFor, tournamentInput } from "../src";

const editions = loadEditions();
const rulesets = loadRulesets();
const shapes = editions.map((bundle) => {
  const ruleset = rulesetFor(bundle.edition.id, rulesets)!;
  const entries: Record<string, number> = {};
  for (const p of bundle.edition.participants) {
    entries[p.entryStage] = (entries[p.entryStage] ?? 0) + 1;
  }
  const shape: FormatShape = { ruleset, entries };
  return { bundle, shape };
});
const shapeOf = (id: string) => shapes.find((s) => s.bundle.edition.id === id)!;

// Every field run through every other edition's format: each one that fits must keep exactly
// the field's teams and simulate to a full set of placements.
describe.each(shapes.map((source) => [source.bundle.edition.id, source] as const))(
  "%s through other formats",
  (id, source) => {
    const input = tournamentInput(source.bundle, source.shape.ruleset);
    const seeded = seedOrder(input.participants, source.shape.ruleset, {});

    it("keeps the field whole wherever it fits", () => {
      for (const target of shapes) {
        if (target === source) continue;
        const fit = fitField(seeded, target.shape);
        if (!fit.fits) {
          expect(fit.reason).toMatch(/^takes \d+ teams.*; this field has \d+ teams$/);
          continue;
        }
        const teams = fit.input.participants.map((p) => p.team).sort();
        expect(teams).toEqual(input.participants.map((p) => p.team).sort());
        const result = runMonteCarlo(fit.input, {
          iterations: 20,
          seed: `${id}>${target.bundle.edition.id}`,
          model: coinFlip,
        });
        const champions = Object.values(result.teams).reduce((sum, t) => sum + t.champion, 0);
        expect(champions).toBeCloseTo(1, 9);
      }
    });
  },
);

describe("format transplants", () => {
  it("run Worlds 2016's field through the 2024 Swiss stage, skipping the play-in", () => {
    const worlds2016 = shapeOf("ed:worlds-2016");
    const input = tournamentInput(worlds2016.bundle, worlds2016.shape.ruleset);
    const fit = fitField(
      seedOrder(input.participants, worlds2016.shape.ruleset, {}),
      shapeOf("ed:worlds-2024").shape,
    );
    expect(fit).toMatchObject({ fits: true, enterAt: "swiss", skipped: ["Play-In"] });
  });

  it("send the teams that skipped the play-in, then the highest rated, past it", () => {
    // Worlds 2020's 22 teams into Worlds 2023's format: 14 enter the Swiss stage directly.
    const worlds2020 = shapeOf("ed:worlds-2020");
    const input = tournamentInput(worlds2020.bundle, worlds2020.shape.ruleset);
    const ratings = Object.fromEntries(input.participants.map((p, i) => [p.team, 1000 + i]));
    const fit = fitField(
      seedOrder(input.participants, worlds2020.shape.ruleset, ratings),
      shapeOf("ed:worlds-2023").shape,
    );
    if (!fit.fits) throw new Error(fit.reason);
    const direct = fit.input.participants.filter((p) => p.entryStage === "swiss");
    expect(direct).toHaveLength(14);
    const groupEntrants = input.participants.filter((p) => p.entryStage === "groups");
    expect(groupEntrants).toHaveLength(12);
    for (const p of groupEntrants) expect(direct.map((d) => d.team)).toContain(p.team);
    const best = input.participants
      .filter((p) => p.entryStage === "play-in")
      .sort((a, b) => ratings[b.team]! - ratings[a.team]!)
      .slice(0, 2)
      .map((p) => p.team);
    for (const team of best) expect(direct.map((d) => d.team)).toContain(team);
  });

  it("refuse a field that would have to lose teams", () => {
    const worlds2024 = shapeOf("ed:worlds-2024");
    const input = tournamentInput(worlds2024.bundle, worlds2024.shape.ruleset);
    const fit = fitField(
      seedOrder(input.participants, worlds2024.shape.ruleset, {}),
      shapeOf("ed:worlds-2016").shape,
    );
    expect(fit).toEqual({ fits: false, reason: "takes 16 teams; this field has 20 teams" });
  });
});

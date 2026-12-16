import { createRng, simulateTournament, summarizeStages } from "@lol/sim";
import type { BoardMatch, BoardStage } from "../components/board/types";
import type { EditionPayload } from "./payload";
import type { Scenario } from "./scenario";
import { type ScenarioSetup, setupScenario } from "./setup";

/** One seeded run of a scenario, shaped for the stage boards; `error` if it can't be simulated. */
export type SingleRun =
  | {
      result: ReturnType<typeof simulateTournament>;
      stages: BoardStage[];
      setup: ScenarioSetup;
      error: null;
    }
  | { result: null; stages: BoardStage[]; setup: null; error: string };

export function simulateScenario(payload: EditionPayload, scenario: Scenario): SingleRun {
  try {
    const setup = setupScenario(payload, scenario);
    const result = simulateTournament(setup.input, {
      rng: createRng(scenario.seed),
      model: setup.model,
      resolver: setup.resolver,
    });
    const stages: BoardStage[] = summarizeStages(result, payload.ruleset).map((stage) => ({
      ...stage,
      matches: stage.matches.map((match, index): BoardMatch => ({
        ...match,
        key: `${stage.id}:${index}`,
      })),
    }));
    return { result, stages, setup, error: null };
  } catch (error) {
    return {
      result: null,
      stages: [],
      setup: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

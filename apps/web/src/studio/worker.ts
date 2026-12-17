/// <reference lib="webworker" />
import type { MonteCarloResult } from "@lol/sim";
import { runChunked } from "./montecarlo";
import type { EditionPayload } from "./payload";
import type { Scenario } from "./scenario";

export interface RunRequest {
  payload: EditionPayload;
  scenario: Scenario;
  iterations: number;
  /** A changed format or draw is also run as the edition really set it up, to compare. */
  baseline?: { payload: EditionPayload; scenario: Scenario };
}

export type RunMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; result: MonteCarloResult; baseline?: MonteCarloResult }
  | { type: "error"; message: string };

const post = (message: RunMessage) => self.postMessage(message);

self.onmessage = (event: MessageEvent<RunRequest>) => {
  const { payload, scenario, iterations, baseline } = event.data;
  const total = baseline ? iterations * 2 : iterations;
  try {
    const result = runChunked(payload, scenario, iterations, (done) =>
      post({ type: "progress", done, total }),
    );
    if (!baseline) {
      post({ type: "done", result });
      return;
    }
    const compared = runChunked(baseline.payload, baseline.scenario, iterations, (done) =>
      post({ type: "progress", done: iterations + done, total }),
    );
    post({ type: "done", result, baseline: compared });
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};

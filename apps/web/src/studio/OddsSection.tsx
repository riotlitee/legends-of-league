import { PRE_EVENT_ITERATIONS } from "./constants";
import { OddsResult } from "./OddsResult";
import type { EditionPayload } from "./payload";
import type { Scenario } from "./scenario";
import type { MonteCarloState } from "./useMonteCarlo";

const ITERATIONS = [1_000, 10_000, 50_000];

/**
 * Odds: this scenario's Monte Carlo results once run, otherwise the precomputed live forecast
 * (events in progress) or pre-event odds.
 */
export function OddsSection({
  payload,
  scenario,
  ratings,
  montecarlo,
  iterations,
  onIterations,
}: {
  payload: EditionPayload;
  scenario: Scenario;
  /** Pre-event ratings with the scenario's overrides. */
  ratings: Record<string, number>;
  montecarlo: {
    state: MonteCarloState;
    run: (payload: EditionPayload, scenario: Scenario, iterations: number) => void;
  };
  iterations: number;
  onIterations: (iterations: number) => void;
}) {
  return (
    <section aria-labelledby="odds" className="space-y-4">
      <h2 id="odds" className="text-2xl font-semibold tracking-tight">
        Odds
      </h2>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          Simulations
          <select
            className="input"
            value={iterations}
            onChange={(e) => onIterations(Number(e.target.value))}
          >
            {ITERATIONS.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString("en")}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => montecarlo.run(payload, scenario, iterations)}
          disabled={montecarlo.state.status === "running"}
        >
          Run this scenario
        </button>
        {montecarlo.state.status === "running" && (
          <>
            <progress
              value={montecarlo.state.done}
              max={montecarlo.state.total}
              aria-label="Simulation progress"
            />
            <span data-testid="progress">
              {montecarlo.state.done.toLocaleString("en")} /{" "}
              {montecarlo.state.total.toLocaleString("en")}
            </span>
          </>
        )}
      </div>
      {montecarlo.state.status === "error" && <p role="alert">{montecarlo.state.message}</p>}
      {montecarlo.state.status === "done" ? (
        <OddsResult
          result={montecarlo.state.result}
          payload={payload}
          ratings={ratings}
          caption={`This scenario, ${montecarlo.state.result.iterations.toLocaleString("en")} simulations (seed ${montecarlo.state.scenario.seed})`}
        />
      ) : payload.forecast ? (
        <OddsResult
          result={payload.forecast}
          payload={payload}
          ratings={payload.ratings}
          caption={`Live forecast: ${PRE_EVENT_ITERATIONS.toLocaleString("en")} simulations from every result so far, with Elo ratings from before the event`}
        />
      ) : (
        <OddsResult
          result={payload.preEvent}
          payload={payload}
          ratings={payload.ratings}
          caption={`Pre-event odds: ${PRE_EVENT_ITERATIONS.toLocaleString("en")} simulations with Elo ratings from before the event`}
        />
      )}
    </section>
  );
}

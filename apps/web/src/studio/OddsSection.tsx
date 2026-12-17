import { baselineScenario, changesSetup, drawSummary } from "./alternatives";
import { PRE_EVENT_ITERATIONS } from "./constants";
import { OddsResult } from "./OddsResult";
import type { EditionPayload } from "./payload";
import type { Scenario } from "./scenario";
import type { MonteCarloState } from "./useMonteCarlo";
import type { RunRequest } from "./worker";

const ITERATIONS = [1_000, 10_000, 50_000];

/** "Worlds 2024 format, regions kept apart". */
function changesLabel(payload: EditionPayload, scenario: Scenario): string {
  const format = payload.format ? [`${payload.format.label} format`] : [];
  return [...format, ...drawSummary(scenario.draw)].join(", ");
}

/**
 * Odds: this scenario's Monte Carlo results once run, otherwise the precomputed live forecast
 * (events in progress) or pre-event odds. A scenario that changes the format or the draws is
 * run twice, as changed and as the edition was set up, and shows the change.
 */
export function OddsSection({
  payload,
  real,
  scenario,
  ratings,
  montecarlo,
  iterations,
  onIterations,
}: {
  /** The payload the scenario runs on: the edition's own, or set up for another format. */
  payload: EditionPayload;
  /** The edition's own payload, for precomputed odds and the comparison. */
  real: EditionPayload;
  scenario: Scenario;
  /** Pre-event ratings with the scenario's overrides. */
  ratings: Record<string, number>;
  montecarlo: {
    state: MonteCarloState;
    run: (
      payload: EditionPayload,
      scenario: Scenario,
      iterations: number,
      baseline?: RunRequest["baseline"],
    ) => void;
  };
  iterations: number;
  onIterations: (iterations: number) => void;
}) {
  const changed = changesSetup(scenario);
  const own = payload.format ? "the edition's own format and draws" : "the format's own draws";
  const run = () =>
    montecarlo.run(
      payload,
      scenario,
      iterations,
      changed ? { payload: real, scenario: baselineScenario(scenario) } : undefined,
    );
  const done = montecarlo.state.status === "done" ? montecarlo.state : null;
  const precomputed = real.forecast ?? real.preEvent;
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
          onClick={run}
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
      {changed && !done && (
        <p className="rounded-lg border border-dashed border-blue-side px-3 py-2 text-sm">
          You changed the setup ({changesLabel(payload, scenario)}). Run this scenario to see its
          odds next to {own}; until then, the odds below are the edition's as it was really set up.
        </p>
      )}
      {done?.baseline && (
        <p className="text-sm" data-testid="odds-compared">
          <strong>Changed: {changesLabel(payload, done.scenario)}.</strong> Small figures under
          Champion and Top 4: the change in percentage points from the same runs (same seed and
          ratings) with {own}.
        </p>
      )}
      {done ? (
        <OddsResult
          result={done.result}
          payload={payload}
          ratings={ratings}
          caption={`This scenario, ${done.result.iterations.toLocaleString("en")} simulations (seed ${done.scenario.seed})`}
          {...(done.baseline ? { baseline: { result: done.baseline, label: own } } : {})}
        />
      ) : (
        <OddsResult
          result={precomputed}
          payload={real}
          ratings={real.ratings}
          caption={
            real.forecast
              ? `Live forecast: ${PRE_EVENT_ITERATIONS.toLocaleString("en")} simulations from every result so far, with Elo ratings from before the event`
              : `Pre-event odds: ${PRE_EVENT_ITERATIONS.toLocaleString("en")} simulations with Elo ratings from before the event`
          }
        />
      )}
    </section>
  );
}

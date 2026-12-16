import { useEffect, useMemo, useState } from "react";
import type { BoardMatch } from "../components/board/types";
import { OddsSection } from "./OddsSection";
import type { EditionOption } from "./payload";
import { RatingsSection } from "./RatingsSection";
import { simulateScenario } from "./run";
import { ScenarioControls } from "./ScenarioControls";
import {
  type Scenario,
  defaultScenario,
  encodeScenario,
  pickKey,
  scenarioFromHash,
} from "./scenario";
import { SimulatedRun } from "./SimulatedRun";
import { useEditionPayload } from "./useEditionPayload";
import { useMonteCarlo } from "./useMonteCarlo";

/**
 * The Simulation Studio. It owns the scenario, which the URL hash mirrors, and hands each
 * section the part it shows or changes.
 */
export default function Studio({
  editions,
  dataBase,
}: {
  editions: EditionOption[];
  dataBase: string;
}) {
  const startingScenario = (slug: string) =>
    defaultScenario(slug, editions.find((e) => e.slug === slug)?.live);
  const [scenario, setScenario] = useState<Scenario>(() => {
    const fromHash =
      typeof location === "undefined"
        ? undefined
        : scenarioFromHash(location.hash, startingScenario);
    const known = fromHash && editions.some((e) => e.slug === fromHash.edition);
    return known ? fromHash : startingScenario(editions[0]?.slug ?? "");
  });
  const [iterations, setIterations] = useState(10_000);
  const montecarlo = useMonteCarlo();
  const { payload, loadError } = useEditionPayload(dataBase, scenario.edition);

  useEffect(() => {
    history.replaceState(null, "", `#s=${encodeScenario(scenario)}`);
  }, [scenario]);

  const { reset: resetMonteCarlo } = montecarlo;
  useEffect(() => resetMonteCarlo(), [scenario, resetMonteCarlo]);

  const single = useMemo(
    () => (payload ? simulateScenario(payload, scenario) : null),
    [payload, scenario],
  );

  const update = (patch: Partial<Scenario>) => setScenario((current) => ({ ...current, ...patch }));
  const pick = (match: BoardMatch, winner: string) => {
    const stage = single?.stages.find((s) => s.matches.includes(match))?.id;
    if (!stage) return;
    const key = pickKey(stage, match.teams);
    setScenario((current) => ({ ...current, picks: { ...current.picks, [key]: winner } }));
  };
  const ratings = payload ? { ...payload.ratings, ...scenario.ratings } : {};

  /** Overrides a team's rating; the pre-event rating (or `undefined`) removes the override. */
  const setRating = (team: string, rating: number | undefined) =>
    setScenario((current) => {
      const others = Object.fromEntries(
        Object.entries(current.ratings).filter(([t]) => t !== team),
      );
      const reset = rating === undefined || rating === payload?.ratings[team];
      return { ...current, ratings: reset ? others : { ...others, [team]: rating } };
    });

  return (
    <div className="space-y-8">
      <div
        role="note"
        className="sticky top-0 z-10 rounded-lg border border-dashed border-blue-side bg-surface px-4 py-2 text-sm"
      >
        <strong className="text-blue-side">Simulated.</strong> Brackets and odds on this page come
        from the simulator, not from real matches, except where marked <em>Real</em>.
      </div>

      <ScenarioControls
        editions={editions}
        scenario={scenario}
        payload={payload}
        onEdition={(slug) => setScenario(startingScenario(slug))}
        onUpdate={update}
        onReplace={setScenario}
      />

      {loadError && <p role="alert">Couldn't load this edition's data ({loadError}).</p>}
      {!payload && !loadError && <p className="text-muted">Loading edition…</p>}

      {payload && single && (
        <>
          <SimulatedRun
            payload={payload}
            run={single}
            picks={Object.keys(scenario.picks).length}
            onPick={pick}
            onClearPicks={() => update({ picks: {} })}
          />
          <OddsSection
            payload={payload}
            scenario={scenario}
            ratings={ratings}
            montecarlo={montecarlo}
            iterations={iterations}
            onIterations={setIterations}
          />
          <RatingsSection
            payload={payload}
            ratings={ratings}
            overridden={Object.keys(scenario.ratings).length > 0}
            onRating={setRating}
            onReset={() => update({ ratings: {} })}
          />
        </>
      )}
    </div>
  );
}

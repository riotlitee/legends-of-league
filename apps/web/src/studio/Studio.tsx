import { useEffect, useMemo, useState } from "react";
import type { BoardMatch } from "../components/board/types";
import {
  type DrawChanges,
  changesSetup,
  drawChoices,
  drawSummary,
  formatPayload,
} from "./alternatives";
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
  withSetup,
} from "./scenario";
import { SetupSection } from "./SetupSection";
import { SimulatedRun } from "./SimulatedRun";
import { useEditionPayload } from "./useEditionPayload";
import { useFormats } from "./useFormats";
import { useMonteCarlo } from "./useMonteCarlo";

/**
 * The Simulation Studio. It owns the scenario, which the URL hash mirrors, and hands each
 * section the part it shows or changes.
 */
export default function Studio({
  editions,
  dataBase,
  formatsUrl,
}: {
  editions: EditionOption[];
  dataBase: string;
  /** Every edition's format, loaded when another format is wanted. */
  formatsUrl: string;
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
  const [setupOpen, setSetupOpen] = useState(() => changesSetup(scenario));
  const [setupNotice, setSetupNotice] = useState("");
  const montecarlo = useMonteCarlo();
  const { payload: real, loadError } = useEditionPayload(dataBase, scenario.edition);
  const formats = useFormats(formatsUrl, setupOpen || scenario.format !== undefined);

  useEffect(() => {
    history.replaceState(null, "", `#s=${encodeScenario(scenario)}`);
  }, [scenario]);

  const { reset: resetMonteCarlo } = montecarlo;
  useEffect(() => resetMonteCarlo(), [scenario, resetMonteCarlo]);

  // The payload the scenario runs on: the edition's own, or its field set up in another format.
  const alternative = useMemo(
    () =>
      real && scenario.format !== undefined && formats.index
        ? formatPayload(real, formats.index, scenario.format)
        : null,
    [real, scenario.format, formats.index],
  );
  const payload =
    scenario.format === undefined
      ? real
      : alternative && "payload" in alternative
        ? alternative.payload
        : null;
  const formatProblem =
    alternative && "reason" in alternative
      ? alternative.reason
      : scenario.format !== undefined && formats.error
        ? `the formats couldn't be loaded (${formats.error})`
        : null;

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
  const ratings = real ? { ...real.ratings, ...scenario.ratings } : {};

  /** Overrides a team's rating; the pre-event rating (or `undefined`) removes the override. */
  const setRating = (team: string, rating: number | undefined) =>
    setScenario((current) => {
      const others = Object.fromEntries(
        Object.entries(current.ratings).filter(([t]) => t !== team),
      );
      const reset = rating === undefined || rating === real?.ratings[team];
      return { ...current, ratings: reset ? others : { ...others, [team]: rating } };
    });

  /**
   * Another format (or the edition's own, for `undefined`). It starts from scratch: real results
   * and picks don't carry over. A random knockout draw is dropped where the new format's
   * brackets are already drawn at random. Rating overrides stay.
   */
  const setFormat = (slug: string | undefined) => {
    const next = slug && real && formats.index ? formatPayload(real, formats.index, slug) : null;
    const ruleset = next && "payload" in next ? next.payload.ruleset : real?.ruleset;
    const dropped = [
      ...(scenario.from !== null ? ["the real results kept"] : []),
      ...(Object.keys(scenario.picks).length > 0 ? ["picks"] : []),
    ];
    setSetupNotice(
      dropped.length > 0
        ? `Cleared ${dropped.join(" and ")}: they belong to the ${slug ? "edition's own format" : "other format"}.`
        : "",
    );
    setScenario((current) => {
      const { draw } = current;
      const keepKnockout = ruleset ? drawChoices(ruleset).brackets.length > 0 : true;
      const kept: DrawChanges | undefined =
        draw && !keepKnockout ? (draw.regions ? { regions: true } : undefined) : draw;
      return withSetup({ ...current, from: slug ? null : current.from, picks: {} }, slug, kept);
    });
  };
  const setDraw = (draw: DrawChanges | undefined) => {
    setSetupNotice("");
    setScenario((current) => withSetup(current, current.format, draw));
  };

  const changes = [
    ...(payload?.format ? [`${payload.format.label} format, which this field never played`] : []),
    ...drawSummary(scenario.draw),
  ];

  return (
    <div className="space-y-8">
      <div
        role="note"
        className="sticky top-0 z-10 rounded-lg border border-dashed border-blue-side bg-surface px-4 py-2 text-sm"
      >
        <strong className="text-blue-side">Simulated.</strong> Brackets and odds on this page come
        from the simulator, not from real matches, except where marked <em>Real</em>.
        {changes.length > 0 && (
          <span data-testid="setup-banner">
            {" "}
            <strong>Setup changed:</strong> {changes.join("; ")}.
          </span>
        )}
      </div>

      <ScenarioControls
        editions={editions}
        scenario={scenario}
        payload={real}
        formatLabel={payload?.format?.label}
        onEdition={(slug) => {
          setSetupNotice("");
          setScenario(startingScenario(slug));
        }}
        onUpdate={update}
        onReplace={(next) => {
          setSetupNotice("");
          setScenario(next);
          // An opened or imported scenario that changes the setup shows how.
          if (changesSetup(next)) setSetupOpen(true);
        }}
      />

      {real && (
        <SetupSection
          real={real}
          payload={payload}
          scenario={scenario}
          index={formats.index}
          indexError={formats.error}
          open={setupOpen}
          notice={setupNotice}
          onOpen={setSetupOpen}
          onFormat={setFormat}
          onDraw={setDraw}
        />
      )}

      {loadError && <p role="alert">Couldn't load this edition's data ({loadError}).</p>}
      {!real && !loadError && <p className="text-muted">Loading edition…</p>}
      {real && formatProblem && (
        <p role="alert">
          This scenario's format can't be used: {formatProblem}.{" "}
          <button type="button" className="link" onClick={() => setFormat(undefined)}>
            Use the edition's own format
          </button>
        </p>
      )}
      {real && !payload && !formatProblem && <p className="text-muted">Loading the format…</p>}

      {real && payload && single && (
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
            real={real}
            scenario={scenario}
            ratings={ratings}
            montecarlo={montecarlo}
            iterations={iterations}
            onIterations={setIterations}
          />
          <RatingsSection
            payload={real}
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

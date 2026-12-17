import { StageBoard } from "../components/board/StageBoard";
import type { BoardMatch } from "../components/board/types";
import type { EditionPayload } from "./payload";
import type { SingleRun } from "./run";

/** One simulated run of the scenario: its champion against the real one, and every stage. */
export function SimulatedRun({
  payload,
  run,
  picks,
  onPick,
  onClearPicks,
}: {
  payload: EditionPayload;
  run: SingleRun;
  /** The scenario's picks, including any that no longer apply. */
  picks: number;
  onPick: (match: BoardMatch, winner: string) => void;
  onClearPicks: () => void;
}) {
  const champion = run.result
    ? [...run.result.placements].find(([, place]) => place[0] === 1)?.[0]
    : undefined;
  const realChampion = Object.entries(payload.actualPlacements).find(
    ([, place]) => place[0] === 1,
  )?.[0];
  const teamName = (team?: string) => (team ? (payload.teams[team]?.name ?? team) : "—");
  const appliedPicks = run.stages
    .flatMap((s) => s.matches)
    .filter((m) => m.source === "picked").length;

  return (
    <section aria-labelledby="run" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="run" className="text-2xl font-semibold tracking-tight">
          One simulated {payload.edition.name}
        </h2>
        <a className="link text-sm" href={payload.edition.path}>
          See what really happened
        </a>
      </div>
      {payload.format && (
        <p className="text-sm" data-testid="run-format">
          In the <strong>{payload.format.label} format</strong>
          {payload.format.skipped.length > 0 ? `, entering at the ${payload.format.enterAt}` : ""}.
          This field never played it, so every match below is simulated or picked.
        </p>
      )}
      {run.error ? (
        <p role="alert">This scenario can't be simulated: {run.error}</p>
      ) : (
        <>
          <p>
            Simulated champion:{" "}
            <strong data-testid="simulated-champion">{teamName(champion)}</strong>
            <span className="text-muted">
              {" "}
              · Real champion:{" "}
              {payload.edition.live && !realChampion ? "not decided yet" : teamName(realChampion)}
            </span>
          </p>
          <p className="text-sm text-muted">
            Click a team in any simulated match to make it win; later rounds update. {appliedPicks}{" "}
            pick
            {appliedPicks === 1 ? "" : "s"} applied.{" "}
            {picks > 0 && (
              <button type="button" className="link" onClick={onClearPicks}>
                Clear picks
              </button>
            )}
          </p>
          {run.stages.map((stage) => (
            <StageBoard
              key={stage.id}
              stage={stage}
              teams={payload.teams}
              headingLevel={3}
              showSource
              onPick={onPick}
            />
          ))}
        </>
      )}
    </section>
  );
}

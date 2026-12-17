import { useId, useMemo } from "react";
import {
  type DrawChanges,
  type FormatsIndex,
  changesSetup,
  drawChoices,
  drawSummary,
  formatChoices,
  normalizeDraw,
  seedingName,
} from "./alternatives";
import type { EditionPayload } from "./payload";
import type { Scenario } from "./scenario";

/**
 * Format and draws: run the field through another edition's format, or change how brackets and
 * groups are drawn. Collapsed until opened (or a scenario changes them); the formats load then.
 */
export function SetupSection({
  real,
  payload,
  scenario,
  index,
  indexError,
  open,
  notice,
  onOpen,
  onFormat,
  onDraw,
}: {
  /** The edition's own payload. */
  real: EditionPayload;
  /** The payload the scenario runs on (another format's, when chosen); null while loading. */
  payload: EditionPayload | null;
  scenario: Scenario;
  index: FormatsIndex | null;
  indexError: string | null;
  open: boolean;
  notice: string;
  onOpen: (open: boolean) => void;
  onFormat: (slug: string | undefined) => void;
  onDraw: (draw: DrawChanges | undefined) => void;
}) {
  const id = useId();
  const options = useMemo(() => (index ? formatChoices(real, index) : null), [real, index]);
  const draws = drawChoices((payload ?? real).ruleset, scenario.draw);
  const draw = scenario.draw ?? {};
  const setDraw = (patch: Partial<Record<keyof DrawChanges, unknown>>) =>
    onDraw(normalizeDraw({ ...draw, ...patch } as DrawChanges));
  const chosen = options?.choices.find((c) => c.option.editions.includes(scenario.format ?? ""));
  const teams = real.participants.length;
  const stageName = (stages: EditionPayload["ruleset"]["stages"], stage: string) =>
    stages.find((s) => s.id === stage)?.name ?? stage;
  const summary = [
    ...(payload?.format ? [`${payload.format.label} format`] : []),
    ...drawSummary(scenario.draw),
  ];

  return (
    <section aria-labelledby="setup" className="card space-y-3 p-4">
      <h2 id="setup" className="text-xl font-semibold">
        Format and draws
      </h2>
      <p className="text-sm" data-testid="setup-summary">
        {changesSetup(scenario) ? (
          <>
            <strong>Changed:</strong>{" "}
            {summary.length > 0 ? summary.join(", ") : "loading the format…"}. Odds are compared
            with the edition as it was really set up.
          </>
        ) : (
          <span className="text-muted">
            This edition's own format and draws. Try another edition's format, or other draws, and
            compare the odds.
          </span>
        )}
      </p>
      <details open={open} onToggle={(e) => onOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-sm">Change the format or draws</summary>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="space-y-2 text-sm">
            {/* Labelled by "Format" alone: its options mention the edition. */}
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-format-select`}>Format</label>
              <select
                id={`${id}-format-select`}
                className="input"
                value={chosen?.option.editions.at(-1) ?? scenario.format ?? ""}
                aria-describedby={`${id}-format`}
                disabled={!options}
                onChange={(e) => onFormat(e.target.value || undefined)}
              >
                <option value="">This edition's own format</option>
                {options?.choices.map(({ option, fit }) => (
                  <option key={option.label} value={option.editions.at(-1)}>
                    {option.label} format
                    {fit.skipped.length > 0
                      ? ` (from the ${stageName(fit.input.ruleset.stages, fit.enterAt)})`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
            <p id={`${id}-format`} className="text-muted">
              {indexError
                ? `Couldn't load the other formats (${indexError}).`
                : !options
                  ? "Loading the other formats…"
                  : chosen
                    ? chosen.fit.skipped.length > 0
                      ? `All ${teams} teams enter at the ${stageName(chosen.fit.input.ruleset.stages, chosen.fit.enterAt)}, which plays as many teams; the ${chosen.fit.skipped.join(" and ")} ${chosen.fit.skipped.length === 1 ? "is" : "are"} skipped.`
                      : "Teams take the format's places in this edition's seeding: teams that skipped a stage here skip the earliest stages there, then the higher pre-event Elo."
                    : options.choices.length > 0
                      ? `${options.choices.length} other format${options.choices.length === 1 ? "" : "s"} can take these ${teams} teams without adding or dropping any. Real results and picks don't carry over to another format.`
                      : `No other format takes exactly these ${teams} teams.`}
            </p>
            {chosen && payload?.format && (
              <details>
                <summary className="cursor-pointer">Who enters where</summary>
                <div
                  className="table-scroll mt-2"
                  tabIndex={0}
                  role="region"
                  aria-label="Where each team enters"
                >
                  <table className="data-table">
                    <caption className="sr-only">Where each team enters, really and here</caption>
                    <thead>
                      <tr>
                        <th scope="col">Team</th>
                        <th scope="col">Really entered</th>
                        <th scope="col">Enters here</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payload.participants.map(({ team, entryStage }) => (
                        <tr key={team}>
                          <th scope="row" className="font-normal">
                            {real.teams[team]?.name ?? team}
                          </th>
                          <td>
                            {stageName(
                              real.ruleset.stages,
                              real.participants.find((p) => p.team === team)?.entryStage ?? "",
                            )}
                          </td>
                          <td>{stageName(payload.ruleset.stages, entryStage)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            {options && options.misfits.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  Formats that can't take these {teams} teams ({options.misfits.length})
                </summary>
                <ul className="mt-2 space-y-1 text-muted">
                  {options.misfits.map(({ option, reason }) => (
                    <li key={option.label}>
                      {option.label}: {reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <fieldset className="space-y-3 text-sm">
            <legend className="mb-1">Draws</legend>
            {draws.brackets.length > 0 ? (
              <label className="flex flex-col gap-1">
                Knockout draw
                <select
                  className="input"
                  value={draw.knockout ?? ""}
                  onChange={(e) => setDraw({ knockout: e.target.value || undefined })}
                >
                  <option value="">
                    As the format sets it (
                    {draws.brackets.map((b) => seedingName(b.seeding)).join(", ")})
                  </option>
                  <option value="random">Drawn at random</option>
                </select>
              </label>
            ) : (
              <p className="text-muted">This format already draws its bracket at random.</p>
            )}
            <div>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={draw.regions === true}
                  disabled={draws.regions.length === 0}
                  aria-describedby={`${id}-regions`}
                  onChange={(e) => setDraw({ regions: e.target.checked || undefined })}
                />
                Keep teams from the same region apart
              </label>
              <p id={`${id}-regions`} className="mt-1 text-muted">
                {draws.regions.length > 0
                  ? `In the ${draws.regions.join(", ")}, wherever the field allows it. The simulator otherwise draws without region protection.`
                  : "Nothing in this format is drawn."}
              </p>
            </div>
            <p className="text-muted">Draws already made for stages kept real stay as they were.</p>
          </fieldset>
        </div>
        <p className="mt-3 text-sm text-muted" aria-live="polite">
          {notice}
        </p>
      </details>
    </section>
  );
}

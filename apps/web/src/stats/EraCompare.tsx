import { useEffect, useState } from "react";
import {
  type EraPayload,
  type EraRun,
  HEAD_TO_HEAD_BEST_OF,
  fieldWinChance,
  percent,
  record,
  signed,
  signedSd,
  speculativeHeadToHead,
  teamPath,
  winShare,
} from "./eras";

const DASH = "—";
/** Data tables don't wrap; this one does, so it fits a phone without scrolling. */
const WRAP = { whiteSpace: "normal" } as const;

/** Reads `?a=` and `?b=` (run IDs) from the address, for links into the comparison. */
function pairFromUrl(payload: EraPayload): [string, string] {
  const params = new URLSearchParams(window.location.search);
  const ids = new Set(payload.runs.map((run) => run.id));
  const pick = (name: string, fallback: string) => {
    const value = params.get(name);
    return value && ids.has(value) ? value : fallback;
  };
  return [pick("a", payload.initial[0]), pick("b", payload.initial[1])];
}

const withShare = (games: [number, number]) => {
  const share = winShare(games);
  return share === undefined ? record(games) : `${record(games)} (${percent(share)})`;
};

/** Two runs side by side, with a speculative head-to-head between them. */
export default function EraCompare({ dataUrl }: { dataUrl: string }) {
  const [data, setData] = useState<EraPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pair, setPair] = useState<[string, string]>(["", ""]);

  useEffect(() => {
    fetch(dataUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<EraPayload>;
      })
      .then((payload) => {
        setData(payload);
        setPair(pairFromUrl(payload));
      })
      .catch((e: unknown) => setError(String(e)));
  }, [dataUrl]);

  const choose = (index: 0 | 1, id: string) => {
    const next: [string, string] = index === 0 ? [id, pair[1]] : [pair[0], id];
    setPair(next);
    // Keep the address in step, so a comparison can be shared.
    const url = new URL(window.location.href);
    url.searchParams.set("a", next[0]);
    url.searchParams.set("b", next[1]);
    window.history.replaceState(null, "", url);
  };

  if (error) return <p role="alert">Couldn't load the comparison data ({error}).</p>;
  if (!data) return <p className="text-muted">Loading the comparison…</p>;

  const byId = new Map(data.runs.map((run) => [run.id, run]));
  const a = byId.get(pair[0]);
  const b = byId.get(pair[1]);
  const event = (run: EraRun) => data.editions[run.edition];
  const label = (run: EraRun) => `${run.name}, ${event(run)?.name ?? ""}`;

  const select = (index: 0 | 1, text: string) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      {text}
      <select
        className="input w-full min-w-0"
        value={pair[index]}
        onChange={(e) => choose(index, e.target.value)}
      >
        {data.editions.map((edition, editionIndex) => (
          <optgroup key={edition.fullName} label={edition.name}>
            {data.runs
              .filter((run) => run.edition === editionIndex)
              .map((run) => (
                <option key={run.id} value={run.id}>
                  {`${run.name}, ${edition.name} (${run.place})`}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );

  const rows: { label: string; value: (run: EraRun) => string; headline?: boolean }[] = [
    {
      label: "Finish",
      value: (run) => (run.place === DASH ? DASH : `${run.place} of ${event(run)?.teams ?? DASH}`),
    },
    { label: "Series", value: (run) => withShare(run.series) },
    { label: "Games", value: (run) => withShare(run.games) },
    { label: "Game differential", value: (run) => signed(run.games[0] - run.games[1]) },
    {
      label: "Win chance against the event's average team",
      value: (run) =>
        run.performanceGap === undefined ? DASH : percent(fieldWinChance(run.performanceGap)),
      headline: true,
    },
    {
      label: "Performance above the field's mean",
      value: (run) => (run.performanceGap === undefined ? DASH : `${signed(run.performanceGap)}`),
    },
    {
      label: "Rating going in",
      value: (run) =>
        `${run.before}, ranked ${run.rank} of ${event(run)?.teams ?? DASH}${run.debut ? " (first event)" : ""}`,
    },
    {
      label: "Going in, against the field's mean",
      value: (run) =>
        run.aboveField === undefined || run.z === undefined
          ? DASH
          : `${signed(run.aboveField)} (${signedSd(run.z)} SD)`,
    },
    {
      label: "Going in, against the best other team",
      value: (run) =>
        run.gapToNext === undefined
          ? DASH
          : run.gapToNext >= 0
            ? `${signed(run.gapToNext)} (rated highest)`
            : signed(run.gapToNext),
    },
    {
      label: "Opponents' mean rating, against the field's",
      value: (run) =>
        run.opposition === undefined || run.aboveField === undefined
          ? DASH
          : signed(run.opposition - (run.before - run.aboveField)),
    },
  ];

  const unrated = [a, b].filter(
    (run): run is EraRun => run !== undefined && run.performanceGap === undefined,
  );
  const same = a && b && a.id === b.id;
  const odds = a && b && !same ? speculativeHeadToHead(a, b) : undefined;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:max-w-3xl sm:grid-cols-2">
        {select(0, "First team")}
        {select(1, "Second team")}
      </div>

      {a && b && (
        <div className="table-scroll max-w-3xl" tabIndex={0} role="region" aria-label="Comparison">
          <table className="data-table">
            <caption className="sr-only">{`${label(a)} compared with ${label(b)}`}</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                {[a, b].map((run, i) => (
                  <th key={i} scope="col" className="num" style={WRAP}>
                    <a className="link" href={teamPath(data, run)}>
                      {run.name}
                    </a>{" "}
                    <span className="ml-0.5 rounded bg-surface-2 px-1 py-0.5 text-xs font-normal text-muted">
                      {run.region}
                    </span>
                    <br />
                    <a className="link font-normal" href={event(run)?.rankings}>
                      {event(run)?.name}
                    </a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th
                    scope="row"
                    className={row.headline ? "font-semibold" : "font-normal"}
                    style={WRAP}
                  >
                    {row.label}
                  </th>
                  {[a, b].map((run, i) => (
                    <td key={i} className={row.headline ? "num font-semibold" : "num"} style={WRAP}>
                      {row.value(run)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unrated.map((run) => (
        <p key={run.id} className="text-sm text-muted">
          {`${event(run)?.fullName} is the archive's first event. With no earlier games, its field has no ratings, so the measures against the field are left empty.`}
        </p>
      ))}

      <section
        aria-labelledby="speculative-heading"
        className="max-w-3xl space-y-3 rounded-lg border border-dashed border-blue-side bg-surface px-4 py-3"
      >
        <h3 id="speculative-heading" className="text-lg font-semibold">
          <span className="text-blue-side">Speculative:</span> a simulated head-to-head, never
          played
        </h3>
        {same ? (
          <p aria-live="polite">Pick two different teams for a head-to-head.</p>
        ) : !a || !b || !odds ? (
          <p aria-live="polite" className="text-muted">
            No head-to-head: a team from the archive's first event has no rating against its field.
          </p>
        ) : (
          <>
            <p aria-live="polite" data-testid="speculative-odds">
              If the two events&apos; average teams were equally strong, <strong>{label(a)}</strong>{" "}
              would beat <strong>{label(b)}</strong> in <strong>{percent(odds.series)}</strong> of
              best-of-{HEAD_TO_HEAD_BEST_OF} series ({percent(odds.game)} of single games).
            </p>
            <div aria-hidden="true" className="flex h-3 overflow-hidden rounded">
              <div style={{ width: `${odds.series * 100}%`, background: "var(--series-1)" }} />
              <div
                style={{ width: `${(1 - odds.series) * 100}%`, background: "var(--series-2)" }}
              />
            </div>
          </>
        )}
        <p className="text-sm text-muted">
          This is a model&apos;s what-if, not a historical result or a prediction. It sets each
          team&apos;s performance above its own event&apos;s average on one scale, which assumes the
          average team at both events was equally strong. That is the one thing ratings can&apos;t
          tell us: the game, the players and the regions all changed between them.
        </p>
      </section>
    </div>
  );
}

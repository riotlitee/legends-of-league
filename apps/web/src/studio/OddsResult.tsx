import type { MonteCarloResult } from "@lol/sim";
import { useMemo, useState } from "react";
import { type Baseline, OddsTable } from "./OddsTable";
import type { EditionPayload } from "./payload";
import { PlacementChart } from "./PlacementChart";
import {
  largestShare,
  percent,
  placeBuckets,
  placeShares,
  placeTiers,
  rankTeams,
} from "./placements";

/** Brings the placement chart into view (a no-op where it is already, as beside the table). */
function revealChart() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document
    .getElementById("placements")
    ?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
}

/**
 * A Monte Carlo result: the odds table, the selected team's placement chart beside it, and every
 * team's placement shares as a table.
 */
export function OddsResult({
  result,
  payload,
  ratings,
  caption,
  baseline,
}: {
  result: MonteCarloResult;
  payload: EditionPayload;
  ratings: Record<string, number>;
  caption: string;
  /** The same scenario with the edition's own format and draws, to compare with. */
  baseline?: { result: MonteCarloResult; label: string };
}) {
  // Derived once per result, not on every progress update of a batch that is running.
  const { ranked, buckets, tiers, scale } = useMemo(() => {
    const buckets = placeBuckets(result);
    const tiers = placeTiers(buckets);
    return { ranked: rankTeams(result), buckets, tiers, scale: largestShare(result, tiers) };
  }, [result]);
  const compared = useMemo((): Baseline | undefined => {
    if (!baseline) return undefined;
    const shares = new Map(
      rankTeams(baseline.result).map((r) => [
        r.team,
        { champion: r.outlook.champion, top4: r.top4 },
      ]),
    );
    return { shares, label: baseline.label };
  }, [baseline]);
  // Tier headers over the exact ranges, where any tier merges several.
  const grouped = tiers.length < buckets.length;
  const [chosen, setChosen] = useState<string | null>(null);
  // The favourite until a team is chosen, and again if the chosen team isn't in this result.
  const selected = ranked.find((r) => r.team === chosen)?.team ?? ranked[0]?.team ?? "";
  const name = (team: string) => payload.teams[team]?.name ?? team;

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="min-w-0 space-y-3">
        <OddsTable
          ranked={ranked}
          tiers={tiers}
          scale={scale}
          payload={payload}
          ratings={ratings}
          caption={caption}
          selected={selected}
          baseline={compared}
          realPlaces={!payload.format}
          onSelect={(team) => {
            setChosen(team);
            revealChart();
          }}
        />
        <details>
          <summary className="cursor-pointer text-sm">Show every team's simulated places</summary>
          <div
            className="table-scroll mt-2"
            tabIndex={0}
            role="region"
            aria-label="Simulated final places by team"
          >
            <table className="data-table">
              <caption className="sr-only">
                Simulated final places by team: share of runs ending in each place
              </caption>
              {grouped && (
                <>
                  <colgroup />
                  {tiers.map((tier) => (
                    <colgroup key={tier.label} span={tier.buckets.length} />
                  ))}
                </>
              )}
              <thead>
                {grouped && (
                  <tr>
                    <td />
                    {tiers.map((tier) => (
                      <th
                        key={tier.label}
                        scope="colgroup"
                        colSpan={tier.buckets.length}
                        className="text-center"
                      >
                        {tier.label}
                      </th>
                    ))}
                  </tr>
                )}
                <tr>
                  <th scope="col">Team</th>
                  {buckets.map((bucket) => (
                    <th
                      key={bucket.key}
                      scope="col"
                      className="num"
                      aria-label={`${bucket.ordinal} place`}
                    >
                      {bucket.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ranked.map(({ team, outlook }) => (
                  <tr key={team}>
                    <th scope="row" className="font-normal">
                      {name(team)}
                    </th>
                    {placeShares(outlook, buckets).map(({ bucket, share }) => (
                      <td key={bucket.key} className="num">
                        {percent(share)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
      <div className="xl:sticky xl:top-14">
        <PlacementChart
          ranked={ranked}
          tiers={tiers}
          payload={payload}
          runs={result.iterations}
          selected={selected}
          onSelect={setChosen}
        />
      </div>
    </div>
  );
}

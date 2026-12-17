import type { EditionPayload } from "./payload";
import {
  type PlaceTier,
  type RankedTeam,
  type TierShare,
  percent,
  rangeLabel,
  tierShares,
} from "./placements";

const SPARK = { width: 72, gap: 2, height: 20 };

/** The same team's shares under the edition's own setup, when the scenario changed it. */
export interface Baseline {
  shares: Map<string, { champion: number; top4: number }>;
  /** What the shares are from, e.g. "the edition's own format". */
  label: string;
}

/** A share's change from the baseline, in percentage points, under the share itself. */
function Change({ now, before, label }: { now: number; before: number; label: string }) {
  const points = Math.round((now - before) * 1000) / 10;
  const text = points === 0 ? "±0.0" : `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(1)}`;
  return (
    <span className="block text-xs font-normal text-muted" data-testid="odds-change">
      {text}
      <span className="sr-only">
        {" "}
        points from {percent(before)} with {label}
      </span>
    </span>
  );
}

/**
 * A team's placement distribution in miniature: one column per place tier, best place on the
 * left, every team on the same scale. Decorative: the placement chart and the table of every
 * team's places carry the numbers.
 */
function PlaceSpark({ shares, scale }: { shares: TierShare[]; scale: number }) {
  const bar = Math.max((SPARK.width + SPARK.gap) / Math.max(shares.length, 1) - SPARK.gap, 2);
  return (
    <svg
      width={SPARK.width}
      height={SPARK.height + 1}
      viewBox={`0 0 ${SPARK.width} ${SPARK.height + 1}`}
      aria-hidden="true"
      className="block"
    >
      <line
        x1={0}
        x2={SPARK.width}
        y1={SPARK.height + 0.5}
        y2={SPARK.height + 0.5}
        stroke="var(--color-line)"
        strokeWidth={1}
      />
      {shares.map(({ tier, share }, i) => {
        if (share === 0) return null;
        // A place that happened at all stays visible, however rare.
        const height = Math.max((share / scale) * SPARK.height, 1);
        return (
          <rect
            key={tier.label}
            x={i * (bar + SPARK.gap)}
            y={SPARK.height - height}
            width={bar}
            height={height}
            rx={1}
            fill="var(--series-1)"
          />
        );
      })}
    </svg>
  );
}

export function OddsTable({
  ranked,
  tiers,
  scale,
  payload,
  ratings,
  caption,
  selected,
  onSelect,
  baseline,
  realPlaces = true,
}: {
  ranked: RankedTeam[];
  tiers: PlaceTier[];
  /** The largest share of any tier, the miniature charts' full height. */
  scale: number;
  payload: EditionPayload;
  ratings: Record<string, number>;
  caption: string;
  selected: string;
  onSelect: (team: string) => void;
  /** Shows each team's change from the edition's own setup. */
  baseline?: Baseline;
  /** Real places only mean something in the edition's own format. */
  realPlaces?: boolean;
}) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
      <table className="data-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="num">
              Elo
            </th>
            <th scope="col" className="num">
              Champion
            </th>
            <th scope="col" className="num">
              Final
            </th>
            <th scope="col" className="num">
              Top 4
            </th>
            <th scope="col">Places</th>
            {realPlaces && (
              <th scope="col" className="num">
                Real place
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {ranked.map(({ team, outlook, final, top4 }) => {
            const actual = payload.actualPlacements[team];
            const name = payload.teams[team]?.name ?? team;
            const isSelected = team === selected;
            const before = baseline?.shares.get(team) ?? { champion: 0, top4: 0 };
            return (
              <tr key={team}>
                <th scope="row" className="font-normal">
                  {name}
                  <span className="ml-1.5 rounded bg-surface-2 px-1 py-0.5 text-xs text-muted">
                    {payload.regions[payload.teams[team]?.region ?? ""] ?? ""}
                  </span>
                </th>
                <td className="num">{ratings[team]}</td>
                <td className="num font-semibold">
                  {percent(outlook.champion)}
                  {baseline && (
                    <Change
                      now={outlook.champion}
                      before={before.champion}
                      label={baseline.label}
                    />
                  )}
                </td>
                <td className="num">{percent(final)}</td>
                <td className="num">
                  {percent(top4)}
                  {baseline && <Change now={top4} before={before.top4} label={baseline.label} />}
                </td>
                <td className="py-1">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${name}: show simulated placements`}
                    data-testid="place-spark"
                    onClick={() => onSelect(team)}
                    className={`rounded border px-1.5 py-1 hover:border-accent ${
                      isSelected ? "border-accent bg-surface-2" : "border-transparent"
                    }`}
                  >
                    <PlaceSpark shares={tierShares(outlook, tiers)} scale={scale} />
                  </button>
                </td>
                {realPlaces && <td className="num">{actual ? rangeLabel(actual) : "—"}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

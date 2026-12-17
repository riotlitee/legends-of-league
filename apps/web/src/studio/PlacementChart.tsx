import { useState } from "react";
import type { EditionPayload } from "./payload";
import { type PlaceTier, type RankedTeam, percent, rangeLabel, tierShares } from "./placements";

/**
 * One team's simulated final places: a bar per place tier against the whole of the runs, with the
 * share at its end. Hovering or focusing a tier reads out the chance of that place or better.
 * Shared places stay one range (3rd–4th), as the format awards them, and a tier that merges
 * overlapping ranges lists the exact ones beneath its bar.
 */
export function PlacementChart({
  ranked,
  tiers,
  payload,
  runs,
  selected,
  onSelect,
}: {
  ranked: RankedTeam[];
  tiers: PlaceTier[];
  payload: EditionPayload;
  /** How many simulated runs the shares come from. */
  runs: number;
  selected: string;
  onSelect: (team: string) => void;
}) {
  const [active, setActive] = useState<string | null>(null);
  const entry = ranked.find((r) => r.team === selected) ?? ranked[0];
  if (!entry) return null;
  const name = (team: string) => payload.teams[team]?.name ?? team;
  const shares = tierShares(entry.outlook, tiers);
  // A real place only means something in the edition's own format.
  const actual = payload.format ? undefined : payload.actualPlacements[entry.team];
  const readout = shares.find((s) => s.tier.label === active);

  return (
    <section
      id="placements"
      aria-labelledby="placements-heading"
      className="card scroll-mt-16 space-y-3 p-4"
    >
      <h3 id="placements-heading" className="text-lg font-semibold">
        Simulated final places
      </h3>
      <label className="flex flex-col gap-1 text-sm">
        Team
        <select className="input" value={entry.team} onChange={(e) => onSelect(e.target.value)}>
          {ranked.map(({ team }) => (
            <option key={team} value={team}>
              {name(team)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted">
        Share of {runs.toLocaleString("en")} simulated runs ending in each place. Teams knocked out
        together share a range of places.
        {actual && (
          <>
            {" "}
            Real place: <span className="whitespace-nowrap">{rangeLabel(actual, true)}</span>.
          </>
        )}
      </p>
      <ol
        aria-label={`${name(entry.team)}: simulated final places`}
        data-testid="placement-chart"
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-y-0.5"
        onPointerLeave={() => setActive(null)}
      >
        {shares.map(({ tier, share, parts }) => {
          const real = actual && actual[0] >= tier.from && actual[1] <= tier.to;
          // Only a tier that merges ranges lists them: "9th–16th" might be 9th or 10th–15th.
          const exact = parts.length > 1 || parts[0]?.bucket.label !== tier.label ? parts : [];
          return (
            // Focusable, so the keyboard gets the same readout as hover.
            <li
              key={tier.label}
              tabIndex={0}
              onPointerEnter={() => setActive(tier.label)}
              onFocus={() => setActive(tier.label)}
              onBlur={() => setActive(null)}
              className={`col-span-3 grid grid-cols-subgrid items-center gap-x-2 rounded px-1 py-0.5 text-sm ${
                active === tier.label ? "bg-surface-2" : ""
              }`}
            >
              <span className={`whitespace-nowrap ${real ? "font-semibold" : ""}`}>
                {tier.ordinal}
              </span>
              <span aria-hidden="true" className="h-3 rounded-r bg-border">
                {share > 0 && (
                  <span
                    className="block h-full rounded-r"
                    style={{
                      width: `max(${(share * 100).toFixed(2)}%, 2px)`,
                      background: "var(--series-1)",
                    }}
                  />
                )}
              </span>
              <span className="text-right tabular-nums">{percent(share)}</span>
              {exact.length > 0 && (
                <span className="col-span-3 col-start-1 flex flex-wrap gap-x-2.5 text-xs text-muted">
                  {exact.map((p) => (
                    <span key={p.bucket.key} className="whitespace-nowrap">
                      {p.bucket.ordinal} {percent(p.share)}
                    </span>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="min-h-10 text-sm text-muted" data-testid="placement-readout">
        {readout ? (
          <>
            <strong className="text-text">{percent(readout.orBetter)}</strong> chance of{" "}
            {readout.tier.ordinal} place or better
          </>
        ) : (
          "Hover or focus a place for the chance of finishing there or better."
        )}
      </p>
    </section>
  );
}

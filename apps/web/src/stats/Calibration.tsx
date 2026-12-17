import { useState } from "react";
import { percent } from "../lib/format";

export interface CalibrationPoint {
  /** The bin's label, e.g. "70–75%". */
  label: string;
  series: number;
  /** Mean predicted chance of the bin's favourites. */
  predicted: number;
  won: number;
}

const WIDTH = 560;
const HEIGHT = 360;
const PAD = { top: 16, right: 20, bottom: 40, left: 52 };

/**
 * Predicted against actual series win rate of the favourites, one dot per bin. Dots on the
 * diagonal mean the predictions were right on average; above it, favourites did better.
 */
export function Calibration({ bins }: { bins: CalibrationPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = bins
    .map((bin, index) => ({ ...bin, index, actual: bin.won / bin.series }))
    .filter((bin) => bin.series > 0);
  const low = Math.min(0.5, Math.floor(Math.min(...points.map((p) => p.actual)) * 10) / 10);
  const x = (share: number) => PAD.left + ((share - 0.5) / 0.5) * (WIDTH - PAD.left - PAD.right);
  const y = (share: number) =>
    PAD.top + ((1 - share) / (1 - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const xTicks = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
  const yTicks = Array.from({ length: Math.round((1 - low) * 10) + 1 }, (_, i) => low + i / 10);

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * WIDTH;
    const nearest = points.reduce<(typeof points)[number] | undefined>(
      (best, p) =>
        !best || Math.abs(x(p.predicted) - px) < Math.abs(x(best.predicted) - px) ? p : best,
      undefined,
    );
    setHover(nearest && Math.abs(x(nearest.predicted) - px) < 40 ? nearest.index : null);
  };
  const hovered = points.find((p) => p.index === hover);

  return (
    <figure className="max-w-2xl">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Calibration chart">
        <div className="relative min-w-[440px]">
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="w-full"
            role="img"
            aria-label="Favourites' predicted series win chance against how often they won, by bin; the table has the numbers."
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {yTicks.map((share) => (
              <g key={share}>
                <line
                  x1={PAD.left}
                  x2={WIDTH - PAD.right}
                  y1={y(share)}
                  y2={y(share)}
                  stroke="var(--color-border)"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 6}
                  y={y(share) + 4}
                  textAnchor="end"
                  className="fill-muted text-[11px]"
                >
                  {percent(share, 1)}
                </text>
              </g>
            ))}
            {xTicks.map((share) => (
              <text
                key={share}
                x={x(share)}
                y={HEIGHT - PAD.bottom + 16}
                textAnchor="middle"
                className="fill-muted text-[11px]"
              >
                {percent(share, 1)}
              </text>
            ))}
            <text
              x={(PAD.left + WIDTH - PAD.right) / 2}
              y={HEIGHT - 6}
              textAnchor="middle"
              className="fill-muted text-[11px]"
            >
              Favourite's predicted chance
            </text>
            <text
              transform={`translate(12 ${(PAD.top + HEIGHT - PAD.bottom) / 2}) rotate(-90)`}
              textAnchor="middle"
              className="fill-muted text-[11px]"
            >
              How often favourites won
            </text>
            <line
              x1={x(0.5)}
              y1={y(0.5)}
              x2={x(1)}
              y2={y(1)}
              stroke="var(--color-line)"
              strokeWidth={1}
            />
            <text x={x(0.64)} y={y(0.575)} className="fill-muted text-[11px]">
              as predicted
            </text>
            {hovered && (
              <line
                x1={x(hovered.predicted)}
                x2={x(hovered.predicted)}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke="var(--color-muted)"
                strokeWidth={1}
              />
            )}
            {points.map((p) => (
              <circle
                key={p.label}
                cx={x(p.predicted)}
                cy={y(p.actual)}
                r={p.index === hover ? 6 : 5}
                fill="var(--series-1)"
                stroke="var(--color-surface)"
                strokeWidth={2}
              />
            ))}
          </svg>
          {hovered && (
            <div
              data-testid="calibration-readout"
              className="pointer-events-none absolute top-2 rounded border border-border bg-surface px-3 py-2 text-xs shadow"
              style={{ left: `${Math.min((x(hovered.predicted) / WIDTH) * 100, 55)}%` }}
            >
              <p className="mb-1 font-semibold">Favourites at {hovered.label}</p>
              <p>Predicted {percent(hovered.predicted, 1, 1)}</p>
              <p>
                Won {percent(hovered.won, hovered.series, 1)} ({hovered.won} of {hovered.series})
              </p>
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}

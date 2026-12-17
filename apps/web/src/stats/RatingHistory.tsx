import { useEffect, useRef, useState } from "react";

/** The chart palette has five validated colours, so the chart compares up to five teams. */
export const MAX_CHART_TEAMS = 5;

/** One line: a team's (rating key's) rating after each edition it played. */
export interface TimelineTeam {
  key: string;
  name: string;
  /** Short label for the line's end. */
  tag: string;
  /** [index into the chart's editions, rating after that edition], oldest first. */
  points: [number, number][];
}

export interface ChartEdition {
  name: string;
  /** When it ended, as a fractional year (2024.85). */
  time: number;
}

const WIDTH = 720;
const HEIGHT = 320;
const PAD = { top: 16, right: 52, bottom: 28, left: 44 };
const LABEL_GAP = 13;

/**
 * Elo after each edition for up to five teams. A team keeps its colour (`--series-N` in
 * global.css) while it stays on the chart, whatever is added or removed around it.
 */
export function RatingHistory({
  editions,
  teams,
  initial,
  range,
}: {
  editions: ChartEdition[];
  teams: TimelineTeam[];
  initial: string[];
  range: [number, number];
}) {
  const [slots, setSlots] = useState<(string | null)[]>(() =>
    Array.from({ length: MAX_CHART_TEAMS }, (_, i) => initial[i] ?? null),
  );
  const [hover, setHover] = useState<number | null>(null);
  // On a narrow screen the chart scrolls sideways; start at the latest events.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, []);
  const byKey = new Map(teams.map((team) => [team.key, team]));
  const shown = slots.flatMap((key, slot) => {
    const team = key ? byKey.get(key) : undefined;
    return team ? [{ team, slot }] : [];
  });
  const full = shown.length >= MAX_CHART_TEAMS;

  const add = (key: string) =>
    setSlots((current) => {
      const free = current.indexOf(null);
      if (free < 0 || current.includes(key)) return current;
      return current.map((slot, i) => (i === free ? key : slot));
    });
  const remove = (key: string) =>
    setSlots((current) => current.map((slot) => (slot === key ? null : slot)));

  const first = Math.floor(editions[0]?.time ?? 0);
  const last = Math.ceil(editions.at(-1)?.time ?? 1);
  const [low, high] = range;
  const x = (time: number) =>
    PAD.left + ((time - first) / Math.max(last - first, 1)) * (WIDTH - PAD.left - PAD.right);
  const y = (rating: number) =>
    PAD.top + ((high - rating) / Math.max(high - low, 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const at = (index: number) => editions[index]?.time ?? first;
  const gridlines = Array.from({ length: (high - low) / 100 + 1 }, (_, i) => low + i * 100);
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);

  // Labels at each line's last point, spread apart where they would overlap.
  const endLabels = shown
    .flatMap(({ team, slot }) => {
      const end = team.points.at(-1);
      if (!end) return [];
      const pointY = y(end[1]);
      return [{ text: team.tag, slot, x: x(at(end[0])), pointY, y: pointY }];
    })
    .sort((a, b) => a.pointY - b.pointY);
  endLabels.forEach((label, i) => {
    const above = endLabels.slice(0, i).filter((other) => Math.abs(other.x - label.x) < 40);
    const lowest = Math.max(...above.map((other) => other.y), -Infinity);
    if (label.y < lowest + LABEL_GAP) label.y = lowest + LABEL_GAP;
  });

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * WIDTH;
    if (px < PAD.left - 8 || px > WIDTH - PAD.right + 8) return setHover(null);
    let nearest = 0;
    editions.forEach((edition, i) => {
      if (Math.abs(x(edition.time) - px) < Math.abs(x(at(nearest)) - px)) nearest = i;
    });
    setHover(nearest);
  };

  const ratingAfter = (team: TimelineTeam, index: number) =>
    team.points.find(([edition]) => edition === index)?.[1];
  const played = editions
    .map((edition, index) => ({ edition, index }))
    .filter(({ index }) => shown.some(({ team }) => ratingAfter(team, index) !== undefined));

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Teams on the chart">
          {shown.map(({ team, slot }) => (
            <li
              key={team.key}
              className="flex items-center gap-1.5 rounded-md border border-border bg-surface py-0.5 pl-2 pr-0.5"
            >
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 rounded"
                style={{ background: `var(--series-${slot + 1})` }}
              />
              {team.name}
              <button
                type="button"
                className="rounded px-1.5 text-muted hover:text-accent"
                aria-label={`Remove ${team.name}`}
                onClick={() => remove(team.key)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Add a team</span>
          <select
            className="input"
            value=""
            disabled={full}
            aria-describedby="rating-chart-limit"
            onChange={(e) => {
              if (e.target.value) add(e.target.value);
            }}
          >
            <option value="">Choose a team…</option>
            {teams
              .filter((team) => !slots.includes(team.key))
              .map((team) => (
                <option key={team.key} value={team.key}>
                  {team.name}
                </option>
              ))}
          </select>
          <span id="rating-chart-limit" className="text-xs text-muted">
            {full
              ? `Up to ${MAX_CHART_TEAMS} teams: remove one to add another.`
              : `Up to ${MAX_CHART_TEAMS} teams.`}
          </span>
        </label>
      </div>
      <div
        ref={scroller}
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Rating chart"
      >
        <div className="relative min-w-[600px]">
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="w-full"
            role="img"
            aria-label="Elo rating after each international event for the chosen teams; the table below has the numbers."
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {gridlines.map((rating) => (
              <g key={rating}>
                <line
                  x1={PAD.left}
                  x2={WIDTH - PAD.right}
                  y1={y(rating)}
                  y2={y(rating)}
                  stroke="var(--color-border)"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 6}
                  y={y(rating) + 4}
                  textAnchor="end"
                  className="fill-muted text-[11px]"
                >
                  {rating}
                </text>
              </g>
            ))}
            {years
              .filter((year) => (year - first) % 2 === 0)
              .map((year) => (
                <text
                  key={year}
                  x={x(year)}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  className="fill-muted text-[11px]"
                >
                  {year}
                </text>
              ))}
            {hover !== null && (
              <line
                x1={x(at(hover))}
                x2={x(at(hover))}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke="var(--color-muted)"
                strokeWidth={1}
              />
            )}
            {shown.map(({ team, slot }) => (
              <polyline
                key={team.key}
                points={team.points
                  .map(([index, rating]) => `${x(at(index))},${y(rating)}`)
                  .join(" ")}
                fill="none"
                stroke={`var(--series-${slot + 1})`}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {shown.map(({ team, slot }) =>
              team.points.map(([index, rating]) => (
                <circle
                  key={`${team.key}-${index}`}
                  cx={x(at(index))}
                  cy={y(rating)}
                  r={index === hover ? 4 : 2.5}
                  fill={`var(--series-${slot + 1})`}
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                />
              )),
            )}
            {endLabels.map((label) => (
              <g key={label.text + label.slot}>
                {label.y !== label.pointY && (
                  <line
                    x1={label.x + 2}
                    y1={label.pointY}
                    x2={label.x + 10}
                    y2={label.y}
                    stroke="var(--color-muted)"
                    strokeWidth={1}
                  />
                )}
                <text
                  x={label.x + 12}
                  y={label.y + 4}
                  className="fill-current text-[11px] font-semibold"
                >
                  {label.text}
                </text>
              </g>
            ))}
          </svg>
          {hover !== null && (
            <div
              data-testid="rating-readout"
              className="pointer-events-none absolute top-2 rounded border border-border bg-surface px-3 py-2 text-xs shadow"
              style={{ left: `${Math.min((x(at(hover)) / WIDTH) * 100, 62)}%` }}
            >
              <p className="mb-1 font-semibold">After {editions[hover]?.name}</p>
              <ul>
                {shown.map(({ team, slot }) => {
                  const rating = ratingAfter(team, hover);
                  return (
                    <li key={team.key} className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-block size-2 rounded-full"
                        style={{ background: `var(--series-${slot + 1})` }}
                      />
                      {team.name}: {rating ?? "did not play"}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
      {shown.length === 0 && <p className="text-sm text-muted">Add a team to draw its rating.</p>}
      <details>
        <summary className="cursor-pointer text-sm">Show the numbers</summary>
        <div className="table-scroll mt-2" tabIndex={0} role="region" aria-label="Ratings by event">
          <table className="data-table">
            <caption className="sr-only">Elo after each event for the teams on the chart</caption>
            <thead>
              <tr>
                <th scope="col">Event</th>
                {shown.map(({ team }) => (
                  <th key={team.key} scope="col" className="num">
                    {team.tag}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {played.map(({ edition, index }) => (
                <tr key={edition.name}>
                  <th scope="row" className="font-normal">
                    {edition.name}
                  </th>
                  {shown.map(({ team }) => (
                    <td key={team.key} className="num">
                      {ratingAfter(team, index) ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

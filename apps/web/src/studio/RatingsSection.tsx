import { RatingInput } from "./inputs";
import type { EditionPayload } from "./payload";

/** Every participant's Elo rating, editable; overrides can be reset all at once. */
export function RatingsSection({
  payload,
  ratings,
  overridden,
  onRating,
  onReset,
}: {
  payload: EditionPayload;
  /** Pre-event ratings with the scenario's overrides. */
  ratings: Record<string, number>;
  /** Whether the scenario overrides any rating. */
  overridden: boolean;
  onRating: (team: string, rating: number | undefined) => void;
  onReset: () => void;
}) {
  return (
    <section aria-labelledby="ratings" className="space-y-3">
      <h2 id="ratings" className="text-2xl font-semibold tracking-tight">
        Ratings
      </h2>
      <p className="text-sm text-muted">
        Game-level Elo from international games before this edition; teams without history start at
        their region's average. Change a rating to see how it shifts the odds.{" "}
        {overridden && (
          <button type="button" className="link" onClick={onReset}>
            Reset ratings
          </button>
        )}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {payload.participants.map(({ team }) => (
          <li key={team}>
            <label className="card flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
              <span className="truncate">{payload.teams[team]?.name ?? team}</span>
              <RatingInput
                value={ratings[team] ?? 0}
                onCommit={(rating) => onRating(team, rating)}
              />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

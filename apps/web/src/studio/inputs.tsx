/**
 * Scenario inputs that can be mid-edit: what is typed shows as typed, and only a valid value
 * reaches the scenario. Leaving a field puts back the scenario's value (or the default, if the
 * field was cleared).
 */
import { useState } from "react";
import { RATING_MAX, RATING_MIN, parseRating } from "./scenario";

/** Text being edited for `value`; starts over whenever `value` changes from outside. */
function useDraft(value: string) {
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  if (value !== source) {
    setSource(value);
    setDraft(value);
  }
  return [draft, setDraft] as const;
}

export function SeedInput({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (seed: string) => void;
}) {
  const [draft, setDraft] = useDraft(value);
  return (
    <input
      className="input w-full"
      value={draft}
      maxLength={64}
      onChange={(e) => {
        setDraft(e.target.value);
        if (e.target.value) onCommit(e.target.value);
      }}
      onBlur={() => setDraft(value)}
    />
  );
}

/** A team's rating. Clearing it goes back to the pre-event rating (`onCommit(undefined)`). */
export function RatingInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (rating: number | undefined) => void;
}) {
  const [draft, setDraft] = useDraft(String(value));
  return (
    <input
      type="number"
      step={10}
      min={RATING_MIN}
      max={RATING_MAX}
      className="input w-20 px-1 text-right tabular-nums"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        const rating = parseRating(e.target.value);
        if (rating !== undefined) onCommit(rating);
      }}
      onBlur={() => {
        if (draft.trim() === "") onCommit(undefined);
        setDraft(String(value));
      }}
    />
  );
}

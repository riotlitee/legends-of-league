import type { SavedScenario } from "./saved";

/** The scenarios saved in this browser, newest first; hidden while there are none. */
export function SavedScenarios({
  saved,
  onOpen,
  onRemove,
}: {
  saved: SavedScenario[];
  onOpen: (entry: SavedScenario) => void;
  onRemove: (id: string) => void;
}) {
  if (saved.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">Saved in this browser ({saved.length})</summary>
      <ul className="mt-2 divide-y divide-border">
        {saved.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
            <button
              type="button"
              className="text-left font-medium hover:text-accent hover:underline"
              onClick={() => onOpen(entry)}
            >
              {entry.name}
            </button>
            <span className="text-xs text-muted">
              {new Date(entry.savedAt).toLocaleDateString("en", { dateStyle: "medium" })}
            </span>
            <button
              type="button"
              className="ml-auto text-xs text-muted hover:text-loss"
              aria-label={`Remove “${entry.name}”`}
              onClick={() => onRemove(entry.id)}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

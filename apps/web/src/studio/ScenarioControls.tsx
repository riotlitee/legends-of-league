import { useRef, useState } from "react";
import { SeedInput } from "./inputs";
import type { EditionOption, EditionPayload } from "./payload";
import { type SavedScenario, readSaved, savedName, withSaved, writeSaved } from "./saved";
import { NOW, type Scenario, newSeed, parseScenarioFile } from "./scenario";
import { SavedScenarios } from "./SavedScenarios";

/**
 * The Scenario card: edition, where to simulate from and the seed, plus saving, sharing,
 * exporting and importing scenarios, with a notice for what each of those did.
 */
export function ScenarioControls({
  editions,
  scenario,
  payload,
  formatLabel,
  onEdition,
  onUpdate,
  onReplace,
}: {
  editions: EditionOption[];
  scenario: Scenario;
  /** `null` while the edition's data is loading. */
  payload: EditionPayload | null;
  /** The other format's label ("Worlds 2024"), once loaded, when the scenario uses one. */
  formatLabel?: string | undefined;
  /** Starts over on another edition. */
  onEdition: (slug: string) => void;
  onUpdate: (patch: Partial<Scenario>) => void;
  /** Replaces the scenario with an opened or imported one. */
  onReplace: (scenario: Scenario) => void;
}) {
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState<SavedScenario[]>(readSaved);
  const fileInput = useRef<HTMLInputElement>(null);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setNotice("Link copied. It reproduces this exact scenario.");
    } catch {
      setNotice("Copy the address bar to share this scenario.");
    }
  };
  const exportScenario = () => {
    const blob = new Blob([JSON.stringify(scenario, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `legends-of-league-${scenario.edition}-${scenario.seed}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    // Some browsers start the download after click() returns; revoking at once can cancel it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const saveScenario = () => {
    const entry: SavedScenario = {
      id: `${Date.now()}-${newSeed()}`,
      name: savedName(
        scenario,
        // The edition list is there before the edition's data has loaded.
        editions.find((e) => e.slug === scenario.edition)?.name,
        payload?.ruleset.stages,
        formatLabel,
      ),
      savedAt: new Date().toISOString(),
      scenario,
    };
    if (writeSaved(withSaved(saved, entry))) {
      setSaved(readSaved());
      setNotice("Saved in this browser.");
    } else {
      setNotice("This browser won't store scenarios. Use Copy link or Export instead.");
    }
  };
  const openSaved = (entry: SavedScenario) => {
    if (!editions.some((e) => e.slug === entry.scenario.edition)) {
      setNotice("That saved scenario's edition is no longer available.");
      return;
    }
    onReplace(entry.scenario);
    setNotice(`Opened “${entry.name}”.`);
  };
  const removeSaved = (id: string) => {
    if (writeSaved(saved.filter((s) => s.id !== id))) setSaved(readSaved());
  };
  const importScenario = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseScenarioFile(await file.text());
    if (parsed && editions.some((e) => e.slug === parsed.edition)) {
      onReplace(parsed);
      setNotice("Scenario imported.");
    } else {
      setNotice("That file isn't a valid Legends of League scenario.");
    }
  };

  return (
    <section aria-labelledby="scenario" className="card space-y-4 p-4">
      <h2 id="scenario" className="text-xl font-semibold">
        Scenario
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm">
          Edition
          <select
            className="input"
            value={scenario.edition}
            onChange={(e) => onEdition(e.target.value)}
          >
            {editions.map((edition) => (
              <option key={edition.slug} value={edition.slug}>
                {edition.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Simulate from
          <select
            className="input"
            value={scenario.from ?? ""}
            onChange={(e) => onUpdate({ from: e.target.value || null, picks: {} })}
            disabled={!payload || scenario.format !== undefined}
            aria-describedby={scenario.format !== undefined ? "from-format" : undefined}
          >
            <option value="">The start (simulate everything)</option>
            {payload?.ruleset.stages.slice(1).map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name} (earlier stages real)
              </option>
            ))}
            {payload?.edition.live && <option value={NOW}>Now (every result so far real)</option>}
          </select>
          {scenario.format !== undefined && (
            <span id="from-format" className="text-muted">
              Another format starts from scratch.
            </span>
          )}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Seed
          <span className="flex gap-2">
            <SeedInput value={scenario.seed} onCommit={(seed) => onUpdate({ seed })} />
            <button type="button" className="btn" onClick={() => onUpdate({ seed: newSeed() })}>
              Reroll
            </button>
          </span>
        </label>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          {/* A save's name includes the stage it simulates from, which needs the ruleset. */}
          <button type="button" className="btn" onClick={saveScenario} disabled={!payload}>
            Save
          </button>
          <button type="button" className="btn" onClick={share}>
            Copy link
          </button>
          <button type="button" className="btn" onClick={exportScenario}>
            Export
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json"
            className="hidden"
            aria-label="Import scenario file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Cleared so that choosing the same file again (after changing the scenario) fires
              // another change event.
              e.target.value = "";
              void importScenario(file);
            }}
          />
        </div>
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        {notice}
      </p>
      <SavedScenarios saved={saved} onOpen={openSaved} onRemove={removeSaved} />
    </section>
  );
}

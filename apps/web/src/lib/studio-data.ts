/** Build-time construction of the Studio's per-edition payloads. */
import {
  type EditionBundle,
  actualPlacements,
  actualSeries,
  groupDraws,
  idSlug,
  knownSeries,
  ratedGames,
  tournamentInput,
} from "@lol/data";
import { type Ruleset, eloModel, ratingsBefore, runMonteCarlo } from "@lol/sim";
import type { FormatOption, FormatsIndex } from "../studio/alternatives";
import { PRE_EVENT_ITERATIONS } from "../studio/constants";
import { runChunked } from "../studio/montecarlo";
import type { EditionPayload } from "../studio/payload";
import { defaultScenario } from "../studio/scenario";
import { archive, paths, regionAbbr, ruleset, teamLabels, tournamentShortName } from "./archive";

const games = ratedGames(archive.editions);

export function editionSlug(bundle: EditionBundle): string {
  return idSlug(bundle.edition.id);
}

export function buildPayload(bundle: EditionBundle): EditionPayload {
  const rules = ruleset(bundle);
  const input = tournamentInput(bundle, rules);
  const book = ratingsBefore(games, bundle.edition.dates.start ?? "");
  const ratings = Object.fromEntries(
    input.participants.map((p) => [
      p.team,
      Math.round(book.ratings.get(p.team) ?? book.regionMean(p.region ?? "")),
    ]),
  );
  const preEvent = runMonteCarlo(input, {
    iterations: PRE_EVENT_ITERATIONS,
    seed: `pre-event:${bundle.edition.id}`,
    model: eloModel(new Map(Object.entries(ratings))),
  });
  const live = bundle.edition.status === "live";
  const payload: EditionPayload = {
    edition: {
      id: bundle.edition.id,
      slug: editionSlug(bundle),
      name: bundle.edition.name,
      year: bundle.edition.year,
      tournament: bundle.edition.tournament,
      path: paths.edition(bundle),
      live,
    },
    ruleset: rules,
    participants: input.participants.map((p) => ({ ...p })),
    actualSeries: actualSeries(bundle),
    scheduledSeries: knownSeries(bundle).filter((series) => !series.score),
    groupDraws: groupDraws(bundle),
    actualPlacements: Object.fromEntries(actualPlacements(bundle)),
    teams: Object.fromEntries(
      bundle.edition.participants.map((p) => [
        p.team,
        { ...(teamLabels[p.team] ?? { name: p.team, tag: p.team }), region: p.region },
      ]),
    ),
    regions: Object.fromEntries(
      bundle.edition.participants.map((p) => [p.region, regionAbbr(p.region)]),
    ),
    ratings,
    preEvent,
  };
  if (live) {
    // Set up exactly like the Studio's default scenario for a live edition.
    payload.forecast = runChunked(
      payload,
      { ...defaultScenario(payload.edition.slug, true), seed: `forecast:${bundle.edition.id}` },
      PRE_EVENT_ITERATIONS,
    );
  }
  return payload;
}

/** "2014–2016" for consecutive years, "2017, 2019" otherwise. */
function yearsLabel(years: number[]): string {
  const runs: number[][] = [];
  for (const year of [...years].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && run.at(-1) === year - 1) run.push(year);
    else runs.push([year]);
  }
  return runs.map((run) => (run.length > 1 ? `${run[0]}–${run.at(-1)}` : `${run[0]}`)).join(", ");
}

/**
 * Every edition's format for the Studio's format comparisons, loaded on demand: the stages and
 * placements of its ruleset and how many teams entered at each stage. Editions that played the
 * same format share one entry.
 */
export function buildFormats(): FormatsIndex {
  const formats = new Map<string, FormatOption & { years: number[] }>();
  for (const bundle of archive.editions) {
    const { stages, placements } = ruleset(bundle);
    const entries: Record<string, number> = {};
    for (const stage of stages) {
      const count = bundle.edition.participants.filter((p) => p.entryStage === stage.id).length;
      if (count > 0) entries[stage.id] = count;
    }
    const key = JSON.stringify([bundle.edition.tournament, stages, placements, entries]);
    const known = formats.get(key);
    if (known) {
      known.editions.push(editionSlug(bundle));
      known.years.push(bundle.edition.year);
      continue;
    }
    const format: Ruleset = { ...ruleset(bundle), editions: [], notes: [], sources: [] };
    formats.set(key, {
      editions: [editionSlug(bundle)],
      years: [bundle.edition.year],
      tournament: bundle.edition.tournament,
      label: "",
      ruleset: format,
      entries,
    });
  }
  return {
    formats: [...formats.values()].map(({ years, ...format }) => ({
      ...format,
      label: `${tournamentShortName(format.tournament)} ${yearsLabel(years)}`,
    })),
  };
}

/** Links and labels for the champion pages. */
import { type EditionBundle, championSlug } from "@lol/data";
import { paths, tournamentShortName } from "./archive";
import { withBase } from "./paths";

export const championPaths = {
  index: () => withBase("/champions/"),
  champion: (name: string) => withBase(`/champions/${championSlug(name)}/`),
  edition: (bundle: EditionBundle) => `${paths.edition(bundle)}champions/`,
};

/** Editions with games have a champions page; upcoming ones don't yet. */
export function hasChampionPage(bundle: EditionBundle): boolean {
  return bundle.games.length > 0;
}

/** A short edition label for table cells: "Worlds 2024". */
export function editionLabel(bundle: EditionBundle): string {
  return `${tournamentShortName(bundle.edition.tournament)} ${bundle.edition.year}`;
}

/** The patches an edition was played on, oldest first: "14.18", or "5.7 and 5.8". */
export function patchList(patches: readonly { patch: string }[]): string {
  const names = patches.map((p) => p.patch);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
}

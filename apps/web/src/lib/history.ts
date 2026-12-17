/**
 * Build-time Elo history for the power rankings, upsets and cross-era pages (see
 * `ratingsHistory` and `eraDominance`).
 */
import { type EditionBundle, eraDominance, idSlug, ratingsHistory } from "@lol/data";
import { archive, orgName, orgTeam, paths, teamName, teamTag } from "./archive";
import { withBase } from "./paths";

export const history = ratingsHistory(archive);

/** Each team's era-relative measures at each edition. */
export const dominance = eraDominance(archive.editions, history);

export const bundles = new Map(archive.editions.map((bundle) => [bundle.edition.id, bundle]));

export function bundleOf(edition: string): EditionBundle {
  const bundle = bundles.get(edition);
  if (!bundle) throw new Error(`unknown edition ${edition}`);
  return bundle;
}

/** A rating key is an organization, or a team for organizations rated per team. */
export function keyName(key: string): string {
  return key.startsWith("org:") ? orgName(key) : teamName(key);
}

export function keyTag(key: string): string {
  return teamTag(key.startsWith("org:") ? orgTeam(key) : key);
}

export function keyPath(key: string): string {
  return key.startsWith("org:") ? paths.org(key) : paths.team(key);
}

export const rankingsPaths = {
  index: withBase("/stats/rankings/"),
  edition: (bundle: EditionBundle) =>
    withBase(`/stats/rankings/${idSlug(bundle.edition.tournament)}/${bundle.edition.year}/`),
  upsets: withBase("/stats/upsets/"),
  eras: withBase("/stats/eras/"),
  /** The cross-era page with a run picked first in its comparison. */
  compare: (run: string) => withBase(`/stats/eras/?a=${run}#compare`),
};

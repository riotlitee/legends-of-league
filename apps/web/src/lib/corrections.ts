import { idSlug } from "@lol/data";
import type { Provenance } from "@lol/schema";

export const REPO_URL = "https://github.com/zhenga8533/legends-of-league";

/** The reviewed corrections file of an edition, which holds each correction's reason and source. */
export function overridesUrl(editionId: string): string {
  return `${REPO_URL}/blob/main/data/overrides/${idSlug(editionId)}.yaml`;
}

/** Keys of the records that corrections changed or added, among those `include` accepts. */
export function correctedKeys(
  provenance: Provenance,
  include: (key: string) => boolean = () => true,
): string[] {
  return (provenance.records ?? [])
    .filter((record) => (record.corrections?.length ?? 0) > 0 && include(record.key))
    .map((record) => record.key);
}

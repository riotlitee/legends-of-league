import type { APIRoute } from "astro";
import { regionAbbr, teamName, tournamentShortName } from "../../lib/archive";
import { eraPayload } from "../../lib/eras";
import { bundleOf, dominance, history, rankingsPaths } from "../../lib/history";
import { withBase } from "../../lib/paths";

export const GET: APIRoute = () => {
  const editions = history.editions.map((entry) => {
    const bundle = bundleOf(entry.edition);
    const { edition } = bundle;
    return {
      id: edition.id,
      name: `${tournamentShortName(edition.tournament)} ${edition.year}`,
      fullName: edition.name,
      rankings: rankingsPaths.edition(bundle),
      teams: entry.teams.length,
    };
  });
  const payload = eraPayload(
    dominance,
    editions,
    (row) => ({
      name: teamName(row.team),
      region: regionAbbr(row.region),
    }),
    withBase("/teams/"),
  );
  return new Response(JSON.stringify(payload), { headers: { "Content-Type": "application/json" } });
};

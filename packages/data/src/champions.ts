/**
 * Champion meta: picks, bans, presence and win rates. Pure functions of loaded data.
 *
 * Champions are stored by name (they aren't entities yet). Picks come from the draft when the
 * game has one, otherwise from the player stats, which name every player's champion back to
 * 2011. Bans are only known for games with a draft (Leaguepedia's drafts start in 2017), so
 * bans and presence are counted over those games alone and are undefined where there are none.
 */
import type { Game } from "@lol/schema";
import type { TeamId } from "@lol/sim";
import type { EditionBundle } from "./load";
import type { Archive } from "./views";

/** One pick in one game. `player` and `role` are known when the game has player stats. */
export interface ChampionPick {
  champion: string;
  team: TeamId;
  won: boolean;
  player?: string;
  role?: string;
  kills?: number;
  deaths?: number;
  assists?: number;
}

export interface GameChampions {
  game: Game;
  /** The game's patch, or the series' patch when only that is recorded. */
  patch?: string;
  picks: ChampionPick[];
  /** Bans, in draft order, when the game has a draft; undefined when it has none. */
  bans?: { champion: string; team: TeamId }[];
}

export interface ChampionStats {
  champion: string;
  picks: number;
  wins: number;
  /** Bans in games with a draft. */
  bans: number;
  /** Games with a draft in which the champion was picked or banned. */
  contested: number;
}

export interface ChampionTable {
  /** Games counted. Pick rates divide by this. */
  games: number;
  /** Games with a recorded draft: the denominator for bans and presence. */
  draftGames: number;
  /** Most picked first, then most banned, then by name. */
  champions: ChampionStats[];
}

export interface PatchTable extends ChampionTable {
  patch: string;
}

export interface EditionChampions extends ChampionTable {
  bundle: EditionBundle;
  /** One table per known patch, oldest patch first. */
  patches: PatchTable[];
  /** Games without a recorded patch, which no patch table counts. */
  unknownPatchGames: number;
}

/** A URL-safe slug from a champion name: "Kai'Sa" → "kaisa", "Nunu & Willump" → "nunu-willump". */
export function championSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Share of draft games in which the champion was picked or banned; undefined without drafts. */
export function presence(stats: ChampionStats, table: Pick<ChampionTable, "draftGames">) {
  return table.draftGames > 0 ? stats.contested / table.draftGames : undefined;
}

const gamesCache = new WeakMap<EditionBundle, GameChampions[]>();

/** Every game's picks and bans, in schedule order of the games file. */
export function gameChampions(bundle: EditionBundle): GameChampions[] {
  const cached = gamesCache.get(bundle);
  if (cached) return cached;
  const seriesPatch = new Map(bundle.series.map((s) => [s.id, s.patch ?? undefined]));
  const statsByGame = new Map<string, EditionBundle["playerStats"]>();
  for (const row of bundle.playerStats)
    statsByGame.set(row.game, [...(statsByGame.get(row.game) ?? []), row]);
  const games = bundle.games.map((game): GameChampions => {
    const stats = statsByGame.get(game.id) ?? [];
    const statPick = (row: (typeof stats)[number]): ChampionPick => ({
      champion: row.champion,
      team: row.team,
      won: game.winner === row.team,
      player: row.player,
      role: row.role,
      kills: row.kills,
      deaths: row.deaths,
      assists: row.assists,
    });
    const patch = game.patch ?? seriesPatch.get(game.series);
    const base = { game, ...(patch ? { patch } : {}) };
    const { draft } = game;
    if (!draft) return { ...base, picks: stats.map(statPick) };
    const sides = [
      [draft.blue, game.blue],
      [draft.red, game.red],
    ] as const;
    const picks = sides.flatMap(([side, team]) =>
      side.picks.map((champion): ChampionPick => {
        const row = stats.find((r) => r.team === team && r.champion === champion);
        return row ? statPick(row) : { champion, team, won: game.winner === team };
      }),
    );
    const bans = sides.flatMap(([side, team]) =>
      side.bans.flatMap((champion) => (champion ? [{ champion, team }] : [])),
    );
    return { ...base, picks, bans };
  });
  gamesCache.set(bundle, games);
  return games;
}

/** Picks, bans and presence of every champion picked or banned in `games`. */
export function championTable(games: readonly GameChampions[]): ChampionTable {
  const rows = new Map<string, ChampionStats>();
  const row = (champion: string) => {
    let found = rows.get(champion);
    if (!found) {
      found = { champion, picks: 0, wins: 0, bans: 0, contested: 0 };
      rows.set(champion, found);
    }
    return found;
  };
  let draftGames = 0;
  for (const { picks, bans } of games) {
    for (const pick of picks) {
      const stats = row(pick.champion);
      stats.picks++;
      if (pick.won) stats.wins++;
    }
    if (!bans) continue;
    draftGames++;
    for (const ban of bans) row(ban.champion).bans++;
    // A champion counts once per game, however many times it was picked or banned.
    for (const champion of new Set([...picks, ...bans].map((p) => p.champion)))
      row(champion).contested++;
  }
  return {
    games: games.length,
    draftGames,
    champions: [...rows.values()].sort(
      (a, b) => b.picks - a.picks || b.bans - a.bans || a.champion.localeCompare(b.champion),
    ),
  };
}

/** Compares patch versions numerically: "14.9" before "14.18". */
export function comparePatches(a: string, b: string): number {
  const pa = a.split(".").map((part) => Number.parseInt(part, 10));
  const pb = b.split(".").map((part) => Number.parseInt(part, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return a.localeCompare(b);
}

const editionCache = new WeakMap<EditionBundle, EditionChampions>();

/** An edition's champion meta, overall and per patch. */
export function editionChampions(bundle: EditionBundle): EditionChampions {
  const cached = editionCache.get(bundle);
  if (cached) return cached;
  const games = gameChampions(bundle);
  const byPatch = new Map<string, GameChampions[]>();
  for (const game of games)
    if (game.patch) byPatch.set(game.patch, [...(byPatch.get(game.patch) ?? []), game]);
  const result: EditionChampions = {
    bundle,
    ...championTable(games),
    patches: [...byPatch]
      .sort(([a], [b]) => comparePatches(a, b))
      .map(([patch, patchGames]) => ({ patch, ...championTable(patchGames) })),
    unknownPatchGames: games.filter((g) => !g.patch).length,
  };
  editionCache.set(bundle, result);
  return result;
}

/** A champion at one edition, with the edition's game counts for rates. */
export interface ChampionEdition {
  bundle: EditionBundle;
  games: number;
  draftGames: number;
  stats: ChampionStats;
}

export interface ChampionPlayer {
  player: string;
  /** The player's role on the champion, the most common one if several. */
  role: string;
  games: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
}

export interface ChampionSummary extends ChampionStats {
  slug: string;
  /** Draft games in the editions this champion was picked or banned at. */
  draftGames: number;
  /** Editions where it was picked or banned, oldest first. */
  editions: ChampionEdition[];
  /** The edition with its highest presence, if any edition had drafts. */
  peak?: { edition: ChampionEdition; presence: number };
  /** Most common role it was played in, if any pick has player stats. */
  role?: string;
  /** Every (edition, team, role) it was picked by, and (edition, team) it was banned by. */
  appearances: { bundle: EditionBundle; team: TeamId; role?: string }[];
}

export interface ChampionHistory extends ChampionSummary {
  /** Players who played it, most games first. */
  players: ChampionPlayer[];
}

const ROLE_ORDER = ["top", "jungle", "mid", "bot", "support"];

function mostCommon(counts: ReadonlyMap<string, number>): string | undefined {
  return [...counts].sort(
    ([a, ca], [b, cb]) => cb - ca || ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b),
  )[0]?.[0];
}

const historyCache = new WeakMap<Archive, Map<string, ChampionHistory>>();

function histories(archive: Archive): Map<string, ChampionHistory> {
  const cached = historyCache.get(archive);
  if (cached) return cached;
  interface Working {
    history: ChampionHistory;
    roles: Map<string, number>;
    players: Map<string, { line: ChampionPlayer; roles: Map<string, number> }>;
    appearances: Set<string>;
  }
  const working = new Map<string, Working>();
  const get = (champion: string): Working => {
    let found = working.get(champion);
    if (!found) {
      found = {
        history: {
          champion,
          slug: championSlug(champion),
          picks: 0,
          wins: 0,
          bans: 0,
          contested: 0,
          draftGames: 0,
          editions: [],
          appearances: [],
          players: [],
        },
        roles: new Map(),
        players: new Map(),
        appearances: new Set(),
      };
      working.set(champion, found);
    }
    return found;
  };
  const count = (counts: Map<string, number>, key: string) =>
    counts.set(key, (counts.get(key) ?? 0) + 1);
  const appear = (champion: string, bundle: EditionBundle, team: TeamId, role?: string) => {
    const w = get(champion);
    const key = `${bundle.edition.id}|${team}|${role ?? ""}`;
    if (w.appearances.has(key)) return;
    w.appearances.add(key);
    w.history.appearances.push({ bundle, team, ...(role ? { role } : {}) });
  };

  for (const bundle of archive.editions) {
    const table = editionChampions(bundle);
    for (const stats of table.champions) {
      const h = get(stats.champion).history;
      const edition = { bundle, games: table.games, draftGames: table.draftGames, stats };
      h.editions.push(edition);
      h.picks += stats.picks;
      h.wins += stats.wins;
      h.bans += stats.bans;
      h.contested += stats.contested;
      h.draftGames += table.draftGames;
      const share = presence(stats, table);
      if (share !== undefined && (!h.peak || share > h.peak.presence))
        h.peak = { edition, presence: share };
    }
    for (const { picks, bans } of gameChampions(bundle)) {
      for (const pick of picks) {
        appear(pick.champion, bundle, pick.team, pick.role);
        if (!pick.player || !pick.role) continue;
        const w = get(pick.champion);
        count(w.roles, pick.role);
        let player = w.players.get(pick.player);
        if (!player) {
          const line = { player: pick.player, role: pick.role, games: 0, wins: 0 };
          player = { line: { ...line, kills: 0, deaths: 0, assists: 0 }, roles: new Map() };
          w.players.set(pick.player, player);
        }
        const { line } = player;
        line.games++;
        if (pick.won) line.wins++;
        line.kills += pick.kills ?? 0;
        line.deaths += pick.deaths ?? 0;
        line.assists += pick.assists ?? 0;
        count(player.roles, pick.role);
      }
      for (const ban of bans ?? []) appear(ban.champion, bundle, ban.team);
    }
  }

  const byName = new Map<string, ChampionHistory>();
  const slugs = new Map<string, string>();
  for (const { history: h, roles, players } of working.values()) {
    const other = slugs.get(h.slug);
    if (other) throw new Error(`champions ${other} and ${h.champion} share the slug ${h.slug}`);
    slugs.set(h.slug, h.champion);
    const role = mostCommon(roles);
    if (role) h.role = role;
    h.players = [...players.values()]
      .map(({ line, roles: own }) => ({ ...line, role: mostCommon(own) ?? line.role }))
      .sort((a, b) => b.games - a.games || b.wins - a.wins || a.player.localeCompare(b.player));
    byName.set(h.champion, h);
  }
  historyCache.set(archive, byName);
  return byName;
}

/** Every champion picked or banned in the archive, by name. */
export function championIndex(archive: Archive): ChampionHistory[] {
  return [...histories(archive).values()].sort((a, b) => a.champion.localeCompare(b.champion));
}

/** One champion's international history, or undefined if it was never picked or banned. */
export function championHistory(archive: Archive, champion: string): ChampionHistory | undefined {
  return histories(archive).get(champion);
}

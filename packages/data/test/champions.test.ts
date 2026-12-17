import type { Game, PlayerGameStats } from "@lol/schema";
import { describe, expect, it } from "vitest";
import {
  type EditionBundle,
  championHistory,
  championIndex,
  championSlug,
  championTable,
  comparePatches,
  editionChampions,
  gameChampions,
  loadArchive,
  presence,
} from "../src";

const archive = loadArchive();
const edition = (id: string) => archive.editions.find((b) => b.edition.id === id)!;

function stat(game: string, team: string, champion: string): PlayerGameStats {
  return {
    game,
    team,
    player: `player:${champion.toLowerCase()}`,
    side: team === "team:a" ? "blue" : "red",
    role: "mid",
    champion,
    kills: 1,
    deaths: 1,
    assists: 1,
  } as PlayerGameStats;
}

/** A tiny edition: one game with a draft, one without (picks from the player stats only). */
function syntheticBundle(): EditionBundle {
  const game = (id: string, extra: Partial<Game>): Game => ({
    id,
    series: "ser:x",
    number: 1,
    blue: "team:a",
    red: "team:b",
    winner: "team:a",
    ...extra,
  });
  return {
    edition: { id: "ed:x" },
    series: [{ id: "ser:x", patch: "9.1" }],
    games: [
      game("game:drafted", {
        patch: "9.2",
        draft: {
          blue: { bans: ["Ahri", null], picks: ["Annie"] },
          red: { bans: ["Zed"], picks: ["Lux"] },
        },
      }),
      game("game:blind", { winner: "team:b" }),
    ],
    playerStats: [
      stat("game:drafted", "team:a", "Annie"),
      stat("game:drafted", "team:b", "Lux"),
      // Blind pick: both teams on the same champion.
      stat("game:blind", "team:a", "Annie"),
      stat("game:blind", "team:b", "Annie"),
    ],
  } as unknown as EditionBundle;
}

describe("champion slugs", () => {
  it("are URL-safe and drop apostrophes and periods", () => {
    expect(championSlug("Kai'Sa")).toBe("kaisa");
    expect(championSlug("Nunu & Willump")).toBe("nunu-willump");
    expect(championSlug("Dr. Mundo")).toBe("dr-mundo");
    expect(championSlug("Jarvan IV")).toBe("jarvan-iv");
    expect(championSlug("Kha'Zix")).toBe("khazix");
  });

  it("are unique across the archive", () => {
    const champions = championIndex(archive);
    expect(new Set(champions.map((c) => c.slug)).size).toBe(champions.length);
    for (const { slug } of champions) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe("champion tables", () => {
  it("count bans and presence only over games with a draft", () => {
    const bundle = syntheticBundle();
    const games = gameChampions(bundle);
    expect(games.map((g) => g.patch)).toEqual(["9.2", "9.1"]);
    expect(games[0]!.bans).toEqual([
      { champion: "Ahri", team: "team:a" },
      { champion: "Zed", team: "team:b" },
    ]);
    expect(games[1]!.bans).toBeUndefined();

    const table = championTable(games);
    expect(table).toMatchObject({ games: 2, draftGames: 1 });
    const row = (name: string) => table.champions.find((c) => c.champion === name)!;
    // Annie: picked in both games, won the drafted one; in the blind game one side won.
    expect(row("Annie")).toEqual({ champion: "Annie", picks: 3, wins: 2, bans: 0, contested: 1 });
    expect(row("Ahri")).toEqual({ champion: "Ahri", picks: 0, wins: 0, bans: 1, contested: 1 });
    expect(presence(row("Annie"), table)).toBe(1);
    expect(table.champions[0]!.champion).toBe("Annie");
  });

  it("have no presence without drafts", () => {
    const table = championTable(gameChampions(syntheticBundle()).slice(1));
    expect(table.draftGames).toBe(0);
    expect(presence(table.champions[0]!, table)).toBeUndefined();
  });

  it("sort patches numerically", () => {
    expect(["14.18", "14.9", "4.10", "14.18b"].sort(comparePatches)).toEqual([
      "4.10",
      "14.9",
      "14.18",
      "14.18b",
    ]);
  });
});

describe("edition champions", () => {
  it("add up for every edition", () => {
    for (const bundle of archive.editions) {
      const meta = editionChampions(bundle);
      const picks = meta.champions.reduce((sum, c) => sum + c.picks, 0);
      const wins = meta.champions.reduce((sum, c) => sum + c.wins, 0);
      expect(picks, bundle.edition.id).toBe(gameChampions(bundle).flatMap((g) => g.picks).length);
      // Every game has one winner with five picks.
      expect(wins * 2, bundle.edition.id).toBe(picks);
      for (const c of meta.champions) {
        expect(c.contested).toBeLessThanOrEqual(meta.draftGames);
        expect(c.wins).toBeLessThanOrEqual(c.picks);
      }
      expect(meta.patches.reduce((sum, p) => sum + p.games, 0) + meta.unknownPatchGames).toBe(
        meta.games,
      );
    }
  });

  it("know Worlds 2024's most picked and most contested champions", () => {
    const meta = editionChampions(edition("ed:worlds-2024"));
    expect(meta).toMatchObject({ games: 106, draftGames: 106 });
    expect(meta.champions[0]).toMatchObject({ champion: "Rell", picks: 54 });
    const yone = meta.champions.find((c) => c.champion === "Yone")!;
    expect(yone).toMatchObject({ picks: 36, bans: 63, contested: 99 });
    expect(meta.patches.map((p) => p.patch)).toEqual(["14.18"]);
  });

  it("have picks but no bans before drafts were recorded", () => {
    const meta = editionChampions(edition("ed:worlds-2014"));
    expect(meta.games).toBeGreaterThan(0);
    expect(meta.draftGames).toBe(0);
    expect(meta.champions.every((c) => c.bans === 0 && c.contested === 0)).toBe(true);
    expect(meta.champions.reduce((sum, c) => sum + c.picks, 0)).toBe(meta.games * 10);
  });

  it("fall back to the series patch", () => {
    const worlds2013 = edition("ed:worlds-2013");
    expect(worlds2013.games.every((g) => !g.patch)).toBe(true);
    expect(editionChampions(worlds2013).unknownPatchGames).toBe(0);
    expect(editionChampions(edition("ed:worlds-2011")).patches).toEqual([]);
  });
});

describe("champion history", () => {
  it("adds up its editions and players", () => {
    for (const summary of championIndex(archive)) {
      const history = championHistory(archive, summary.champion)!;
      expect(history.picks).toBe(history.editions.reduce((sum, e) => sum + e.stats.picks, 0));
      expect(history.bans).toBe(history.editions.reduce((sum, e) => sum + e.stats.bans, 0));
      expect(history.players.reduce((sum, p) => sum + p.games, 0)).toBe(history.picks);
      if (history.peak) expect(history.peak.presence).toBeLessThanOrEqual(1);
    }
  });

  it("lists who played a champion", () => {
    const azir = championHistory(archive, "Azir")!;
    expect(azir.role).toBe("mid");
    expect(azir.players.find((p) => p.player === "player:faker")?.games).toBeGreaterThan(0);
    expect(championHistory(archive, "Not A Champion")).toBeUndefined();
  });
});

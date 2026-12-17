import { describe, expect, it } from "vitest";
import { EloBook, eloModel, eloWinProbability, ratingsBefore, type RatedGame } from "../src/model";

const game = (
  date: string,
  a: string,
  b: string,
  winner: string,
  regions = ["lck", "lpl"],
): RatedGame => ({
  date,
  teams: [a, b],
  winner,
  regions: regions as [string, string],
});

describe("Elo", () => {
  it("uses the standard logistic curve", () => {
    expect(eloWinProbability(1500, 1500)).toBe(0.5);
    expect(eloWinProbability(1900, 1500)).toBeCloseTo(10 / 11, 12);
    expect(eloWinProbability(1400, 1600) + eloWinProbability(1600, 1400)).toBeCloseTo(1, 12);
    expect(eloModel(new Map([["a", 1700]])).pGame("a", "unrated")).toBeCloseTo(
      eloWinProbability(1700, 1500),
    );
  });

  it("is zero-sum and rewards the winner", () => {
    const book = new EloBook();
    book.record(game("2024-01-01", "a", "b", "a"));
    expect(book.rating("a")).toBeGreaterThan(1500);
    expect(book.rating("a") + book.rating("b")).toBeCloseTo(3000, 9);
  });

  it("starts unseen teams at their region's mean", () => {
    const book = new EloBook();
    for (let i = 0; i < 5; i++) book.record(game(`2024-01-0${i + 1}`, "lck1", "lpl1", "lck1"));
    book.record(game("2024-01-10", "lck2", "lpl2", "lck2"));
    // lck2 entered at the (raised) LCK mean, so beating a team at the (lowered) LPL mean
    // earned it less than a 1500-vs-1500 win would have.
    expect(book.rating("lck2") - book.regionMean("lpl")).toBeGreaterThan(0);
    expect(book.rating("lck2")).toBeGreaterThan(1500 + 16);
  });

  it("regresses towards the region mean after a long break", () => {
    const book = new EloBook({ initial: 1500, k: 32, carryover: 0.5, breakDays: 60 });
    for (let i = 0; i < 9; i++) book.record(game(`2024-01-0${i + 1}`, "a", "b", "a", ["x", "x"]));
    const before = book.rating("a");
    book.record(game("2024-06-01", "a", "b", "b", ["x", "x"]));
    const mean = 1500;
    // Halved distance to the mean, then lost a game.
    expect(book.rating("a")).toBeLessThan(mean + (before - mean) * 0.5);
  });

  it("only uses games before the cutoff", () => {
    const games = [game("2024-05-01", "a", "b", "a"), game("2024-10-01", "a", "b", "b")];
    expect(ratingsBefore(games, "2024-10-01").rating("a")).toBeGreaterThan(1500);
    expect(ratingsBefore(games, "2024-05-01").ratings.size).toBe(0);
  });

  it("previews the rating a team carries into its next game", () => {
    const book = new EloBook({ initial: 1500, k: 32, carryover: 0.5, breakDays: 60 });
    for (let i = 0; i < 9; i++) book.record(game(`2024-01-0${i + 1}`, "a", "b", "a", ["x", "y"]));
    const soon = Date.parse("2024-02-01");
    const later = Date.parse("2024-06-01");
    expect(book.ratingAt("a", "x", soon)).toBe(book.rating("a"));
    // Unseen teams start at their region's mean, and nothing is recorded by previewing.
    expect(book.ratingAt("c", "x", later)).toBe(book.regionMean("x"));
    expect(book.ratings.has("c")).toBe(false);
    // After a break, the preview is the regressed rating the next game starts from: the one
    // `record` uses for the pre-game probability.
    const preview = [book.ratingAt("a", "x", later), book.ratingAt("b", "y", later)] as const;
    const expected = book.record(game("2024-06-01", "a", "b", "b", ["x", "y"]));
    expect(expected).toBe(eloWinProbability(preview[0], preview[1]));
  });

  it("previews a region change with the team counted in its new region", () => {
    const book = new EloBook({ initial: 1500, k: 32, carryover: 0.5, breakDays: 60 });
    for (let i = 0; i < 5; i++) book.record(game(`2024-01-0${i + 1}`, "a", "b", "a", ["x", "y"]));
    book.record(game("2024-01-08", "c", "d", "c", ["z", "y"]));
    const [a, c] = [book.rating("a"), book.rating("c")];
    // Moving from x to z, "a" regresses towards the mean of z's teams with itself among them,
    // as `record` does once it has moved the team.
    const mean = (a + c) / 2;
    const preview = book.ratingAt("a", "z", Date.parse("2024-06-01"));
    expect(preview).toBeCloseTo(mean + (a - mean) * 0.5, 9);
    const d = book.ratingAt("d", "y", Date.parse("2024-06-01"));
    expect(book.record(game("2024-06-01", "a", "d", "a", ["z", "y"]))).toBe(
      eloWinProbability(preview, d),
    );
  });
});

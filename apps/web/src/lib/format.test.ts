import { describe, expect, it } from "vitest";
import { finalScore, percent } from "./format";

describe("percent", () => {
  it.each([
    [1, 3, 0, "33%"],
    [2, 3, 0, "67%"],
    [2, 3, 1, "66.7%"],
    [5, 5, 0, "100%"],
    [0, 0, 1, "—"],
  ])("percent(%i, %i, %i) is %s", (part, whole, digits, expected) => {
    expect(percent(part, whole, digits)).toBe(expected);
  });
});

describe("finalScore", () => {
  it("puts the winner's games first", () => {
    expect(finalScore([1, 3])).toBe("3–1");
    expect(finalScore([3, 2])).toBe("3–2");
  });
});

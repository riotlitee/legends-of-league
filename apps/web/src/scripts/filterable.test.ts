import { describe, expect, it } from "vitest";
import { fold, matches, parseAppearances } from "./filterable";

const faker = parseAppearances("worlds:2013:lck:mid msi:2015:lck:mid worlds:2023:lck:mid");
const rookie = parseAppearances("worlds:2014:lck:mid worlds:2018:lpl:mid");
const text = fold("Faker Lee Sang-hyeok 이상혁 SK Telecom T1 T1");

describe("list filters", () => {
  it("parses appearance tokens, with or without a role", () => {
    expect(parseAppearances("msi:2015:lck:mid  worlds:2024:lec")).toEqual([
      { tournament: "msi", year: 2015, region: "lck", role: "mid" },
      { tournament: "worlds", year: 2024, region: "lec", role: "" },
    ]);
  });

  it("searches words anywhere in the text, ignoring case and accents", () => {
    expect(fold("Kiin Ki-ín")).toBe("kiin ki-in");
    expect(matches({ q: "sang-hyeok FAKER" }, text, faker)).toBe(true);
    expect(matches({ q: "faker caps" }, text, faker)).toBe(false);
    expect(matches({}, text, faker)).toBe(true);
  });

  it("needs one appearance that meets every filter", () => {
    expect(matches({ region: "lpl" }, text, rookie)).toBe(true);
    // LPL, and the 2014 Worlds, but not both at once.
    expect(matches({ region: "lpl", from: "2014", to: "2014" }, text, rookie)).toBe(false);
    expect(matches({ tournament: "msi", role: "mid", region: "lck" }, text, faker)).toBe(true);
    expect(matches({ tournament: "msi", role: "top" }, text, faker)).toBe(false);
  });

  it("filters by an inclusive year range in either order", () => {
    expect(matches({ from: "2015", to: "2015" }, text, faker)).toBe(true);
    expect(matches({ from: "2016", to: "2022" }, text, faker)).toBe(false);
    expect(matches({ from: "2022", to: "2016" }, text, faker)).toBe(false);
    expect(matches({ from: "2023", to: "2013" }, text, faker)).toBe(true);
    expect(matches({ from: "2024" }, text, faker)).toBe(false);
    expect(matches({ to: "2013" }, text, faker)).toBe(true);
  });
});

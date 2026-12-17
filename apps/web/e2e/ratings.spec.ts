import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the stats page links the Elo analysis pages", async ({ page }) => {
  await page.goto("/stats/");
  await page.getByRole("link", { name: "power rankings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Power rankings" })).toBeVisible();
  await page.goto("/stats/");
  await page.getByRole("link", { name: "upsets" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Upsets" })).toBeVisible();
});

test("power rankings chart teams can be added and removed, with a readout", async ({ page }) => {
  await page.goto("/stats/rankings/");
  await expect(page.getByRole("note")).toContainText("Elo estimates from international games only");
  const chart = page.getByRole("img", { name: /Elo rating after each international event/ });
  await chart.scrollIntoViewIfNeeded();
  const chips = page.getByRole("list", { name: "Teams on the chart" }).getByRole("listitem");
  await expect(chips).toHaveCount(5);

  // The chart hydrates once it scrolls into view; remove a team until it responds.
  const first = (await chips.first().innerText()).replace("×", "").trim();
  await expect(async () => {
    await page.getByRole("button", { name: `Remove ${first}` }).click({ timeout: 500 });
    await expect(chips).toHaveCount(4, { timeout: 500 });
  }).toPass();
  const picker = page.getByRole("combobox", { name: "Add a team" });
  await picker.selectOption({ label: first });
  await expect(chips).toHaveCount(5);
  await expect(picker).toBeDisabled();

  const readout = page.getByTestId("rating-readout");
  const box = await chart.boundingBox();
  if (!box) throw new Error("chart not laid out");
  await chart.hover({ position: { x: box.width * 0.9, y: box.height / 2 } });
  await expect(readout).toContainText(/^After /);

  await page.getByText("Show the numbers").click();
  const table = page.getByRole("table", {
    name: /Elo after each event for the teams on the chart/,
  });
  await expect(table.locator("tbody tr").first()).toBeVisible();
});

test("each event has a full power ranking", async ({ page }) => {
  await page.goto("/stats/rankings/");
  await page.getByRole("link", { name: "2024 World Championship" }).click();
  const table = page.getByRole("table", { name: /Elo going into and coming out of/ });
  await expect(table.locator("tbody tr")).toHaveCount(20);
  await expect(page.getByRole("link", { name: /Previous: / })).toBeVisible();
});

test("upsets list the least likely results and a calibration table", async ({ page }) => {
  await page.goto("/stats/upsets/");
  const biggest = page.getByRole("table", { name: /Biggest upsets by the winner's/ });
  await expect(biggest.locator("tbody tr")).toHaveCount(25);
  const chances = (await biggest.locator("tbody td.font-semibold").allInnerTexts()).map(parseFloat);
  expect(chances).toEqual([...chances].sort((a, b) => a - b));
  expect(chances.every((chance) => chance < 50)).toBe(true);

  const calibration = page.getByRole("table", { name: /predicted and actual series wins/ });
  await expect(calibration.locator("tbody tr").first()).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Elo pages accessibility (${scheme})`, () => {
    for (const path of ["/stats/rankings/", "/stats/rankings/worlds/2024/", "/stats/upsets/"]) {
      test(path, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
      });
    }
  });
}

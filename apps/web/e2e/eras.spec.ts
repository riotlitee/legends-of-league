import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";

const comparison = (page: Page) => page.getByRole("table", { name: / compared with / });

test("the stats page links the cross-era page", async ({ page }) => {
  await page.goto("/stats/");
  await page.getByRole("link", { name: "dominance across eras" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Dominance across eras" }),
  ).toBeVisible();
  await expect(page.getByRole("note")).toContainText("aren't directly comparable");
});

test("the leaderboard ranks runs by win chance against the field", async ({ page }) => {
  await page.goto("/stats/eras/");
  const leaders = page.getByRole("table", { name: /most dominant runs by win chance/ });
  await expect(leaders.locator("tbody tr")).toHaveCount(25);
  const chances = (await leaders.locator("tbody td.font-semibold").allInnerTexts()).map(parseFloat);
  expect(chances).toEqual([...chances].sort((a, b) => b - a));
  // SK Telecom T1's 15–1 run at Worlds 2015 is among the very top.
  const top = await leaders
    .locator("tbody tr")
    .evaluateAll((rows) => rows.slice(0, 5).map((row) => row.textContent ?? ""));
  expect(top.some((text) => text.includes("SK Telecom T1") && text.includes("Worlds 2015"))).toBe(
    true,
  );
  await expect(page.getByRole("table", { name: /biggest leads of the top-rated/ })).toBeVisible();
});

test("two runs compare side by side, with a labelled speculative head-to-head", async ({
  page,
}) => {
  await page.goto("/stats/eras/#compare");
  const first = page.getByRole("combobox", { name: "First team" });
  const second = page.getByRole("combobox", { name: "Second team" });
  await expect(first).toHaveValue("worlds-2015/sk-telecom-t1");
  await expect(second).toHaveValue("worlds-2024/t1");
  const table = comparison(page);
  await expect(table).toContainText("15–1 (94%)");
  await expect(
    table.getByRole("row", { name: /Win chance against the event's average/ }),
  ).toBeVisible();

  const speculative = page.getByRole("region", { name: /Speculative/ });
  await expect(speculative).toContainText("never played");
  await expect(speculative).toContainText("not a historical result");
  const odds = page.getByTestId("speculative-odds");
  await expect(odds).toContainText(/would beat .* in \d+% of best-of-5 series/);

  // Picking another run updates the table, the odds and the address.
  await second.selectOption("msi-2023/jd-gaming");
  await expect(table).toContainText("12–3 (80%)");
  await expect(odds).toContainText("JD Gaming, MSI 2023");
  await expect(page).toHaveURL(/[?&]b=msi-2023%2Fjd-gaming/);

  // The same run twice has no head-to-head.
  await second.selectOption("worlds-2015/sk-telecom-t1");
  await expect(speculative).toContainText("Pick two different teams");
});

test("the archive's first event has no field-relative measures", async ({ page }) => {
  await page.goto("/stats/eras/?a=worlds-2011/fnatic#compare");
  await expect(page.getByRole("combobox", { name: "First team" })).toHaveValue(
    "worlds-2011/fnatic",
  );
  await expect(page.getByText(/is the archive's first event/)).toBeVisible();
  await expect(page.getByRole("region", { name: /Speculative/ })).toContainText("No head-to-head");
});

test("an event's power ranking links its champion's run into the comparison", async ({ page }) => {
  await page.goto("/stats/rankings/worlds/2015/");
  await page.getByRole("link", { name: "Compare its run across eras" }).click();
  await expect(page.getByRole("combobox", { name: "First team" })).toHaveValue(
    "worlds-2015/sk-telecom-t1",
  );
  await expect(comparison(page)).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`cross-era page accessibility (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/stats/eras/#compare");
    await expect(comparison(page)).toBeVisible();
    await expect(page.getByTestId("speculative-odds")).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
  });
}

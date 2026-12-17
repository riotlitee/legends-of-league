import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("browses from an edition to its picks and bans and on to a champion", async ({ page }) => {
  await page.goto("/tournaments/worlds/2024/");
  await page.getByRole("link", { name: "Picks and bans" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Picks and bans");
  const table = page.getByRole("table", { name: /Champion picks and bans at the 2024 World/ });
  // Most contested first: Yone was picked or banned in 99 of 106 games.
  await expect(table.locator("tbody tr").first()).toContainText("Yone");
  await expect(table.locator("tbody tr").first()).toContainText("93.4%");

  await table.getByRole("link", { name: "Kai'Sa" }).click();
  await expect(page).toHaveURL(/\/champions\/kaisa\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kai'Sa");
  await expect(page.getByRole("table", { name: "Kai'Sa by edition" })).toContainText("Worlds 2024");
});

test("editions before drafts show picks but no bans", async ({ page }) => {
  await page.goto("/tournaments/worlds/2014/champions/");
  await expect(page.getByText(/no drafts for this edition/)).toBeVisible();
  const table = page.getByRole("table", { name: /Champion picks and bans at the 2014/ });
  await expect(table.getByRole("columnheader", { name: "Picks" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Bans|Presence/ })).toHaveCount(0);

  await page.goto("/champions/ahri/");
  const row = page.getByRole("row", { name: /Worlds 2014/ });
  await expect(row.getByRole("cell").nth(1)).toHaveText("—");
});

test("champions filter by event and role, and link from players", async ({ page }) => {
  await page.goto("/champions/?tournament=first-stand");
  const filters = page.getByRole("search", { name: "Filter champions" });
  await expect(filters.getByText(/^\d+ of \d+ champions$/)).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Ambessa" })).toBeVisible();

  await page.goto("/champions/");
  await filters.getByLabel("Search", { exact: true }).fill("kaisa");
  await expect(page.locator("#champions-table tbody tr:visible")).toHaveCount(1);
  await expect(page.getByRole("rowheader", { name: "Kai'Sa" })).toBeVisible();

  await page.goto("/players/faker/");
  await page.getByRole("link", { name: "Azir", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Azir");
  await expect(page.getByRole("rowheader", { name: "Faker", exact: true })).toBeVisible();
});

const auditedPages = [
  "/champions/",
  "/champions/kaisa/",
  "/tournaments/worlds/2024/champions/",
  "/tournaments/worlds/2014/champions/",
];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`champion pages accessibility (${scheme})`, () => {
    test.describe.configure({ timeout: 90_000 });
    for (const path of auditedPages) {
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

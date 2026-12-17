import { expect, test } from "@playwright/test";

test("players filter by appearance, and the URL keeps the filters", async ({ page }) => {
  await page.goto("/players/");
  const filters = page.getByRole("search", { name: "Filter players" });
  const faker = page.getByRole("rowheader", { name: "Faker", exact: true });
  await expect(filters).toBeVisible();
  const total = await page.locator("#players-table tbody tr").count();
  await expect(filters.getByText(`${total.toLocaleString("en")} players`)).toBeVisible();

  await filters.getByLabel("Search", { exact: true }).fill("sang-hyeok");
  await expect(faker).toBeVisible();
  await expect(page).toHaveURL(/\?q=sang-hyeok$/);

  await filters.getByLabel("Search", { exact: true }).fill("");
  await filters.getByLabel("Role", { exact: true }).selectOption("mid");
  await filters.getByLabel("Region at the time", { exact: true }).selectOption("lck");
  await filters.getByLabel("Tournament", { exact: true }).selectOption("msi");
  await expect(faker).toBeVisible();
  // T1 went to no MSI in 2018.
  await filters.getByLabel("From year", { exact: true }).selectOption("2018");
  await filters.getByLabel("To year", { exact: true }).selectOption("2018");
  await expect(faker).toBeHidden();
  await expect(filters.getByText(/^\d+ of [\d,]+ players$/)).toBeVisible();

  await page.reload();
  await expect(filters.getByLabel("Tournament", { exact: true })).toHaveValue("msi");
  await expect(filters.getByLabel("From year", { exact: true })).toHaveValue("2018");
  await expect(faker).toBeHidden();

  await filters.getByRole("button", { name: "Clear filters" }).click();
  await expect(faker).toBeVisible();
  await expect(page.locator("#players-table tbody tr:visible")).toHaveCount(total);
  expect(new URL(page.url()).search).toBe("");
});

test("teams filter by the region they represented at a tournament", async ({ page }) => {
  await page.goto("/teams/?region=lck&tournament=first-stand");
  await expect(page.getByRole("rowheader", { name: /Hanwha Life Esports/ })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /^T1/ })).toBeHidden();
  // A value the page doesn't offer is ignored rather than hiding everything.
  await page.goto("/teams/?region=nowhere");
  await expect(
    page
      .getByRole("search", { name: "Filter teams" })
      .getByLabel("Region at the time", { exact: true }),
  ).toHaveValue("");
  await expect(page.getByRole("rowheader", { name: /^T1/ })).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the whole list shows and the filters stay hidden", async ({ page }) => {
    await page.goto("/players/?role=top");
    await expect(page.getByRole("search", { name: "Filter players" })).toBeHidden();
    await expect(page.getByRole("rowheader", { name: "Faker", exact: true })).toBeVisible();
  });
});

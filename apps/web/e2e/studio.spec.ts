import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const champion = (page: import("@playwright/test").Page) => page.getByTestId("simulated-champion");

test("picks reshape the bracket and the scenario survives a reload", async ({ page }) => {
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(page.getByRole("note")).toContainText("Simulated");
  const before = await champion(page).textContent();

  const knockout = page.getByRole("region", { name: "Knockout Stage" });
  const final = knockout.getByRole("group").last();
  await final.getByRole("button", { name: new RegExp(`pick (?!${before} to win)`) }).click();
  await expect(champion(page)).not.toHaveText(before!);
  await expect(page.getByText("1 pick applied")).toBeVisible();
  const after = await champion(page).textContent();

  await expect(page).toHaveURL(/#s=/);
  await page.reload();
  await expect(champion(page)).toHaveText(after!);
});

test("10,000 simulations run in a worker without blocking the page", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(champion(page)).toBeVisible();
  await page.getByRole("combobox", { name: /^Simulations/ }).selectOption("10000");

  // Record the longest gap between animation frames.
  await page.evaluate(() => {
    const w = window as unknown as { maxGap: number };
    w.maxGap = 0;
    let last = performance.now();
    const tick = (now: number) => {
      w.maxGap = Math.max(w.maxGap, now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByRole("button", { name: "Run this scenario" }).click();
  const progress = page.getByTestId("progress");
  // Measure only while the batch runs (an idle headless page can skip frames on its own).
  await expect(progress).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { maxGap: number }).maxGap = 0;
  });
  const table = page.getByRole("table", { name: /This scenario, 10,000 simulations/ });
  const seen = new Set<string>();
  while (!(await table.isVisible())) {
    const text = await progress.textContent({ timeout: 500 }).catch(() => null);
    if (text) seen.add(text);
    await page.waitForTimeout(100);
  }
  expect(seen.size).toBeGreaterThan(1);
  const maxGap = await page.evaluate(() => (window as unknown as { maxGap: number }).maxGap);
  expect(maxGap).toBeLessThan(250);
});

test("scenarios export to a file and import back", async ({ page }) => {
  await page.goto("/simulate/#ed=msi-2024");
  await page.getByLabel("Seed").fill("export-test");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const file = await (await download).path();
  const exported = JSON.parse(await readFile(file, "utf8"));
  expect(exported).toMatchObject({ edition: "msi-2024", seed: "export-test" });

  await page.getByLabel("Edition").selectOption("worlds-2024");
  await expect(page.getByLabel("Seed")).toHaveValue("1");
  await page.getByLabel("Import scenario file").setInputFiles(file);
  await expect(page.getByLabel("Edition")).toHaveValue("msi-2024");
  await expect(page.getByLabel("Seed")).toHaveValue("export-test");

  // The same file again, after the scenario changed: the input must not still hold it.
  expect(await page.getByLabel("Import scenario file").inputValue()).toBe("");
  await page.getByLabel("Seed").fill("changed");
  await page.getByLabel("Seed").press("Enter");
  await page.getByLabel("Import scenario file").setInputFiles(file);
  await expect(page.getByLabel("Seed")).toHaveValue("export-test");
});

test("edition pages open the Studio on that edition", async ({ page }) => {
  await page.goto("/tournaments/msi/2024/");
  await page.getByRole("link", { name: "Simulate this edition" }).click();
  await expect(page.getByLabel("Edition")).toHaveValue("msi-2024");
  await expect(champion(page)).toBeVisible();
});

test("the Studio is accessible", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(champion(page)).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
});

test("scenarios can be saved in the browser and opened again", async ({ page }) => {
  await page.goto("/simulate/#ed=msi-2024");
  const seed = page.getByRole("textbox", { name: /^Seed/ });
  await seed.fill("saved-seed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();

  await page.getByLabel("Edition").selectOption("worlds-2024");
  await page.reload();
  await page.getByText("Saved in this browser (1)").click();
  await page
    .getByRole("button", { name: /^2024 Mid-Season Invitational .* seed saved-seed$/ })
    .click();
  await expect(page.getByLabel("Edition")).toHaveValue("msi-2024");
  await expect(seed).toHaveValue("saved-seed");

  await page.getByRole("button", { name: /^Remove/ }).click();
  await expect(page.getByText(/Saved in this browser \(/)).toHaveCount(0);
});

const scenarioInUrl = (page: import("@playwright/test").Page) => {
  const encoded = new URL(page.url()).hash.replace(/^#s=/, "");
  const json = Buffer.from(encoded.replaceAll("-", "+").replaceAll("_", "/"), "base64");
  return JSON.parse(json.toString("utf8"));
};

test("a seed can be cleared and retyped", async ({ page }) => {
  await page.goto("/simulate/#ed=msi-2024");
  await expect(champion(page)).toBeVisible();
  const seed = page.getByLabel("Seed");
  await seed.click();
  await seed.press("End");
  await seed.press("Backspace");
  await expect(seed).toHaveValue("");
  await seed.pressSequentially("abc");
  await expect(seed).toHaveValue("abc");
  await expect.poll(() => scenarioInUrl(page).seed).toBe("abc");

  // Left empty, the field goes back to the scenario's seed.
  await seed.fill("");
  await seed.blur();
  await expect(seed).toHaveValue("abc");
});

test("a cleared rating goes back to the pre-event rating", async ({ page }) => {
  await page.goto("/simulate/#ed=msi-2024");
  const ratings = page.getByRole("region", { name: "Ratings" });
  const rating = ratings.getByRole("spinbutton").first();
  const preEvent = await rating.inputValue();
  expect(Number(preEvent)).toBeGreaterThan(0);

  await rating.fill("2500");
  await expect(ratings.getByRole("button", { name: "Reset ratings" })).toBeVisible();
  await expect.poll(() => Object.values(scenarioInUrl(page).ratings)).toEqual([2500]);

  await rating.fill("");
  await expect(rating).toHaveValue("");
  await rating.blur();
  await expect(rating).toHaveValue(preEvent);
  await expect(ratings.getByRole("button", { name: "Reset ratings" })).toHaveCount(0);
  await expect.poll(() => scenarioInUrl(page).ratings).toEqual({});
});

test("switching edition never shows the previous edition's data", async ({ page }) => {
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(champion(page)).toBeVisible();
  // Record the stage heading after every change to the page.
  await page.evaluate(() => {
    const w = window as unknown as { headings: (string | null)[] };
    w.headings = [];
    new MutationObserver(() => {
      const heading = document.getElementById("run")?.textContent ?? null;
      if (w.headings.at(-1) !== heading) w.headings.push(heading);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const file = test.info().outputPath("msi.json");
  await import("node:fs/promises").then(({ writeFile }) =>
    writeFile(
      file,
      JSON.stringify({
        v: 1,
        edition: "msi-2024",
        seed: "other",
        from: null,
        picks: {},
        ratings: {},
      }),
    ),
  );
  await page.getByLabel("Import scenario file").setInputFiles(file);
  await expect(page.getByRole("heading", { name: /Mid-Season Invitational/ })).toBeVisible();
  const headings = await page.evaluate(
    () => (window as unknown as { headings: string[] }).headings,
  );
  expect(headings).toEqual([null, "One simulated 2024 Mid-Season Invitational"]);
});

test("odds show each team's simulated placement distribution", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(champion(page)).toBeVisible();
  await page.getByRole("combobox", { name: /^Simulations/ }).selectOption("1000");
  await page.getByRole("button", { name: "Run this scenario" }).click();
  const table = page.getByRole("table", { name: /This scenario, 1,000 simulations/ });
  await expect(table).toBeVisible({ timeout: 60_000 });

  const sum = async (cells: import("@playwright/test").Locator) =>
    (await cells.allTextContents()).reduce((total, text) => total + (parseFloat(text) || 0), 0);

  // Every team has a miniature; picking one shows its places, adding up to every run.
  const sparks = table.getByTestId("place-spark");
  await expect(sparks).toHaveCount(20);
  await expect(sparks.first()).toHaveAttribute("aria-pressed", "true");
  const second = sparks.nth(1);
  const name = (await second.getAttribute("aria-label"))!.replace(
    /: show simulated placements$/,
    "",
  );
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
  const panel = page.getByRole("region", { name: "Simulated final places" });
  await expect(panel.getByLabel("Team")).toHaveValue(/^team:/);
  const chart = panel.getByRole("list", { name: `${name}: simulated final places` });
  await expect(chart.getByRole("listitem")).toHaveCount(9);
  await expect(chart.getByRole("listitem").first()).toContainText("1st");
  expect(await sum(chart.locator("li > span:last-child"))).toBeCloseTo(100, 0);

  // The readout gives the chance of a place or better, on keyboard focus as on hover.
  await chart.getByRole("listitem").last().focus();
  await expect(panel.getByTestId("placement-readout")).toHaveText(
    /^100\.0% chance of 19th–20th place or better$/,
  );

  // The table view has every team's places, each row adding up to every run.
  await page.getByText("Show every team's simulated places").click();
  const rows = page
    .getByRole("table", { name: /Simulated final places by team/ })
    .locator("tbody tr");
  await expect(rows).toHaveCount(20);
  for (const row of await rows.all()) expect(await sum(row.locator("td"))).toBeCloseTo(100, 0);

  const { violations } = await new AxeBuilder({ page })
    .include("section[aria-labelledby=odds]")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
});

test("shared group ties merge into one tier and keep their exact places", async ({ page }) => {
  await page.goto("/simulate/#ed=worlds-2019");
  const chart = page.getByTestId("placement-chart");
  await expect(chart.getByRole("listitem")).toHaveText([
    /^1st/,
    /^2nd/,
    /^3rd–4th/,
    /^5th–8th/,
    /^9th–16th.*\n?.*9th [\d.]+%/s,
    /^17th–20th/,
    /^21st–24th/,
  ]);
});

const axeViolations = async (page: import("@playwright/test").Page, selector: string) => {
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return violations.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`);
};

test("another format runs the same field and compares the odds", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/simulate/#ed=worlds-2016");
  await expect(champion(page)).toBeVisible();
  await expect(page.getByTestId("setup-banner")).toHaveCount(0);

  // Picks belong to the edition's own format, so another format clears them.
  const knockout = page.getByRole("region", { name: "Knockout Stage" });
  await knockout.getByRole("group").last().getByRole("button").first().click();
  await expect(page.getByText("1 pick applied")).toBeVisible();

  await page.getByText("Change the format or draws").click();
  const format = page.getByRole("combobox", { name: /^Format/ });
  await format.selectOption({ label: "Worlds 2024 format (from the Swiss Stage)" });
  await expect(page.getByText(/^Cleared picks/)).toBeVisible();
  await expect(page.getByText("0 picks applied")).toBeVisible();
  await expect(page.getByRole("note")).toContainText(
    "Setup changed: Worlds 2024 format, which this field never played",
  );
  await expect(page.getByTestId("run-format")).toContainText("entering at the Swiss Stage");
  await expect(page.getByText(/All 16 teams enter at the Swiss Stage/)).toBeVisible();
  await expect(page.getByLabel("Simulate from")).toBeDisabled();
  await expect(page.getByRole("region", { name: "Swiss Stage", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Group Stage", exact: true })).toHaveCount(0);
  expect(scenarioInUrl(page)).toMatchObject({ edition: "worlds-2016", format: "worlds-2024" });

  // Formats that can't take the field say why.
  await page.getByText(/^Formats that can't take these 16 teams/).click();
  await expect(page.getByText("Worlds 2017–2019: takes 24 teams")).toHaveCount(0);
  await expect(page.getByText(/^MSI 2024: takes 12 teams/)).toBeVisible();
  expect(await axeViolations(page, "section[aria-labelledby=setup]")).toEqual([]);

  // Odds: this format's, with the change from the edition's own, and no real places.
  await expect(page.getByText(/You changed the setup \(Worlds 2024 format\)/)).toBeVisible();
  await page.getByRole("combobox", { name: /^Simulations/ }).selectOption("1000");
  await page.getByRole("button", { name: "Run this scenario" }).click();
  const table = page.getByRole("table", { name: /This scenario, 1,000 simulations/ });
  await expect(table).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("odds-compared")).toContainText(
    "with the edition's own format and draws",
  );
  await expect(table.getByTestId("odds-change")).toHaveCount(32);
  await expect(table.getByRole("columnheader", { name: "Real place" })).toHaveCount(0);
  await expect(page.getByTestId("placement-chart")).not.toContainText("Real place");
  expect(await axeViolations(page, "section[aria-labelledby=odds]")).toEqual([]);

  // The link keeps the format; going back to the edition's own format removes it.
  await page.reload();
  await expect(page.getByTestId("run-format")).toBeVisible();
  await page
    .getByRole("combobox", { name: /^Format/ })
    .selectOption({ label: "This edition's own format" });
  await expect(page.getByTestId("run-format")).toHaveCount(0);
  await expect(page.getByTestId("setup-banner")).toHaveCount(0);
  await expect.poll(() => Object.keys(scenarioInUrl(page))).not.toContain("format");
});

test("a field can take another format's entry stages by its own seeding", async ({ page }) => {
  await page.goto("/simulate/#ed=worlds-2020");
  await page.getByText("Change the format or draws").click();
  await page
    .getByRole("combobox", { name: /^Format/ })
    .selectOption({ label: "Worlds 2023 format" });
  await page.getByText("Who enters where").click();
  const entries = page.getByRole("table", { name: /Where each team enters/ });
  await expect(entries.locator("tbody tr")).toHaveCount(22);
  // Every team that entered the 2020 group stage directly skips the 2023 play-in.
  const rows = await entries.locator("tbody tr").allTextContents();
  for (const row of rows.filter((text) => text.includes("Group Stage"))) {
    expect(row).toMatch(/Swiss Stage$/);
  }
  expect(rows.filter((text) => text.endsWith("Swiss Stage"))).toHaveLength(14);
  expect(await axeViolations(page, "section[aria-labelledby=setup]")).toEqual([]);
});

test("draw changes are simulated and compared with the format's own draws", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/simulate/#ed=worlds-2024");
  await expect(champion(page)).toBeVisible();
  await page.getByText("Change the format or draws").click();
  await page.getByLabel("Knockout draw").selectOption({ label: "Drawn at random" });
  await page.getByLabel("Keep teams from the same region apart").check();
  await expect(page.getByRole("note")).toContainText(
    "Setup changed: knockout drawn at random; regions kept apart",
  );
  await expect.poll(() => scenarioInUrl(page).draw).toEqual({ knockout: "random", regions: true });
  expect(await axeViolations(page, "section[aria-labelledby=setup]")).toEqual([]);

  await page.getByRole("combobox", { name: /^Simulations/ }).selectOption("1000");
  await page.getByRole("button", { name: "Run this scenario" }).click();
  const table = page.getByRole("table", { name: /This scenario, 1,000 simulations/ });
  await expect(table).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("odds-compared")).toContainText("with the format's own draws");
  await expect(table.getByTestId("odds-change")).toHaveCount(40);
  // Same format: the real places still mean something.
  await expect(table.getByRole("columnheader", { name: "Real place" })).toBeVisible();

  await page.getByLabel("Knockout draw").selectOption({ index: 0 });
  await page.getByLabel("Keep teams from the same region apart").uncheck();
  await expect(page.getByTestId("setup-banner")).toHaveCount(0);
  await expect.poll(() => Object.keys(scenarioInUrl(page))).not.toContain("draw");
});

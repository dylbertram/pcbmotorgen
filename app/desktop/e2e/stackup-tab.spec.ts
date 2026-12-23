import { expect, test, type Page } from "@playwright/test";
import { gotoDesignApp, selectDesignPanel, simulationDock } from "./helpers";

const stackupPanel = (page: Page) => page.getByRole("dialog", { name: "Stackup", exact: true });
const results = (page: Page) => simulationDock(page).getByRole("region", { name: "Backplane and housing", exact: true });
const housing = (page: Page) => stackupPanel(page).getByRole("combobox", { name: "Housing material", exact: true });

/** Display fixture: one saturated layer. The browser build has no solver. */
async function saturatedLayer(page: Page) {
  await page.route(/\/src\/lib\/ipc\/heightStackMock\.ts/, async (route) => {
    const response = await route.fetch();
    const state = { mu_initial: 2500, bsat_t: 0.45, mu_effective: 40, mu_incremental: 40, linear_peak_b_t: 1, linear_mean_b_t: 0.63,
      mean_b_t: 0.45, peak_b_t: 0.45, flux_overload: 1.4, required_thickness_m: null, mnzn_thickness_m: null };
    const analysis = { image_strength: 0.8, linear_image_strength: 0.99, inductance_factor: 1.3, attraction_n: 12,
      layer_states: [state], housing_state: null, warnings: ["Test saturation detail"] };
    const body = (await response.text()).replace("backplane_analysis: null", `backplane_analysis: c.backplane ? ${JSON.stringify(analysis)} : null`);
    await route.fulfill({ response, body });
  });
}

test("Stackup holds only the stack; results and studies are in Advanced", async ({ page }, info) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const panel = stackupPanel(page);
  await expect(results(page)).toHaveCount(0);
  await panel.getByRole("button", { name: "Add layer", exact: true }).click();
  await housing(page).selectOption("aluminum6061");
  await expect(panel.locator("dl")).toHaveCount(0);
  await expect(panel.getByRole("region", { name: "Experimental housing motion" })).toHaveCount(0);
  await expect(panel.locator('[aria-label="Periodic static reference"]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("stackup.png") });
  await panel.getByRole("button", { name: "View backplane results", exact: true }).click();
  await expect(results(page)).toBeInViewport();
  await expect(results(page).getByRole("region", { name: "Experimental housing motion" })).toBeVisible();
  await expect(results(page).locator('[aria-label="Periodic static reference"]')).toBeVisible();
  await page.screenshot({ path: info.outputPath("advanced.png") });
});

test("a full stack fits the Stackup panel without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  await simulationDock(page).getByRole("button", { name: "Collapse simulation panel", exact: true }).click();
  await stackupPanel(page).getByRole("button", { name: "Add layer", exact: true }).click();
  await housing(page).selectOption("aluminum6061");
  const overflow = await stackupPanel(page).locator("#design-settings-scroll").evaluate((root) =>
    Math.max(...[root, ...root.querySelectorAll("*")].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY)).map((el) => el.scrollHeight - el.clientHeight)));
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a layer is one row until its options are opened", async ({ page }) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const panel = stackupPanel(page);
  await panel.getByRole("button", { name: "Add layer", exact: true }).click();
  const material = panel.getByRole("combobox", { name: "Layer 1 material", exact: true });
  const thickness = panel.getByRole("spinbutton", { name: "Layer 1 thickness (mm)", exact: true });
  const options = panel.getByRole("button", { name: "Layer 1 options", exact: true });
  const middle = async (l: typeof options) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; };
  expect(Math.abs(await middle(material) - await middle(thickness))).toBeLessThanOrEqual(1);
  expect(Math.abs(await middle(material) - await middle(options))).toBeLessThanOrEqual(1);
  const permeability = panel.getByRole("spinbutton", { name: "Layer 1 relative permeability", exact: true });
  await expect(permeability).toHaveCount(0);
  await expect(options).toHaveAttribute("aria-expanded", "false");
  await options.click();
  await expect(options).toHaveAttribute("aria-expanded", "true");
  await permeability.fill("900"); await permeability.press("Enter");
  await panel.getByRole("button", { name: "Use typical values for layer 1", exact: true }).click();
  await expect(permeability).toHaveValue("2500");
  // Options stay with their layer when it moves.
  await panel.getByRole("button", { name: "Add layer", exact: true }).click();
  await material.selectOption("fr4");
  await panel.getByRole("button", { name: "Move layer 1 down", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Layer 2 material", exact: true })).toHaveValue("fr4");
  await expect(panel.getByRole("button", { name: "Layer 2 options", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect(options).toHaveAttribute("aria-expanded", "false");
});

test("removing the last part removes the backplane", async ({ page }) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const panel = stackupPanel(page);
  const link = panel.getByRole("button", { name: "View backplane results", exact: true });
  await expect(housing(page)).toHaveValue("off");
  await housing(page).selectOption("stainless304");
  await expect(link).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "Layer 1 material", exact: true })).toHaveCount(0);
  await housing(page).selectOption("off");
  await expect(link).toHaveCount(0);
  await panel.getByRole("button", { name: "Add layer", exact: true }).click();
  await expect(link).toBeVisible();
  await panel.getByRole("button", { name: "Layer 1 options", exact: true }).click();
  await panel.getByRole("button", { name: "Remove layer 1", exact: true }).click();
  await expect(link).toHaveCount(0);
  await expect(panel.getByRole("combobox", { name: "Layer 1 material", exact: true })).toHaveCount(0);
});

for (const width of [1280, 390]) test(`a saturated layer warns in Stackup and leads to its results at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await saturatedLayer(page);
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const panel = stackupPanel(page);
  await panel.getByRole("button", { name: "Add layer", exact: true }).click();
  const warning = panel.getByRole("status").filter({ hasText: "Layer 1 saturates (1.4× the flux it can carry)." });
  await expect(warning).toBeVisible();
  await expect(panel).not.toContainText("Test saturation detail");
  await page.screenshot({ path: info.outputPath(`saturated-${width}.png`) });
  await panel.getByRole("button", { name: "View backplane results", exact: true }).click();
  await expect(simulationDock(page).getByRole("tab", { name: "Advanced", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(results(page)).toBeFocused();
  await expect(results(page).getByRole("heading", { name: "Backplane and housing", exact: true })).toBeInViewport();
  await expect(results(page)).toContainText("Test saturation detail");
  await expect(results(page)).toContainText("0.800");
  await page.screenshot({ path: info.outputPath(`results-${width}.png`) });
});

test("a custom layer list opens by itself and its errors show when closed", async ({ page }) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const panel = stackupPanel(page);
  const define = panel.getByRole("checkbox", { name: "Define each layer thickness", exact: true });
  await expect(define).toBeHidden();
  const summary = panel.locator("summary", { hasText: "Individual PCB layers" });
  await summary.click(); await define.check();
  await selectDesignPanel(page, "Routing");
  await page.getByRole("button", { name: "Copper layer count", exact: true }).click();
  await page.getByRole("option", { name: "6", exact: true }).click();
  await selectDesignPanel(page, "Stackup");
  await expect(define).toBeVisible();
  await summary.click();
  await expect(define).toBeHidden();
  await expect(panel.getByRole("alert").filter({ hasText: "6 copper layers" })).toBeVisible();
});

test.describe("reordering layers", () => {
  const materials = (page: Page) => stackupPanel(page).getByRole("combobox", { name: /^Layer \d material$/ })
    .evaluateAll((all) => all.map((el) => (el as HTMLSelectElement).value));
  const handle = (page: Page, layer: number) => stackupPanel(page).getByRole("button", { name: `Reorder layer ${layer}`, exact: true });
  const ORDER = ["fr4", "ni_zn_ferrite", "flex_ferrite"];

  async function threeLayers(page: Page) {
    await gotoDesignApp(page);
    await selectDesignPanel(page, "Stackup");
    const panel = stackupPanel(page);
    await panel.getByRole("button", { name: "Add layer", exact: true }).click();
    await expect(handle(page, 1)).toHaveCount(0); // nothing to reorder yet
    await panel.getByRole("button", { name: "Add layer", exact: true }).click();
    await panel.getByRole("button", { name: "Add layer", exact: true }).click();
    for (const [i, material] of ORDER.entries()) await panel.getByRole("combobox", { name: `Layer ${i + 1} material`, exact: true }).selectOption(material);
  }
  /** Presses on one handle and moves to another, without letting go. */
  async function drag(page: Page, from: number, to: number) {
    await handle(page, 3).scrollIntoViewIfNeeded();
    const a = (await handle(page, from).boundingBox())!, b = (await handle(page, to).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  }

  test("a layer can be dragged down and up", async ({ page }, info) => {
    await threeLayers(page);
    await drag(page, 1, 3);
    await page.screenshot({ path: info.outputPath("dragging.png") });
    expect(await materials(page), "the stack changes only on release").toEqual(ORDER);
    await page.mouse.up();
    await expect.poll(() => materials(page)).toEqual(["ni_zn_ferrite", "flex_ferrite", "fr4"]);
    await drag(page, 3, 1);
    await page.mouse.up();
    await expect.poll(() => materials(page)).toEqual(ORDER);
  });

  test("a layer with its options open can be dragged", async ({ page }) => {
    await threeLayers(page);
    const options = (layer: number) => stackupPanel(page).getByRole("button", { name: `Layer ${layer} options`, exact: true });
    await options(2).click();
    await drag(page, 2, 3);
    await page.mouse.up();
    await expect.poll(() => materials(page)).toEqual(["fr4", "flex_ferrite", "ni_zn_ferrite"]);
    await expect(options(3)).toHaveAttribute("aria-expanded", "true");
    await expect(options(2)).toHaveAttribute("aria-expanded", "false");
  });

  test("Escape cancels a drag and leaves the panel open", async ({ page }) => {
    await threeLayers(page);
    await drag(page, 1, 3);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await materials(page)).toEqual(ORDER);
    await expect(stackupPanel(page)).toBeVisible();
  });

  test("arrow keys on the handle move a layer and keep focus on it", async ({ page }) => {
    await threeLayers(page);
    await handle(page, 1).focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => materials(page)).toEqual(["ni_zn_ferrite", "fr4", "flex_ferrite"]);
    await expect(handle(page, 2)).toBeFocused();
    await expect(stackupPanel(page).getByRole("status").filter({ hasText: "FR4 is now layer 2 of 3." })).toHaveCount(1);
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => materials(page)).toEqual(ORDER);
    await expect(handle(page, 1)).toBeFocused();
  });
});

import { expect, type Locator, type Page } from "@playwright/test";

/** The design drawer's scrollable settings container. */
export const DESIGN_SCROLL = "#design-settings-scroll";

/** The embedded motor workspace, retained as ASIDE for shared preview tests. */
export const ASIDE = '[aria-label="Coil design workspace"]';

/** Open a motor document with generated defaults in the workspace. */
export async function gotoDesignApp(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New coil file", exact: true });
  await dialog.getByRole("button", { name: /^Motor coil/ }).click();
  await expect(dialog).toBeHidden();
}

/** Wait for the persistent workspace and close any open side panels. */
export async function openCoilPreview(page: Page): Promise<void> {
  const workspace = coilWorkspace(page);
  await expect(workspace).toBeVisible();
  for (const name of ["Design side tools", "Preview side tools"]) {
    const selected = workspace.getByRole("toolbar", { name, exact: true }).locator('button[aria-expanded="true"]');
    if (await selected.count()) await selected.click();
  }
}

export function coilWorkspace(page: Page): Locator {
  return page.getByRole("region", { name: "Coil design workspace", exact: true });
}

export async function selectDesignPanel(page: Page, name: string): Promise<void> {
  const trigger = coilWorkspace(page).getByRole("toolbar", { name: "Design side tools", exact: true })
    .getByRole("button", { name, exact: true });
  if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
  await expect(coilWorkspace(page).getByRole("dialog", { name, exact: true })).toBeVisible();
  await expect(coilWorkspace(page).locator("#design-settings-scroll")).toHaveCount(1);
}

/** Connection is now selected as a routing source, not a generator field. */
export async function selectRoutingConnection(page: Page, connection: "star" | "delta"): Promise<void> {
  await selectDesignPanel(page, "Routing");
  const label = `Infinity Braid - ${connection === "star" ? "Star (Wye)" : "Delta"}`;
  const source = page.getByRole("button", { name: "Routing source", exact: true });
  await source.click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await expect(source).toHaveText(label);
}

/**
 * Geometry of an element relative to the viewport.
 * Returns null when the element is hidden/not attached.
 */
export async function viewportBox(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) return null;
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** Active-area length readout in Design constraints. */
export function activeLengthReadout(page: Page) {
  return page.locator(
    `#design-constraints-heading dt:has(> span:text-is("Active copper region")) + dd`,
  );
}

/** The "PCB trace total (X)" live output (traces' first-to-last X span). */
export function traceTotalReadout(page: Page) {
  return page.locator(
    `#design-constraints-heading dt:has(> span:text-is("PCB trace total (X)")) + dd`,
  );
}

/** The constraints section in the preview's Design settings drawer. */
export function designConstraintsPanel(page: Page) {
  return page.locator(
    `#design-constraints-heading`,
  );
}

/** The simulation results dock. */
export function simulationDock(page: Page): Locator {
  return page.getByRole("region", { name: "Simulation results", exact: true });
}

/** The simulation dock's result views. */
export async function openSimulationView(page: Page, view: "Move & power" | "Force" | "Advanced"): Promise<void> {
  const dock = simulationDock(page);
  await dock.getByRole("tab", { name: view, exact: true }).click();
  await expect(dock.getByRole("tabpanel", { name: view, exact: true })).toBeVisible();
}

/** Shows the list of individual PCB layers in the open Stackup panel. */
export async function openPcbLayers(page: Page): Promise<void> {
  const details = coilWorkspace(page).locator("details", { hasText: "Individual PCB layers" });
  if (await details.getAttribute("open") === null) await details.locator("summary").click();
}

/** The calculator is independent and has its own browser window. */
export async function openDriverChecks(page: Page): Promise<Page> {
  const dock = simulationDock(page);
  await openSimulationView(page, "Force");
  const popup = page.waitForEvent("popup");
  await dock.getByRole("button", { name: "Open driver calculator", exact: true }).click();
  const calculator = await popup;
  await expect(calculator.getByRole("heading", { name: "Driver calculator", exact: true })).toBeVisible();
  return calculator;
}

/** NumberField wrapper by aria-label. */
export function numberField(page: Page, ariaLabel: string) {
  return page.locator(`input[aria-label="${ariaLabel}"]`);
}

/** Traffic-light: helper that retries an async expectation until it passes. */
export function eventually(
  assertion: () => Promise<void>,
  timeoutMs = 4000,
): Promise<void> {
  return expect(async () => {
    await assertion();
  }).toPass({ timeout: timeoutMs });
}

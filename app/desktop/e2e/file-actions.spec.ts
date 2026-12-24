import { expect, test } from "@playwright/test";
import { gotoDesignApp, selectDesignPanel } from "./helpers";
import { installFileActionMenu } from "./project-menu-helpers";

test.beforeEach(async ({ page }) => {
  await installFileActionMenu(page);
});

test("Export tab is removed and DRC is available beside Ready", async ({ page }) => {
  await gotoDesignApp(page);
  await expect(page.getByRole("tab", { name: "Export" })).toHaveCount(0);
  const trigger = page.getByRole("button", { name: /Design rule check:/ });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Design rule check (DRC)", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Check layout" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("Send to KiCad opens details without replacing the design workspace", async ({ page }) => {
  await gotoDesignApp(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "sendKicad" })));
  const dialog = page.getByRole("dialog", { name: "Send to KiCad", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Connect" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Override DRC" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog.getByText("Browser preview cannot connect to KiCad. Use the desktop app to write to a board.")).toBeVisible();
  await expect(dialog.getByText(/No KiCad board open/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: "Coil design workspace", exact: true })).toBeVisible();
});

test("Send to KiCad shows DRC-failure retry copy when DRC errors", async ({ page }) => {
  await page.route(/\/src\/lib\/ipc\/drc\.ts(?:\?t=\d+)?$/, (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export async function checkCoilInterference() { throw new Error("DFM worker crashed"); }`,
  }));
  await gotoDesignApp(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "sendKicad" })));
  const dialog = page.getByRole("dialog", { name: "Send to KiCad", exact: true });
  await expect(dialog.getByText("DRC failed: DFM worker crashed. Run DRC again or check Override DRC to export.")).toBeVisible();
  await expect(dialog.getByText(/Fix violations/)).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: "Override DRC" })).toBeVisible();
});

test("Send to KiCad formats dry runs honestly and surfaces sensor partial rejections", async ({ page }) => {
  await page.route("**/src/lib/ipc/kicad.ts", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      export async function connectKicad() { return { connected: true, board_name: "motor.kicad_pcb", copper_layers: 4 }; }
      export async function getBoardDiagnostics() {
        return { board_name: "motor.kicad_pcb", copper_layer_count: 4, board_x_min_mm: 0, board_x_max_mm: 0, board_y_min_mm: 0, board_y_max_mm: 0, available_net_classes: ["Default"] };
      }
      export async function validateWritePreconditions() {
        return [{ level: "error", field: "num_layers", message: "Design uses 4 layers, but 'motor.kicad_pcb' only has 2." }];
      }
      export async function previewCoils() {
        return { num_layers: 2, pattern_id: "infinity_braid", total_tracks: 24, total_vias: 6, layers: [
          { layer_idx: 0, phase_count: 3, segment_count: 12, via_count: 3 },
          { layer_idx: 1, phase_count: 3, segment_count: 12, via_count: 3 },
        ] };
      }
      export async function writeCoilsToBoard(_cfg, dryRun) {
        return dryRun
          ? { items_attempted: 30, items_created: 0, failures: [], failure_summary: [], commit_id: "dry-run" }
          : { items_attempted: 30, items_created: 30, failures: [], failure_summary: [], commit_id: "c1" };
      }
    `,
  }));
  await page.route("**/src/lib/ipc/sensor.ts", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      export async function generateSensorGeometry() {
        return { board_bounds_mm: [0, -5, 40, 5], terminal_markers: [], nets: [{
          name: "CL1", trace_width_mm: 0.15, via_size_mm: 0.6, vias: [],
          segments: [{ start: { x: 0, y: 0 }, end: { x: 40, y: 0 }, layer: 0, net: "CL1" }],
        }] };
      }
      export async function exportSensorDxf() {}
      export async function writeSensorToBoard(_cfg, dryRun) {
        return dryRun
          ? { items_attempted: 12, items_created: 0, failures: [], failure_summary: [], commit_id: "dry-run" }
          : { items_attempted: 12, items_created: 10, failures: ["via out of bounds", "pad overlap"], failure_summary: [], commit_id: "s1" };
      }
    `,
  }));

  await gotoDesignApp(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "sendKicad" })));
  const dialog = page.getByRole("dialog", { name: "Send to KiCad", exact: true });
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog.getByText("motor.kicad_pcb")).toBeVisible();
  await dialog.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(dialog.getByText("Copper layers", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText("Unavailable in KiCad 10 IPC")).toBeVisible();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(dialog.getByText("2 layers · 24 tracks · 6 vias")).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Dry run" }).check();
  await dialog.getByRole("button", { name: "Run dry run", exact: true }).click();
  await expect(dialog.getByText("Dry run: would write 30 items (no changes made to board).")).toBeVisible();
  await expect(dialog.getByText(/failed/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // Sensor KiCad dry run & partial rejection warning
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Sensor coil/ }).click();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "sendKicad" })));
  const sensorDialog = page.getByRole("dialog", { name: "Send to KiCad", exact: true });
  await sensorDialog.getByRole("button", { name: "Connect", exact: true }).click();
  await sensorDialog.getByRole("checkbox", { name: "Dry run" }).check();
  await sensorDialog.getByRole("button", { name: "Run dry run", exact: true }).click();
  await expect(sensorDialog.getByText("Dry run: would write 12 items (no changes made to board).")).toBeVisible();
  await sensorDialog.getByRole("checkbox", { name: "Dry run" }).uncheck();
  // Toggling Dry run must not rewrite the completed dry-run status message
  await expect(sensorDialog.getByText("Dry run: would write 12 items (no changes made to board).")).toBeVisible();
  await sensorDialog.getByRole("button", { name: "Write to board", exact: true }).click();
  await expect(sensorDialog.getByText("Wrote 10 of 12 items (2 rejected by KiCad).")).toBeVisible();
  await expect(sensorDialog.getByText("via out of bounds")).toBeVisible();
});

test("DXF exports directly and New adds a file without clearing an edited design", async ({ page }) => {
  await page.route("**/src/lib/files.ts", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export async function saveTextToFile(content, fileName, extensions) {
      window.__savedDxf = { content, fileName, extensions };
      return '/exports/' + fileName;
    }`,
  }));
  await gotoDesignApp(page);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "exportDxf" })));
  await expect(page.getByText("Exported DXF to /exports/motor-coil.dxf.")).toBeVisible();
  const saved = await page.evaluate(() => (window as unknown as { __savedDxf: { content: string; fileName: string; extensions: string[] } }).__savedDxf);
  expect(saved.fileName).toBe("motor-coil.dxf");
  expect(saved.extensions).toEqual(["dxf"]);
  expect(saved.content).toContain("SECTION");
  await selectDesignPanel(page, "Magnets");
  await page.locator("input#magnet-count").fill("6");
  await page.locator("input#magnet-count").press("Enter");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "newFile" })));
  await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Motor coil/ }).click();
  await selectDesignPanel(page, "Magnets");
  await expect(page.locator("input#magnet-count")).toHaveValue("12");
  await page.getByRole("tab", { name: /^M Untitled motor 1/ }).click();
  await selectDesignPanel(page, "Magnets");
  await expect(page.locator("input#magnet-count")).toHaveValue("6");
});

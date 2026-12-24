import { expect, test } from "@playwright/test";
import { gotoDesignApp, selectDesignPanel } from "./helpers";
import type { CadGeometry, SensorGeometry } from "../src/lib/types";

const geometry: SensorGeometry = {
  board_bounds_mm: [0, -2, 8, 2], terminal_markers: [],
  nets: [{
    name: "CL1", trace_width_mm: 0.15, via_size_mm: 0.6, segments: [], vias: [],
    splines: [{ degree: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], weights: [],
      control_points: [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 4, y: 2 }, { x: 6, y: 0 }],
      layer: 0, net: "CL1", is_active: true }],
    curves: [{ start: { x: 6, y: 0 }, mid: { x: 8, y: -1 }, end: { x: 6, y: -2 },
      layer: 1, net: "CL1", is_active: true }],
  }],
};

test("sensor fallback uses the edited ring, drill and plating", async ({ page }) => {
  await page.route("**/CoilPreview3DView.svelte*", route => route.abort());
  await page.route("**/src/lib/ipc/sensor.ts", route => route.fulfill({
    contentType: "application/javascript",
    body: `export async function generateSensorGeometry(config) {
      const result = ${JSON.stringify(geometry)};
      const { via_size_mm, via_drill_mm, via_plating_um } = config;
      Object.assign(result.nets[0], { via_size_mm, via_drill_mm, via_plating_um, vias: [{position: {x: 2, y: 1}, net: "CL1", from_layer: 0, to_layer: 1}] });
      return result;
    }
    export async function exportSensorDxf() {}
    export async function writeSensorToBoard() {}`,
  }));
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "New coil file", exact: true }).click();
  await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Sensor coil/ }).click();
  await page.locator("#sensor-rx-via-drill").fill("0.3");
  await page.locator("#sensor-rx-via-ring").fill("0.25");
  await page.locator("#sensor-via-plating").fill("50");
  const circles = page.getByTestId("sensor-overlay").locator("circle");
  await expect.poll(() => circles.evaluateAll(nodes => nodes.map(node => Number(Number(node.getAttribute("r")).toFixed(4))))).toEqual([0.4, 0.2, 0.15]);
});

test("sensor fallback labels every lead, including those that share a net", async ({ page }) => {
  const names = ["CL1", "CL2", "GND", "VIN", "OSC1", "OSC2"];
  const nets = ["CL1", "CL2", "CL2", "OSC", "OSC", "OSC"];
  const leads: SensorGeometry = {
    ...geometry,
    nets: ["CL1", "CL2", "OSC"].map(name => ({ ...geometry.nets[0], name })),
    terminal_markers: names.map((name, i) => ({ name, net: nets[i], position: { x: 0, y: 1.5 - i * 0.6 } })),
  };
  await page.route("**/CoilPreview3DView.svelte*", route => route.abort());
  await page.route("**/src/lib/ipc/sensor.ts", route => route.fulfill({
    contentType: "application/javascript",
    body: `export async function generateSensorGeometry() { return ${JSON.stringify(leads)}; }
      export async function exportSensorDxf() {}
      export async function writeSensorToBoard() {}`,
  }));
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "New coil file", exact: true }).click();
  await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Sensor coil/ }).click();
  await expect(page.getByTestId("sensor-overlay").locator("text")).toHaveText(names);
});

test("sensor curves use the shared CAD camera and retain layer visibility when expanded", async ({ page }, info) => {
  await page.route("**/src/lib/ipc/sensor.ts", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export async function generateSensorGeometry() { return ${JSON.stringify(geometry)}; }
      export async function exportSensorDxf() {}
      export async function writeSensorToBoard() {}`,
  }));
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "New coil file", exact: true }).click();
  await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Sensor coil/ }).click();
  const preview = page.getByRole("region", { name: "Coil design workspace" });
  await expect(preview.getByTestId("coil-top")).toHaveAttribute("data-segments", "2");
  for (const [label, mode] of [["Front", "front"], ["Left", "left"], ["3D", "iso"], ["Top-down", "top"]]) {
    await preview.getByRole("button", { name: label, exact: true }).click();
    const scene = preview.getByTestId(`coil-${mode}`);
    await expect(scene).toHaveAttribute("data-layer-z-mm", "[0,-1.6]");
    await expect(scene).toHaveAttribute("data-camera", /position/);
    if (mode === "iso" || mode === "top") await page.screenshot({path: info.outputPath(`sensor-${mode}.png`)});
  }
  await preview.getByRole("button", { name: "Expand sensor preview" }).click();
  const modal = page.getByRole("dialog", { name: "Induction sensor preview", exact: true });
  await expect(modal.getByTestId("coil-top")).toHaveAttribute("data-segments", "2");
  await modal.getByRole("button", { name: "Layer 2", exact: true }).click();
  await expect(modal.getByTestId("coil-top")).toHaveAttribute("data-segments", "1");
  await page.keyboard.press("Escape");
  await expect(modal.getByRole("dialog", { name: "Routing" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(preview.getByTestId("coil-top")).toHaveAttribute("data-segments", "1");
});

for (const kind of ["motor", "sensor"]) {
test(`CAD import retains spline-only geometry in its preview and the ${kind} designer`, async ({ page }) => {
  const cad: CadGeometry = {
    routing: { format_version: 2, segments: [], curves: [], vias: [], splines: geometry.nets[0].splines },
    layer_z_mm: [-1.6, 0], trace_width_mm: 0.15,
  };
  await page.route("**/src/lib/ipc/dxf.ts", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace("export async function pickCadDxfPath() {", 'export async function pickCadDxfPath() { return "/sensor.dxf";')
      .replace("export async function importCadDxf(", "export async function importCadDxfOriginal(");
    await route.fulfill({ response, body: `${body}\nexport async function importCadDxf() { return ${JSON.stringify({ geometry: cad, warnings: [] })}; }` });
  });
  await gotoDesignApp(page);
  if (kind === "sensor") {
    await page.getByRole("button", { name: "New coil file", exact: true }).click();
    await page.getByRole("dialog", { name: "New coil file" }).getByRole("button", { name: /^Sensor coil/ }).click();
  }
  if (kind === "motor") await selectDesignPanel(page, "Routing");
  await page.getByRole("button", { name: "Routing source", exact: true }).click();
  await page.getByRole("option", { name: kind === "motor" ? "Import DXF…" : "Load design from file…" }).click();
  const dialog = page.getByRole("dialog", { name: "Import CAD", exact: true });
  await dialog.getByRole("button", { name: "Choose DXF…" }).click();
  await expect(dialog.locator('path[d*=" C "]')).toHaveCount(1);
  await dialog.getByRole("button", { name: "Open with this geometry" }).click();
  await expect(dialog).toBeHidden();
  if (kind === "sensor") {
    await expect(page.getByTestId("coil-top")).toHaveAttribute("data-segments", "1");
    await expect(page.getByTestId("coil-top")).toHaveAttribute("data-layer-z-mm", "[-1.6,0]");
    await page.getByRole("button", { name: "Routing source", exact: true }).click();
    await page.getByRole("option", { name: "Inductive sensor" }).click();
    await expect(page.getByRole("alert")).toContainText("require the desktop app");
    return;
  }
  // The canvas counts spline paths as visible elements without storing a
  // tessellated copy in the imported CAD model.
  await expect(page.locator("canvas[data-segments]")).toHaveAttribute("data-segments", "1");
  await expect(page.getByRole("group", { name: "Imported CAD pattern", exact: true })).toBeVisible();
});
}

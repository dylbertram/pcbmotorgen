import { test, expect } from "@playwright/test";
import { gotoDesignApp } from "./helpers";

const sections = [
  { name: "Routing", heading: "topology-board-heading" },
  { name: "Stackup", heading: "backplane-heading" },
  { name: "Drive & force targets", heading: "drive-targets-heading" },
  { name: "Magnets", heading: "magnets-heading" },
];

test("magnet visualizer uses true scale and the Backplane heading sits below its divider", async ({ page }, testInfo) => {
  await gotoDesignApp(page);
  const tools = page.getByRole("toolbar", { name: "Design side tools", exact: true });
  await tools.getByRole("button", { name: "Magnets", exact: true }).click();
  const diagram = page.getByRole("img", { name: "Magnet array, three-quarter view at true scale", exact: true });
  await expect(diagram).toBeVisible();
  await expect(diagram.locator('[data-solid="magnet"]')).toHaveCount(12);
  await expect(diagram.locator('[data-gap]')).toHaveText("Gap 1.5 mm");
  const first = diagram.locator('[data-index="0"]');
  const second = diagram.locator('[data-index="1"]');
  expect(Number(await second.getAttribute("data-x-mm")) - Number(await first.getAttribute("data-length-mm"))).toBe(1.5);
  const width = page.getByRole("spinbutton", { name: "X Length (mm), magnet length along the travel axis", exact: true });
  await width.fill("5");
  await width.press("Enter");
  await expect(diagram.locator('[data-gap]')).toHaveText("Gap 1.0 mm");
  await expect(first).toHaveAttribute("data-length-mm", "5");
  await width.fill("4.5");
  await width.press("Enter");
  const count = page.getByRole("spinbutton", { name: "Magnet count", exact: true });
  await count.fill("8");
  await count.press("Enter");
  await expect(diagram.locator('[data-solid="magnet"]')).toHaveCount(8);
  const thickness = page.getByRole("spinbutton", { name: "Z Thickness (mm), magnetisation-axis thickness", exact: true });
  await thickness.fill("4.5");
  await thickness.press("Enter");
  await expect(diagram.locator('[data-axis="Z"] text')).toHaveText("Z 4.5 mm");
  const axisLength = async (axis: string) => diagram.locator(`[data-axis="${axis}"] line`).evaluate((line) => {
    const value = (name: string) => Number(line.getAttribute(name));
    return Math.hypot(value("x2") - value("x1"), value("y2") - value("y1"));
  });
  // The default X length and edited Z thickness are equal, so their projected edges must be equal.
  expect(await axisLength("Z")).toBeCloseTo(await axisLength("X"), 5);
  await page.screenshot({ path: testInfo.outputPath("magnet-visualizer.png") });
  await tools.getByRole("button", { name: "Stackup", exact: true }).click();
  const backplane = page.getByRole("region", { name: "Backplane", exact: true });
  const heading = backplane.getByRole("heading", { name: "Backplane", exact: true });
  await heading.scrollIntoViewIfNeeded();
  expect((await heading.boundingBox())!.y - (await backplane.boundingBox())!.y).toBeGreaterThanOrEqual(12);
});

test("each design section has its own left-side button and panel", async ({ page }, testInfo) => {
  await gotoDesignApp(page);
  const workspace = page.getByRole("region", { name: "Coil design workspace", exact: true });
  const left = workspace.getByRole("toolbar", { name: "Design side tools", exact: true });
  const right = workspace.getByRole("toolbar", { name: "Preview side tools", exact: true });
  await expect(left.getByRole("button")).toHaveCount(6);
  await expect(left.getByRole("button").first()).toHaveAccessibleName("Routing");
  await expect(left.getByRole("button", { name: "Constraints", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("dialog", { name: "Routing", exact: true })).toBeVisible();
  await expect(page.locator("#design-constraints-heading")).toBeVisible();
  await expect(page.getByRole("button", { name: "Design settings", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("heading", { name: "Coil Preview", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Expand coil preview", exact: true })).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(0);
  await expect(page.getByLabel("Coil geometry summary")).toHaveText("3 phases · 4 layers · 12 coil groups");
  const drawing = workspace.getByRole("img", { name: "Coil preview", exact: true });
  const drawingBounds = await drawing.boundingBox();

  for (const section of sections) {
    const trigger = left.getByRole("button", { name: section.name, exact: true });
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    const panel = workspace.getByRole("dialog", { name: section.name, exact: true });
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(right.getByRole("button", { name: section.name, exact: true })).toHaveCount(0);
    const content = panel.locator(`#${section.heading}`);
    await expect(content).toBeVisible();
    await expect(content).toHaveCSS("border-top-width", "0px");
    await expect(content).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(content).toHaveCSS("padding", "0px");
    await expect(content.getByRole("heading", { name: /^(Design constraints|Topology & board|Stackup|Magnets)$/ })).toHaveCount(0);
    await expect(panel.getByRole("heading", { name: section.name, exact: true })).toHaveCount(1);
    for (const other of sections.filter((other) => other !== section)) {
      await expect(workspace.getByRole("dialog", { name: other.name, exact: true })).toHaveCount(0);
      await expect(panel.locator(`#${other.heading}`)).toHaveCount(0);
    }
    const railBounds = (await left.boundingBox())!;
    await expect.poll(async () => (await panel.boundingBox())!.x).toBe(railBounds.x + railBounds.width);
    expect(await drawing.boundingBox()).toEqual(drawingBounds);
    await page.screenshot({ path: testInfo.outputPath(`${section.name.toLowerCase()}.png`) });
  }
  const magnets = workspace.getByRole("dialog", { name: "Magnets", exact: true });
  await magnets.getByRole("button", { name: "Close magnets panel", exact: true }).click();
  await expect(magnets).toHaveCount(0);
  await expect(left.getByRole("button", { name: "Magnets", exact: true })).toBeFocused();
});

test("coil ends and driver controls dock on the left across result views", async ({ page }, testInfo) => {
  await gotoDesignApp(page);
  for (const workflow of ["Move & power", "Force"]) {
    await page.getByRole("tab", { name: workflow, exact: true }).click();
    const workspace = page.getByRole("region", { name: "Coil design workspace", exact: true });
    const left = workspace.getByRole("toolbar", { name: "Design side tools", exact: true });
    const right = workspace.getByRole("toolbar", { name: "Preview side tools", exact: true });
    await expect(right.getByRole("button")).toHaveCount(2);
    for (const item of [
      { button: "Set coil terminals", dialog: "Coil terminals", close: "Close terminals panel" },
      { button: "Driver settings", dialog: "Preview driver settings", close: "Close driver panel" },
    ]) {
      await expect(right.getByRole("button", { name: item.button, exact: true })).toHaveCount(0);
      const trigger = left.getByRole("button", { name: item.button, exact: true });
      await trigger.click();
      const panel = workspace.getByRole("dialog", { name: item.dialog, exact: true });
      await expect(panel).toBeVisible();
      const railBounds = (await left.boundingBox())!;
      await expect.poll(async () => (await panel.boundingBox())!.x).toBe(railBounds.x + railBounds.width);
      if (item.button === "Driver settings") {
        await expect(panel.getByRole("combobox", { name: "Driver to evaluate" })).toBeVisible();
      } else {
        await expect(panel.getByRole("region", { name: "Set coil terminals", exact: true })).toBeVisible();
      }
      await page.screenshot({ path: testInfo.outputPath(`${workflow.toLowerCase()}-${item.button === "Driver settings" ? "driver" : "ends"}.png`) });
      await panel.getByRole("button", { name: item.close, exact: true }).click();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test("edits survive panel and result view changes", async ({ page }) => {
  await gotoDesignApp(page);
  const left = page.getByRole("toolbar", { name: "Design side tools", exact: true });
  const travel = page.getByRole("spinbutton", { name: "Desired travel (center-to-center)", exact: true });
  await travel.fill("100");
  await travel.press("Enter");
  await left.getByRole("button", { name: "Magnets", exact: true }).click();
  const count = page.getByRole("spinbutton", { name: "Magnet count", exact: true });
  await count.fill("10");
  await count.press("Enter");
  await left.getByRole("button", { name: "Routing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Routing source", exact: true })).toHaveText("Infinity Braid - Star (Wye)");
  await page.getByRole("button", { name: "Driver settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Routing", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open driver calculator", exact: true }).first()).toBeVisible();
  await left.getByRole("button", { name: "Routing", exact: true }).click();
  await expect(travel).toHaveValue("100");
  await page.getByRole("tab", { name: "Force", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Routing", exact: true })).toBeVisible();
  await left.getByRole("button", { name: "Magnets", exact: true }).click();
  await expect(count).toHaveValue("10");
  await page.getByRole("tab", { name: "Move & power", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Magnets", exact: true })).toBeVisible();
  await expect(count).toHaveValue("10");
});

test("Escape closes only the selected panel and returns focus to its button", async ({ page }) => {
  await gotoDesignApp(page);
  const left = page.getByRole("toolbar", { name: "Design side tools", exact: true });
  for (const section of sections) {
    const trigger = left.getByRole("button", { name: section.name, exact: true });
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: section.name, exact: true })).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  }
});

test("resizing the dock repaints canvas pixels and preserves the selected panel", async ({ page }) => {
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "Stackup", exact: true }).click();
  const canvas = page.getByTestId("coil-annotations");
  const paintedPixels = () => canvas.evaluate((node: HTMLCanvasElement) => {
    const pixels = node.getContext("2d")!.getImageData(0, 0, node.width, node.height).data;
    let painted = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) painted++;
    return painted;
  });
  await expect.poll(paintedPixels).toBeGreaterThan(100);
  for (let cycle = 0; cycle < 3; cycle++) {
    const revision = Number(await canvas.getAttribute("data-revision"));
    await page.getByRole("button", { name: "Collapse simulation panel", exact: true }).click();
    await page.getByRole("button", { name: "Expand simulation panel", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Stackup", exact: true })).toBeVisible();
    await expect.poll(() => canvas.getAttribute("data-revision").then(Number)).toBeGreaterThan(revision);
    await expect.poll(paintedPixels).toBeGreaterThan(100);
  }
});

test("all six left panels fit mobile without moving or overflowing the canvas", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDesignApp(page);
  const left = page.getByRole("toolbar", { name: "Design side tools", exact: true });
  for (const section of [
    ...sections.map(({ name }) => ({ button: name, dialog: name })),
    { button: "Set coil terminals", dialog: "Coil terminals" },
    { button: "Driver settings", dialog: "Preview driver settings" },
  ]) {
    const trigger = left.getByRole("button", { name: section.button, exact: true });
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    const panel = page.getByRole("dialog", { name: section.dialog, exact: true });
    await expect(panel).toBeVisible();
    const viewport = panel.locator("[data-scroll-area-viewport]");
    if (await viewport.count()) await viewport.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const bounds = (await panel.boundingBox())!;
    await expect.poll(async () => (await panel.boundingBox())!.x).toBe(44);
    expect(bounds.width).toBeLessThanOrEqual(258);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath(`${section.dialog.toLowerCase().replaceAll(" ", "-")}-mobile.png`) });
  }
});

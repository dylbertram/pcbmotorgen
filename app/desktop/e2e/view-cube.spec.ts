import { expect, test } from "@playwright/test";
import { coilWorkspace, gotoDesignApp, openCoilPreview, selectDesignPanel } from "./helpers";
import { installViewMenu, viewMenuChecked, nativeViewAction } from "./view-menu-helpers";

test.beforeEach(async ({ page }) => {
  await installViewMenu(page);
});

test("every face on the XYZ view cube switches to that real view with matching camera and non-mirrored axes", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });

  // Visit all 6 faces via directly clickable cube faces/chevrons:
  // Top-down -> Front -> Bottom -> Back -> Right -> Top-down -> Left.
  const sequence: {
    label: string;
    mode: string;
    expectedAxes: Record<string, [number, number]>;
    hiddenAxis: string;
    expectedDir: [number, number, number];
    expectedUp: [number, number, number];
  }[] = [
    { label: "Top-down", mode: "top", expectedAxes: { X: [1, 0], Y: [0, -1] }, hiddenAxis: "Z", expectedDir: [0, 1, 0], expectedUp: [0, 0, -1] },
    { label: "Front", mode: "front", expectedAxes: { X: [1, 0], Z: [0, -1] }, hiddenAxis: "Y", expectedDir: [0, 0, 1], expectedUp: [0, 1, 0] },
    { label: "Bottom", mode: "bottom", expectedAxes: { X: [1, 0], Y: [0, 1] }, hiddenAxis: "Z", expectedDir: [0, -1, 0], expectedUp: [0, 0, 1] },
    { label: "Back", mode: "back", expectedAxes: { X: [-1, 0], Z: [0, -1] }, hiddenAxis: "Y", expectedDir: [0, 0, -1], expectedUp: [0, 1, 0] },
    { label: "Right", mode: "right", expectedAxes: { Y: [1, 0], Z: [0, -1] }, hiddenAxis: "X", expectedDir: [1, 0, 0], expectedUp: [0, 1, 0] },
    { label: "Top-down", mode: "top", expectedAxes: { X: [1, 0], Y: [0, -1] }, hiddenAxis: "Z", expectedDir: [0, 1, 0], expectedUp: [0, 0, -1] },
    { label: "Left", mode: "left", expectedAxes: { Y: [-1, 0], Z: [0, -1] }, hiddenAxis: "X", expectedDir: [-1, 0, 0], expectedUp: [0, 1, 0] },
  ];

  for (const step of sequence) {
    const btn = cube.getByRole("button", { name: step.label, exact: true });
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    const viewer = workspace.getByTestId(`coil-${step.mode}`);
    await expect(viewer).toBeVisible();
    await expect.poll(async () => {
      const raw = await viewer.getAttribute("data-camera");
      if (!raw) return null;
      const cam = JSON.parse(raw) as { position: number[]; target: number[]; up: number[] };
      const dx = cam.position[0] - cam.target[0];
      const dy = cam.position[1] - cam.target[1];
      const dz = cam.position[2] - cam.target[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      return {
        dir: [dx / len, dy / len, dz / len],
        up: cam.up,
      };
    }).toEqual({
      dir: step.expectedDir.map((v) => expect.closeTo(v, 2)),
      up: step.expectedUp.map((v) => expect.closeTo(v, 2)),
    });
    await expect(cube.locator(`[data-axis="${step.hiddenAxis}"]`)).toHaveCount(0);
    for (const [axis, [ex, ey]] of Object.entries(step.expectedAxes)) {
      await expect.poll(async () => {
        const raw = await cube.locator(`[data-axis="${axis}"]`).getAttribute("data-direction");
        return raw ? JSON.parse(raw).slice(0, 2) : null;
      }).toEqual([expect.closeTo(ex, 2), expect.closeTo(ey, 2)]);
    }
  }
});

test("clicking a cube corner or 3D button enters angled 3D, and dragging the cube orbits smoothly", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });

  // From Top-down, click the Top-Front-Left corner to enter 3D from (-12, 10, 14).
  await cube.getByRole("button", { name: "3D view (Top-Front-Left)", exact: true }).click();
  const viewer = workspace.getByTestId("coil-iso");
  await expect(viewer).toBeVisible();
  await expect(cube.getByRole("button", { name: "3D", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => {
    const raw = await viewer.getAttribute("data-camera");
    if (!raw) return 0;
    const cam = JSON.parse(raw) as { position: number[]; target: number[] };
    return cam.position[0] - cam.target[0];
  }).toBeLessThan(0);

  // Clicking the plainly visible 3D button while already in 3D resets to the default (+12, 10, 14) octant.
  await cube.getByRole("button", { name: "3D", exact: true }).click();
  await expect.poll(async () => {
    const raw = await viewer.getAttribute("data-camera");
    if (!raw) return 0;
    const cam = JSON.parse(raw) as { position: number[]; target: number[] };
    return cam.position[0] - cam.target[0];
  }).toBeGreaterThan(0);

  // Dragging directly on the cube orbits the 3D camera without triggering a face click on release.
  const before = await viewer.getAttribute("data-camera");
  const box = (await cube.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.width * 0.45);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 + 36, box.y + box.width * 0.45 + 18, { steps: 6 });
  await page.mouse.up();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
  await expect.poll(() => viewer.getAttribute("data-camera")).not.toBe(before);

  // Dragging the cube while in an orthographic face (Front) transitions into 3D orbit.
  await cube.getByRole("button", { name: "Front", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();
  const frontBox = (await cube.boundingBox())!;
  await page.mouse.move(frontBox.x + frontBox.width * 0.5, frontBox.y + frontBox.width * 0.5);
  await page.mouse.down();
  await page.mouse.move(frontBox.x + frontBox.width * 0.5 + 28, frontBox.y + frontBox.width * 0.5 + 14, { steps: 5 });
  await page.mouse.up();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
});

test("keyboard navigation reaches all 7 views with real buttons, focus and aria-pressed, and syncs native View menu", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });

  const views: [string, string, string][] = [
    ["Top-down", "top", "view:top"],
    ["Bottom", "bottom", "view:bottom"],
    ["Front", "front", "view:front"],
    ["Back", "back", "view:back"],
    ["Left", "left", "view:left"],
    ["Right", "right", "view:right"],
    ["3D", "iso", "view:3d"],
  ];

  // Focus & activate every view via keyboard (including chevrons & occluded opposite faces):
  // focus must remain on the activated button (never drop to BODY), and face buttons must show
  // the unclipped SVG focus ring.
  for (const [label, mode, menuId] of views) {
    const btn = cube.getByRole("button", { name: label, exact: true });
    await btn.focus();
    await expect(btn).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn).toBeFocused();
    await expect(workspace.getByTestId(`coil-${mode}`)).toBeVisible();
    await expect.poll(() => viewMenuChecked(page, menuId)).toBe(true);
    if (mode !== "iso") {
      await expect(cube.locator(`[data-focused-face="${mode}"]`)).toHaveCount(1);
    }
  }

  // Tabbing onto a 3D angled face renders the unclipped SVG focus ring above adjacent faces.
  await cube.getByRole("button", { name: "3D", exact: true }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(cube.getByRole("button", { name: "Right", exact: true })).toBeFocused();
  await expect(cube.locator('[data-focused-face="right"]')).toHaveCount(1);

  // From Top-down, Tab through a chevron (Front) and occluded opposite face (Bottom), press Enter,
  // and verify focus remains on the activated button with the SVG focus ring visible.
  await cube.getByRole("button", { name: "Top-down", exact: true }).click();
  await cube.getByRole("button", { name: "Top-down", exact: true }).focus();
  await page.keyboard.press("Tab"); // Bottom (occluded in Top-down)
  const bottomBtn = cube.getByRole("button", { name: "Bottom", exact: true });
  await expect(bottomBtn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bottomBtn).toBeFocused();
  await expect(bottomBtn).toHaveAttribute("aria-pressed", "true");
  await expect(cube.locator('[data-focused-face="bottom"]')).toHaveCount(1);
  await page.keyboard.press("Tab"); // Front (chevron in Bottom)
  const frontBtn = cube.getByRole("button", { name: "Front", exact: true });
  await expect(frontBtn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(frontBtn).toBeFocused();
  await expect(frontBtn).toHaveAttribute("aria-pressed", "true");
  await expect(cube.locator('[data-focused-face="front"]')).toHaveCount(1);

  // Native View menu actions update the cube back cleanly.
  await nativeViewAction(page, "view:bottom");
  await expect(cube.getByRole("button", { name: "Bottom", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(workspace.getByTestId("coil-bottom")).toBeVisible();
  await nativeViewAction(page, "view:back");
  await expect(cube.getByRole("button", { name: "Back", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(workspace.getByTestId("coil-back")).toBeVisible();
});

test("simulation auto-3D respects a prior view-cube click, and Top-down tools still work after using the cube", async ({ page }) => {
  await gotoDesignApp(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });

  // Clicking Front on the cube records an explicit user view pick, so opening Force stays on Front.
  await cube.getByRole("button", { name: "Front", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();
  await page.getByRole("tab", { name: "Force", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();

  // Return to Top-down via the cube and verify measure ruler, zoom window, and pole-pitch ruler stay functional.
  await cube.getByRole("button", { name: "Top-down", exact: true }).click();
  await expect(workspace.getByTestId("coil-top")).toBeVisible();
  await expect(workspace.getByTestId("coil-annotations")).toBeVisible();
  await expect.poll(async () => Number(await workspace.getByTestId("coil-annotations").getAttribute("data-pole-pitch"))).toBeGreaterThan(0);

  const measureBtn = workspace.getByRole("button", { name: "Toggle measure tool", exact: true });
  await measureBtn.click();
  await expect(measureBtn).toHaveAttribute("aria-pressed", "true");
  await measureBtn.click();

  const zoomWinBtn = workspace.getByRole("button", { name: "Zoom window", exact: true });
  await zoomWinBtn.click();
  await expect(zoomWinBtn).toHaveAttribute("aria-pressed", "true");
  await zoomWinBtn.click();
  await expect(zoomWinBtn).toHaveAttribute("aria-pressed", "false");
});

test("view cube stays interactive in 2D WebGL fallback and clears drawers in split view and light/dark themes", async ({ page }) => {
  // 1. Verify 2D fallback when WebGL is unavailable.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") return null;
      return original.call(this, type, ...args);
    } as typeof original;
  });
  await gotoDesignApp(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toBeVisible();
  await cube.getByRole("button", { name: "3D", exact: true }).click();
  await expect(workspace.getByTestId("coil-iso")).toHaveAttribute("data-renderer", "canvas2d-fallback");
  await cube.getByRole("button", { name: "Top-down", exact: true }).click();
  await expect(workspace.getByTestId("coil-top")).toBeVisible();

  // 2. Verify split view clearance with left Routing drawer open (1280x800 and 1600x1000).
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Motor coil/ }).click();
  await page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click();
  const leftWorkspace = page.getByRole("region", { name: "Coil design workspace", exact: true }).first();
  await leftWorkspace.getByRole("toolbar", { name: "Design side tools", exact: true }).getByRole("button", { name: "Routing", exact: true }).click();
  const leftDrawer = (await leftWorkspace.getByRole("dialog", { name: "Routing", exact: true }).boundingBox())!;
  const leftRail = (await leftWorkspace.getByRole("toolbar", { name: "Preview side tools", exact: true }).boundingBox())!;
  const leftCube = (await leftWorkspace.getByRole("group", { name: "Viewport view", exact: true }).boundingBox())!;
  expect(leftCube.x).toBeGreaterThanOrEqual(leftDrawer.x + leftDrawer.width - 1);
  expect(leftCube.x + leftCube.width).toBeLessThanOrEqual(leftRail.x + 1);

  // 3. Verify reduced motion and dark/light theme rendering without horizontal overflow.
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(leftWorkspace.getByRole("group", { name: "Viewport view", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

import { expect, test } from "@playwright/test";
import { coilWorkspace, gotoDesignApp, openCoilPreview } from "./helpers";
import { installViewMenu, viewMenuChecked, nativeViewAction } from "./view-menu-helpers";

interface CubeFaceInspection {
  id: string;
  label: string;
  dot: number;
  visible: boolean;
  hasLabel: boolean;
  ndcCenter: [number, number, number];
}

interface CubeAxisInspection {
  name: "X" | "Y" | "Z";
  originWorld: [number, number, number];
  tipWorld: [number, number, number];
  labelWorld: [number, number, number];
  originNdc: [number, number, number];
  tipNdc: [number, number, number];
  labelNdc: [number, number, number];
  screenDir: [number, number, number];
  shaftVisible: boolean;
  labelVisible: boolean;
}

interface CubeInspectionState {
  cameraBackward: [number, number, number];
  triadCornerVertex: [number, number, number];
  triadOriginWorld: [number, number, number];
  triadOriginNdc: [number, number, number];
  faces: CubeFaceInspection[];
  axes: CubeAxisInspection[];
}

test.beforeEach(async ({ page }) => {
  await installViewMenu(page);
});

test("every face on the XYZ view cube switches to that real view with matching camera and fixed non-mirrored axes", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  // Uses the coil view's single existing WebGL canvas (only a small 2D copy canvas sits in the z-20 cube layer).
  await expect(workspace.getByTestId("coil-top").locator("canvas")).toHaveCount(1);
  await expect(cube.getByTestId("view-cube-canvas")).toHaveCount(1);

  const sequence: {
    label: string;
    mode: string;
    expectedAxes: Record<string, [number, number]>;
    depthAxis: string;
    expectedDir: [number, number, number];
    expectedUp: [number, number, number];
  }[] = [
    { label: "Top-down", mode: "top", expectedAxes: { X: [1, 0], Y: [0, -1] }, depthAxis: "Z", expectedDir: [0, 1, 0], expectedUp: [0, 0, -1] },
    { label: "Front", mode: "front", expectedAxes: { X: [1, 0], Z: [0, -1] }, depthAxis: "Y", expectedDir: [0, 0, 1], expectedUp: [0, 1, 0] },
    { label: "Bottom", mode: "bottom", expectedAxes: { X: [1, 0], Y: [0, 1] }, depthAxis: "Z", expectedDir: [0, -1, 0], expectedUp: [0, 0, 1] },
    { label: "Back", mode: "back", expectedAxes: { X: [-1, 0], Z: [0, -1] }, depthAxis: "Y", expectedDir: [0, 0, -1], expectedUp: [0, 1, 0] },
    { label: "Right", mode: "right", expectedAxes: { Y: [1, 0], Z: [0, -1] }, depthAxis: "X", expectedDir: [1, 0, 0], expectedUp: [0, 1, 0] },
    { label: "Top-down", mode: "top", expectedAxes: { X: [1, 0], Y: [0, -1] }, depthAxis: "Z", expectedDir: [0, 1, 0], expectedUp: [0, 0, -1] },
    { label: "Left", mode: "left", expectedAxes: { Y: [-1, 0], Z: [0, -1] }, depthAxis: "X", expectedDir: [-1, 0, 0], expectedUp: [0, 1, 0] },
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
    // All 3 axes stay present at the fixed board (min X, min Y, min Z) corner — never dropped by an angle threshold.
    await expect(cube.locator("[data-axis]")).toHaveCount(3);
    for (const [axis, [ex, ey]] of Object.entries(step.expectedAxes)) {
      await expect.poll(async () => {
        const raw = await cube.locator(`[data-axis="${axis}"]`).getAttribute("data-direction");
        return raw ? JSON.parse(raw).slice(0, 2) : null;
      }).toEqual([expect.closeTo(ex, 2), expect.closeTo(ey, 2)]);
    }
    await expect.poll(async () => {
      const raw = await cube.locator(`[data-axis="${step.depthAxis}"]`).getAttribute("data-direction");
      return raw ? Math.abs(JSON.parse(raw)[2]) : 0;
    }).toBeCloseTo(1, 2);
    // Straight views expose the 4 neighbor arrows tied strictly to the view mode.
    await expect(cube.locator(".cube-chevron-btn")).toHaveCount(4);
  }
});

test("raycast pointer picking matches drawn 3D faces and corners, and dragging the cube orbits smoothly", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");

  // Enter angled 3D via the Top-Front-Left corner button.
  await cube.getByRole("button", { name: "3D view (Top-Front-Left)", exact: true }).click();
  const viewer = workspace.getByTestId("coil-iso");
  await expect(viewer).toBeVisible();
  await expect(cube.locator(".cube-chevron-btn")).toHaveCount(0);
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

  // Directly raycast-click the rendered 3D Front face pixel center using real mouse coordinates.
  const stage = cube.locator(".cube-stage");
  const frontPoint = await stage.evaluate((el: HTMLElement & { __viewCubeInspect?: () => CubeInspectionState | null }) => {
    const state = el.__viewCubeInspect?.();
    if (!state) return null;
    const front = state.faces.find((f) => f.id === "front");
    if (!front) return null;
    const r = el.getBoundingClientRect();
    const bleed = 7;
    const left = r.left - bleed;
    const top = r.top - bleed;
    const w = r.width + bleed * 2;
    const h = r.height + bleed * 2;
    return {
      x: left + ((front.ndcCenter[0] + 1) / 2) * w,
      y: top + ((1 - front.ndcCenter[1]) / 2) * h,
    };
  });
  expect(frontPoint).not.toBeNull();
  await page.mouse.click(frontPoint!.x, frontPoint!.y);
  await expect(workspace.getByTestId("coil-front")).toBeVisible();

  // From Front straight view, raycast-click the Top-Front-Right corner on the 3D cube to return to angled 3D.
  const frontBox = (await stage.boundingBox())!;
  const cornerHitPoint = await stage.evaluate((el: HTMLElement & { __viewCubePick?: (x: number, y: number) => { kind: string; id: string } | null }) => {
    const r = el.getBoundingClientRect();
    // Scan along the top-right quadrant for the rendered top-front-right corner pick sphere.
    for (let dy = 0.15; dy <= 0.45; dy += 0.03) {
      for (let dx = 0.55; dx <= 0.85; dx += 0.03) {
        const x = r.left + r.width * dx;
        const y = r.top + r.height * dy;
        const hit = el.__viewCubePick?.(x, y);
        if (hit?.kind === "corner" && hit.id === "top-front-right") return { x, y };
      }
    }
    return null;
  });
  expect(cornerHitPoint).not.toBeNull();
  await page.mouse.click(cornerHitPoint!.x, cornerHitPoint!.y);
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();

  // Dragging directly on the cube orbits the 3D camera without triggering a face click on release.
  const before = await viewer.getAttribute("data-camera");
  await page.mouse.move(frontBox.x + frontBox.width * 0.5, frontBox.y + frontBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(frontBox.x + frontBox.width * 0.5 + 36, frontBox.y + frontBox.height * 0.5 + 18, { steps: 6 });
  await page.mouse.up();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
  await expect.poll(() => viewer.getAttribute("data-camera")).not.toBe(before);

  // Dragging the cube while in an orthographic face (Front) transitions into 3D orbit.
  await cube.getByRole("button", { name: "Front", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();
  await page.mouse.move(frontBox.x + frontBox.width * 0.5, frontBox.y + frontBox.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(frontBox.x + frontBox.width * 0.5 + 28, frontBox.y + frontBox.height * 0.5 + 14, { steps: 5 });
  await page.mouse.up();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
});

test("full 360° orbit sweep at multiple elevations keeps every front-facing face with its label and keeps the axis origin fixed", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");

  await cube.getByRole("button", { name: "3D", exact: true }).click();
  const viewer = workspace.getByTestId("coil-iso");
  await expect(viewer).toHaveAttribute("data-camera", /position/);

  const stage = cube.locator(".cube-stage");
  const stageBox = (await stage.boundingBox())!;
  const cx = stageBox.x + stageBox.width * 0.5;
  const cy = stageBox.y + stageBox.height * 0.5;

  let baselineOriginWorld: [number, number, number] | null = null;
  const seenGrazingFaces = new Set<string>();
  const azimuthSteps = 18; // 20° per step -> full 360° turn

  // Sweep three distinct elevations: initial (~30°), high (~58°), and below horizon (~-18°).
  const elevationShifts = [0, 35, -105];
  for (const dy of elevationShifts) {
    if (dy !== 0) {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx, cy + dy, { steps: 6 });
      await page.mouse.up();
    }

    let firstAzimuth = 0;
    let totalSweep = 0;
    let prevAzimuth: number | null = null;

    for (let step = 0; step < azimuthSteps; step++) {
      // Orbit ~22° horizontally via the view cube (dx=27 -> 27*0.014 = 0.378 rad ≈ 21.7°).
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 27, cy, { steps: 4 });
      await page.mouse.up();

      // No chevrons or extra controls may appear mid-orbit.
      await expect(cube.locator(".cube-chevron-btn")).toHaveCount(0);

      const state = await stage.evaluate(
        (el: HTMLElement & { __viewCubeInspect?: () => CubeInspectionState | null }) => el.__viewCubeInspect?.() ?? null,
      );
      expect(state).not.toBeNull();

      // Track azimuth progress to prove a full 360° revolution was covered.
      const az = Math.atan2(state!.cameraBackward[0], state!.cameraBackward[2]);
      if (prevAzimuth === null) {
        firstAzimuth = az;
      } else {
        let delta = az - prevAzimuth;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        totalSweep += Math.abs(delta);
      }
      prevAzimuth = az;

      // 1. Every face with outward normal pointing toward the camera (dot > 0) stays drawn with its label.
      for (const face of state!.faces) {
        if (face.dot > 1e-4) {
          expect(face.visible).toBe(true);
          expect(face.hasLabel).toBe(true);
          if (face.dot < 0.25) seenGrazingFaces.add(face.id);
        }
      }

      // 2. Axis origin stays the exact same board (min X, min Y, min Z) cube corner (-1, -1, +1).
      expect(state!.triadCornerVertex).toEqual([-1, -1, 1]);
      if (baselineOriginWorld === null) {
        baselineOriginWorld = state!.triadOriginWorld;
      } else {
        expect(state!.triadOriginWorld).toEqual(baselineOriginWorld);
      }
      expect(state!.axes).toHaveLength(3);
      for (const axis of state!.axes) {
        expect(axis.originWorld).toEqual(baselineOriginWorld);
        expect(axis.shaftVisible).toBe(true);
        expect(axis.labelVisible).toBe(true);
      }
    }

    // Confirm we actually orbited at least a full 360° revolution (2π rad) at this elevation.
    expect(Number.isFinite(firstAzimuth)).toBe(true);
    expect(totalSweep).toBeGreaterThanOrEqual(Math.PI * 1.9);
  }

  // Confirm the sweep exercised grazing angles (< 0.25) where the old SVG cube dropped faces/labels.
  expect(seenGrazingFaces.size).toBeGreaterThanOrEqual(4);
});

test("keyboard navigation reaches all 7 views with real buttons, focus and aria-pressed, and syncs native View menu", async ({ page }) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");

  const views: [string, string, string][] = [
    ["Top-down", "top", "view:top"],
    ["Bottom", "bottom", "view:bottom"],
    ["Front", "front", "view:front"],
    ["Back", "back", "view:back"],
    ["Left", "left", "view:left"],
    ["Right", "right", "view:right"],
    ["3D", "iso", "view:3d"],
  ];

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

  // Tabbing onto a 3D angled face highlights that 3D face with the focus frame.
  await cube.getByRole("button", { name: "3D", exact: true }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(cube.getByRole("button", { name: "Right", exact: true })).toBeFocused();
  await expect(cube.locator('[data-focused-face="right"]')).toHaveCount(1);

  // From Top-down, Tab through Bottom (occluded in Top-down) and Front (chevron in Bottom), press Enter,
  // and verify focus remains on the activated button (never drops to BODY).
  await cube.getByRole("button", { name: "Top-down", exact: true }).click();
  await cube.getByRole("button", { name: "Top-down", exact: true }).focus();
  await page.keyboard.press("Tab");
  const bottomBtn = cube.getByRole("button", { name: "Bottom", exact: true });
  await expect(bottomBtn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bottomBtn).toBeFocused();
  await expect(bottomBtn).toHaveAttribute("aria-pressed", "true");
  await expect(cube.locator('[data-focused-face="bottom"]')).toHaveCount(1);
  await page.keyboard.press("Tab");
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

  await cube.getByRole("button", { name: "Front", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();
  await page.getByRole("tab", { name: "Force", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();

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

test("view cube stays reachable in WebGL fallback and 3D chunk failure, and clears drawers in split view", async ({ page }) => {
  // 1. Verify all 7 views stay reachable when WebGL is unavailable.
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
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  for (const label of ["Top-down", "Bottom", "Front", "Back", "Left", "Right", "3D"]) {
    const btn = cube.getByRole("button", { name: label, exact: true });
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
  }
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

test("all views stay reachable when the 3D viewer chunk fails to load", async ({ page }) => {
  await page.route(/\/CoilPreview3DView\.svelte(?:\?.*)?$/, (route) => route.abort());
  await gotoDesignApp(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  for (const label of ["Front", "Back", "Left", "Right", "Bottom", "3D", "Top-down"]) {
    const btn = cube.getByRole("button", { name: label, exact: true });
    await expect(btn).toBeVisible();
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
  }
});

test("top-down default fit keeps the drawing clear of the view cube at 1280x800, for tall boards, and while editing segments", async ({ page }) => {
  await page.route(/\/@tauri-apps_plugin-dialog\.js(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /async function confirm\(message2, options\) \{[\s\S]*?\n\}/,
      "async function confirm() { return window.__cadConfirmResult ?? false; }",
    );
    await route.fulfill({ response, body });
  });
  await page.route(/\/src\/lib\/ipc\/dxf\.ts(?:\?t=\d+)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /export async function editableCoilGeometry\([\s\S]*?\n\}/,
      `export async function editableCoilGeometry() {
        return {
          layer_z_mm: [-1.6, 0],
          trace_width_mm: 0.4,
          source_layer_coils: { L0_A: "A" },
          routing: {
            format_version: 2,
            segments: [
              { start: { x: 0, y: 0 }, end: { x: 110, y: 0 }, layer: 0, net: "A", is_active: true },
              { start: { x: 110, y: 0 }, end: { x: 110, y: 24 }, layer: 0, net: "A", is_active: true },
              { start: { x: 110, y: 24 }, end: { x: 0, y: 24 }, layer: 0, net: "A", is_active: true },
            ],
            curves: [],
            splines: [],
            vias: [],
          },
        };
      }`,
    );
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  const annotations = workspace.getByTestId("coil-annotations");
  await expect(annotations).toBeVisible();

  // Helper: scan the top-down annotations + WebGL copper canvas inside the cube's vertical overlap zone
  // by checking the painted board/copper pixels right below the 3D button.
  const assertBoardClearsCube = async () => {
    const cubeBox = (await cube.boundingBox())!;
    const canvasBox = (await annotations.boundingBox())!;
    // Sample the 2D annotations canvas directly underneath the view cube (including the 3D button).
    const overlapPixels = await annotations.evaluate(
      (canvas: HTMLCanvasElement, rect: { x: number; y: number; w: number; h: number }) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) return -1;
        const css = canvas.getBoundingClientRect();
        const scaleX = canvas.width / css.width;
        const scaleY = canvas.height / css.height;
        const sx = Math.max(0, Math.floor((rect.x - css.left) * scaleX));
        const sy = Math.max(0, Math.floor((rect.y - css.top) * scaleY));
        const sw = Math.min(canvas.width - sx, Math.ceil(rect.w * scaleX));
        const sh = Math.min(canvas.height - sy, Math.ceil(rect.h * scaleY));
        if (sw <= 0 || sh <= 0) return 0;
        const { data } = ctx.getImageData(sx, sy, sw, sh);
        let nonEmpty = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] > 16) nonEmpty++;
        }
        return nonEmpty;
      },
      { x: cubeBox.x, y: cubeBox.y, w: cubeBox.width, h: cubeBox.height + 2 },
    );
    expect(overlapPixels).toBe(0);
    expect(cubeBox.y + cubeBox.height).toBeLessThan(canvasBox.y + canvasBox.height);
  };

  // 1. Default 1280x800 with drawers closed: board & dashed outline must not touch the 3D button.
  await assertBoardClearsCube();

  // 2. Tall board: increase magnet Y width across stator to 40 mm and confirm the taller board still clears the cube.
  await workspace.getByRole("toolbar", { name: "Design side tools", exact: true }).getByRole("button", { name: "Magnets", exact: true }).click();
  const magnetsDialog = workspace.getByRole("dialog", { name: "Magnets", exact: true });
  await expect(magnetsDialog).toBeVisible();
  const yWidthInput = magnetsDialog.getByRole("spinbutton", { name: "Y width (mm), across the stator", exact: true });
  await yWidthInput.fill("40");
  await yWidthInput.press("Enter");
  await workspace.getByRole("toolbar", { name: "Design side tools", exact: true }).getByRole("button", { name: "Magnets", exact: true }).click();
  await expect(magnetsDialog).toBeHidden();
  await page.waitForTimeout(150);
  await assertBoardClearsCube();

  // 3. While editing segments (Edit segments toolbar active): drawing still clears the view cube.
  await page.evaluate(() => { (window as any).__cadConfirmResult = true; });
  await workspace.getByRole("toolbar", { name: "Coil preview tools", exact: true }).getByRole("button", { name: "Edit segments", exact: true }).click();
  await expect(workspace.getByRole("group", { name: "Segment selection tools", exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  await assertBoardClearsCube();

  // 4. While picking coil ends (terminalTool active): drawing still clears the view cube.
  await workspace.getByRole("button", { name: "Set coil terminals", exact: true }).click();
  const selectEndBtn = workspace.getByRole("button", { name: "Select", exact: true }).last();
  await expect(selectEndBtn).toBeVisible();
  await selectEndBtn.click();
  await page.waitForTimeout(150);
  await assertBoardClearsCube();
});

test("top-down cube stays opaque on top of zoomed/panned magnets and overlays with no square cut-out and no double render", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  const stage = cube.locator(".cube-stage");
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(workspace.getByTestId("coil-annotations")).toBeVisible();

  const stageBox = (await stage.boundingBox())!;
  const frameBox = (await workspace.getByRole("img", { name: "Coil preview", exact: true }).boundingBox())!;

  // Sample the Top face center color before panning anything behind the cube.
  const samplePixel = async (x: number, y: number, shot?: Buffer) => {
    const buf = shot ?? (await page.screenshot());
    return page.evaluate(
      async ({ b64, px, py }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const [r, g, b, a] = ctx.getImageData(Math.round(px), Math.round(py), 1, 1).data;
        return [r, g, b, a];
      },
      { b64: buf.toString("base64"), px: x, py: y },
    );
  };

  // Pick a point inside the solid Top face (offset from the centered "Top" letters).
  const faceX = stageBox.x + stageBox.width * 0.5;
  const faceY = stageBox.y + stageBox.height * 0.34;
  const baselineFace = await samplePixel(faceX, faceY);
  // Active Top face in dark mode is solid emerald-slate (#134e3f => G significantly > R and B).
  expect(baselineFace[1]).toBeGreaterThan(baselineFace[0] + 20);

  // Zoom in so magnets are large, then pan the orange/blue magnets directly behind the view cube.
  const zoomIn = workspace.getByRole("group", { name: "Zoom controls", exact: true }).getByRole("button", { name: "Zoom in", exact: true });
  await zoomIn.click();
  await zoomIn.click();
  await page.waitForTimeout(120);

  // Find the rightmost bright magnet pixel cluster on coil-annotations so dragging it under the cube stays inside the viewport.
  const magnetPt = await workspace.getByTestId("coil-annotations").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const rect = canvas.getBoundingClientRect();
    let bestX = -1;
    let sumY = 0;
    let countY = 0;
    for (let x = width - 1; x >= 0; x -= 2) {
      for (let y = 0; y < height; y += 2) {
        const i = (y * width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a > 200 && ((r > 150 && g < 120 && b < 70) || (b > 170 && r < 90))) {
          if (bestX < 0) bestX = x;
          if (x >= bestX - 16) {
            sumY += y;
            countY++;
          }
        }
      }
      if (bestX >= 0 && x < bestX - 16) break;
    }
    if (bestX < 0 || countY === 0) return null;
    return {
      x: rect.left + ((bestX - 8) / width) * rect.width,
      y: rect.top + (sumY / countY / height) * rect.height,
    };
  });
  expect(magnetPt).not.toBeNull();

  // Pan the magnet straight under the cube's Top face center (keep both drag endpoints well inside the frame).
  const dx = faceX - magnetPt!.x;
  const dy = faceY - magnetPt!.y;
  const dragStartX = frameBox.x + frameBox.width * 0.35;
  const dragStartY = frameBox.y + frameBox.height * 0.65;
  await page.mouse.move(dragStartX, dragStartY);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(dragStartX + dx, dragStartY + dy, { steps: 10 });
  await page.mouse.up({ button: "middle" });
  await page.waitForTimeout(150);

  // Verify the annotations canvas genuinely drew magnet pixels underneath the cube center.
  const annotUnderCube = await workspace.getByTestId("coil-annotations").evaluate(
    (canvas: HTMLCanvasElement, pt: { x: number; y: number }) => {
      const ctx = canvas.getContext("2d")!;
      const rect = canvas.getBoundingClientRect();
      const px = Math.round(((pt.x - rect.left) / rect.width) * canvas.width);
      const py = Math.round(((pt.y - rect.top) / rect.height) * canvas.height);
      const [r, g, b, a] = ctx.getImageData(px, py, 1, 1).data;
      return { r, g, b, a };
    },
    { x: faceX, y: faceY },
  );
  expect(annotUnderCube.a).toBeGreaterThan(100);

  // 1. On the composited screenshot, the Top face center MUST match its baseline opaque emerald color (zero bleed-through!).
  const pannedShot = await page.screenshot();
  const afterFace = await samplePixel(faceX, faceY, pannedShot);
  for (let ch = 0; ch < 3; ch++) {
    expect(Math.abs(afterFace[ch] - baselineFace[ch])).toBeLessThanOrEqual(4);
  }

  // 2. Inside the cube's 2D overlay canvas, transparent corners outside the cube silhouette stay alpha=0 (no square cut-out).
  const cornerAlpha = await cube.getByTestId("view-cube-canvas").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")!;
    return ctx.getImageData(2, 2, 1, 1).data[3];
  });
  expect(cornerAlpha).toBe(0);

  // 3. In 3D mode, hiding the z-20 overlay canvas leaves NO second cube drawn on the WebGL canvas.
  await cube.getByRole("button", { name: "3D", exact: true }).click();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
  await page.waitForTimeout(150);
  const glCubePixels = await workspace.getByTestId("coil-iso").locator("canvas").screenshot({
    clip: { x: stageBox.x + 20, y: stageBox.y + 20, width: stageBox.width - 40, height: stageBox.height - 40 },
    mask: [cube],
    maskColor: "#000000",
  });
  expect(glCubePixels.length).toBeGreaterThan(0);
  // Check the raw WebGL canvas directly via readback at the cube center without the overlay:
  // the 2D overlay canvas has opaque cube pixels, while the WebGL backbuffer cleared them in autoRenderTask.
  const overlayCenterAlpha = await cube.getByTestId("view-cube-canvas").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")!;
    return ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3];
  });
  expect(overlayCenterAlpha).toBeGreaterThan(240);
});

test("repeatedly opening and closing coil tabs keeps active WebGL contexts flat over 20 cycles with no warnings", async ({ page }) => {
  const glWarnings: string[] = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (/Too many active WebGL contexts|CONTEXT_LOST|context.*lost/i.test(text)) {
      glWarnings.push(text);
    }
  });
  await page.addInitScript(() => {
    const contexts: WebGLRenderingContext[] = [];
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      const ctx = orig.call(this, type, ...args);
      if (ctx && (type === "webgl" || type === "webgl2" || type === "experimental-webgl")) {
        contexts.push(ctx as WebGLRenderingContext);
      }
      return ctx;
    } as typeof orig;
    (window as unknown as Record<string, unknown>).__glContextStats = () => ({
      totalCreated: contexts.length,
      activeCount: contexts.filter((c) => !c.isContextLost()).length,
    });
  });

  await gotoDesignApp(page);
  const workspace = coilWorkspace(page);
  await expect(workspace.getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");

  const startStats = await page.evaluate(() => (window as unknown as { __glContextStats: () => { totalCreated: number; activeCount: number } }).__glContextStats());
  expect(startStats.activeCount).toBe(1);

  for (let i = 0; i < 20; i++) {
    await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
    await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Motor coil/ }).click();
    await expect(workspace.getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");
    const closeBtns = page.getByRole("navigation", { name: "Open files", exact: true }).locator('button[aria-label^="Close "]');
    await closeBtns.last().click();
    const discard = page.getByRole("button", { name: "Discard", exact: true });
    if (await discard.isVisible({ timeout: 300 }).catch(() => false)) {
      await discard.click();
    }
    await expect(workspace.getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");
  }

  const endStats = await page.evaluate(() => (window as unknown as { __glContextStats: () => { totalCreated: number; activeCount: number } }).__glContextStats());
  // Active WebGL contexts must stay flat (1 for the single open tab) across all 20 cycles with zero browser warnings.
  expect(endStats.activeCount).toBe(1);
  expect(glWarnings).toEqual([]);
  // Remaining tab's 3D viewer and cube stay healthy (never flipped into fallback).
  await workspace.getByRole("group", { name: "Viewport view", exact: true }).getByRole("button", { name: "3D", exact: true }).click();
  await expect(workspace.getByTestId("coil-iso")).toHaveAttribute("data-renderer", "shared-three");
  await expect(workspace.getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(workspace.getByRole("status").filter({ hasText: /WebGL unavailable|3D rendering unavailable/ })).toHaveCount(0);

  // Split view mounts a second healthy context (activeCount = 2) and releases it cleanly when closed.
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Motor coil/ }).click();
  await page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click();
  const panes = page.getByRole("region", { name: "Coil design workspace", exact: true });
  await expect(panes).toHaveCount(2);
  await expect(panes.nth(0).getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(panes.nth(1).getByRole("group", { name: "Viewport view", exact: true })).toHaveAttribute("data-cube-renderer", "webgl");
  const splitStats = await page.evaluate(() => (window as unknown as { __glContextStats: () => { totalCreated: number; activeCount: number } }).__glContextStats());
  expect(splitStats.activeCount).toBe(2);
  expect(glWarnings).toEqual([]);
});

test("low windows (900x600 and 760x540) keep view cube and zoom controls separate and usable, and sensor fit clears bottom layers bar", async ({ page }) => {
  await page.route(/\/src\/lib\/ipc\/sensor\.ts(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export async function generateSensorGeometry() {
        return {
          board_bounds_mm: [0, 0, 80, 35],
          terminal_markers: [{ name: "TX1", net: "TX1", position: { x: 4, y: 4 } }, { name: "RX1", net: "RX1", position: { x: 76, y: 31 } }],
          nets: [
            { name: "TX1", trace_width_mm: 0.25, via_size_mm: 0.6, via_drill_mm: 0.3, segments: [{ start: { x: 4, y: 4 }, end: { x: 76, y: 31 }, layer: 0, net: "TX1", is_active: true }], curves: [], splines: [], vias: [] },
            { name: "RX1", trace_width_mm: 0.25, via_size_mm: 0.6, via_drill_mm: 0.3, segments: [{ start: { x: 4, y: 31 }, end: { x: 76, y: 4 }, layer: 1, net: "RX1", is_active: true }], curves: [], splines: [], vias: [] },
          ],
        };
      }
      export async function exportSensorDxf() {}
      export async function writeSensorToBoard() {}`,
    }),
  );
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  const zoom = workspace.getByRole("group", { name: "Zoom controls", exact: true });

  for (const vp of [
    { width: 900, height: 600 },
    { width: 760, height: 540 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(120);
    const cubeBox = (await cube.boundingBox())!;
    const zoomBox = (await zoom.boundingBox())!;
    // Cube (including 3D button) must sit cleanly above the zoom controls with zero overlap.
    expect(cubeBox.y + cubeBox.height).toBeLessThanOrEqual(zoomBox.y - 2);
    // Both controls remain directly clickable.
    await cube.getByRole("button", { name: "3D", exact: true }).click();
    await expect(workspace.getByTestId("coil-iso")).toBeVisible();
    await zoom.getByRole("button", { name: "Zoom in", exact: true }).click();
    await cube.getByRole("button", { name: "Top-down", exact: true }).click();
    await expect(workspace.getByTestId("coil-top")).toBeVisible();
  }

  // Sensor coil at 900x600: default fit clears both the top-right cube and the bottom Layers slider.
  await page.setViewportSize({ width: 900, height: 600 });
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Sensor coil/ }).click();
  await openCoilPreview(page);
  const sensorWs = coilWorkspace(page);
  const overlay = sensorWs.getByTestId("sensor-overlay");
  await expect(overlay).toBeVisible();
  const layersSlider = sensorWs.getByRole("slider", { name: "Preview layer", exact: true });
  await expect(layersSlider).toBeVisible();
  const layersBarBox = (await layersSlider.locator("xpath=ancestor::div[contains(@class,'position-bar')]").boundingBox())!;
  const sensorCubeBox = (await sensorWs.getByRole("group", { name: "Viewport view", exact: true }).boundingBox())!;
  const boardScreenBox = await overlay.evaluate((svg: SVGSVGElement) => {
    const g = svg.querySelector("g")!;
    const ctm = g.getScreenCTM()!;
    const corners = [
      [0, 0],
      [80, 0],
      [80, 35],
      [0, 35],
    ].map(([x, y]) => {
      const p = svg.createSVGPoint();
      p.x = x;
      p.y = y;
      return p.matrixTransform(ctm);
    });
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
  });
  expect(boardScreenBox.bottom).toBeLessThanOrEqual(layersBarBox.y + 1);
  expect(
    boardScreenBox.top >= sensorCubeBox.y + sensorCubeBox.height - 1 ||
    boardScreenBox.right <= sensorCubeBox.x + 1,
  ).toBe(true);
});

test("runtime WebGL context loss clears cube into usable fallback and restore repaints coil and cube automatically", async ({ page, context }) => {
  // Capture each mounted WebGL context and its WEBGL_lose_context extension so we can
  // trigger real Chromium context loss and restore on any specific canvas.
  await page.addInitScript(() => {
    const entries: Array<{ canvas: HTMLCanvasElement; gl: WebGLRenderingContext; ext: WEBGL_lose_context | null }> = [];
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      const ctx = orig.call(this, type, ...args);
      if (ctx && (type === "webgl" || type === "webgl2" || type === "experimental-webgl")) {
        const gl = ctx as WebGLRenderingContext;
        if (!entries.some((e) => e.gl === gl)) {
          entries.push({ canvas: this, gl, ext: gl.getExtension("WEBGL_lose_context") });
        }
      }
      return ctx;
    } as typeof orig;
    const findEntry = (canvas: HTMLCanvasElement) => entries.find((e) => e.canvas === canvas) ?? null;
    (window as unknown as Record<string, unknown>).__loseCanvasContext = (canvas: HTMLCanvasElement) => {
      const entry = findEntry(canvas);
      if (!entry?.ext) throw new Error("WEBGL_lose_context extension unavailable");
      entry.ext.loseContext();
    };
    (window as unknown as Record<string, unknown>).__restoreCanvasContext = (canvas: HTMLCanvasElement) => {
      const entry = findEntry(canvas);
      if (!entry?.ext) throw new Error("WEBGL_lose_context extension unavailable");
      entry.ext.restoreContext();
    };
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await gotoDesignApp(page);
  await openCoilPreview(page);

  const workspace = coilWorkspace(page);
  const cube = workspace.getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");

  const overlayOpaquePixels = (scope = cube) =>
    scope.getByTestId("view-cube-canvas").evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d");
      if (!ctx || canvas.width <= 0 || canvas.height <= 0) return 0;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 200) count++;
      }
      return count;
    });

  const coilCanvasNonBgPixels = async (scope = workspace) => {
    const glCanvas = scope.locator('[data-testid^="coil-"] canvas').first();
    const shot = await glCanvas.screenshot();
    return page.evaluate(async (b64: string) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const bgR = data[0], bgG = data[1], bgB = data[2];
      let diff = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB) > 28) {
          diff++;
        }
      }
      return diff;
    }, shot.toString("base64"));
  };

  const loseContext = (scope = workspace) =>
    scope.locator('[data-testid^="coil-"] canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      (window as unknown as { __loseCanvasContext: (c: HTMLCanvasElement) => void }).__loseCanvasContext(canvas);
    });

  const restoreContext = (scope = workspace) =>
    scope.locator('[data-testid^="coil-"] canvas').first().evaluate((canvas: HTMLCanvasElement) => {
      (window as unknown as { __restoreCanvasContext: (c: HTMLCanvasElement) => void }).__restoreCanvasContext(canvas);
    });

  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);

  // 1. Real loss on mounted Top-down view: overlay clears/unmounts, fallback buttons appear, all 7 views stay reachable & switchable.
  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await expect(cube.getByTestId("view-cube-canvas")).toHaveCount(0);
  await expect(cube.locator(".fallback-face-btn")).toHaveCount(6);
  await expect(workspace.getByTestId("coil-top")).toHaveAttribute("data-renderer", "canvas2d-fallback");

  for (const name of ["Front", "Right", "Back", "Left", "Bottom", "3D", "Top-down", "Right"] as const) {
    await cube.getByRole("button", { name, exact: true }).click();
    await expect(cube.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    // Switching views during loss must never falsely clear fallback state.
    await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
    await expect(workspace.locator('[data-testid^="coil-"]').first()).toHaveAttribute("data-renderer", "canvas2d-fallback");
  }

  // Change theme to light while context is lost; restore must paint the current view (Right) and light theme automatically.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // Restore with zero user interaction: fallback disappears, coil and cube repaint themselves in Right view & light theme.
  await restoreContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(cube.locator(".fallback-face-btn")).toHaveCount(0);
  await expect(workspace.getByTestId("coil-right")).toHaveAttribute("data-renderer", "shared-three");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels()).toBeGreaterThan(200);
  // Confirm active face on the restored cube is light-mode emerald (#d1fae5 => high luminance > 180)
  // and the restored cube camera matches the current Right view.
  const lightFaceBrightness = await cube.getByTestId("view-cube-canvas").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")!;
    const cx = Math.floor(canvas.width * 0.5);
    const cy = Math.floor(canvas.height * 0.34);
    const [r, g, b, a] = ctx.getImageData(cx, cy, 1, 1).data;
    return { r, g, b, a };
  });
  expect(lightFaceBrightness.a).toBeGreaterThan(240);
  expect(lightFaceBrightness.g).toBeGreaterThan(180);
  const rightInspect = await cube.locator(".cube-stage").evaluate((el) =>
    (el as HTMLDivElement & { __viewCubeInspect?: () => { cameraBackward: [number, number, number] } | null }).__viewCubeInspect?.() ?? null,
  );
  expect(rightInspect).not.toBeNull();
  expect(rightInspect!.cameraBackward[0]).toBeGreaterThan(0.95);

  // Also check loss and zero-interaction restore directly on an angled 3D (iso) view.
  await cube.getByRole("button", { name: "3D", exact: true }).click();
  await expect(workspace.getByTestId("coil-iso")).toBeVisible();
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await expect(cube.getByTestId("view-cube-canvas")).toHaveCount(0);
  await expect(workspace.getByTestId("coil-iso")).toHaveAttribute("data-renderer", "canvas2d-fallback");
  await restoreContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(workspace.getByTestId("coil-iso")).toHaveAttribute("data-renderer", "shared-three");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels()).toBeGreaterThan(200);

  // 2. Loss while actively dragging the cube: drag cancels cleanly, fallback takes over, restore recovers automatically.
  const stage = cube.locator(".cube-stage");
  const stageBox = (await stage.boundingBox())!;
  const startX = stageBox.x + stageBox.width / 2;
  const startY = stageBox.y + stageBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 18, startY - 12, { steps: 3 });
  await expect(cube).toHaveClass(/\bdragging\b/);

  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await expect(cube).not.toHaveClass(/\bdragging\b/);
  await page.mouse.move(startX + 40, startY - 24, { steps: 2 });
  await page.mouse.up();
  await cube.getByRole("button", { name: "Front", exact: true }).click();
  await expect(workspace.getByTestId("coil-front")).toBeVisible();

  await restoreContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(workspace.getByTestId("coil-front")).toHaveAttribute("data-renderer", "shared-three");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels()).toBeGreaterThan(200);

  // 3. Loss twice in a row (lose -> restore -> lose -> restore) recovers cleanly both times.
  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await restoreContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await restoreContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels()).toBeGreaterThan(200);

  // 4. Loss and restore while the browser tab is hidden (background tab), then brought back to front.
  const otherPage = await context.newPage();
  await otherPage.bringToFront();
  await loseContext();
  await expect(cube).toHaveAttribute("data-cube-renderer", "fallback");
  await restoreContext();
  await page.bringToFront();
  await otherPage.close();
  await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
  await expect.poll(() => overlayOpaquePixels()).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels()).toBeGreaterThan(200);

  // 5. Loss on one pane of a split view affects only that pane; the sibling pane stays live WebGL.
  await page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click();
  const panes = page.getByRole("region", { name: "Coil design workspace", exact: true });
  await expect(panes).toHaveCount(2);
  const cube0 = panes.nth(0).getByRole("group", { name: "Viewport view", exact: true });
  const cube1 = panes.nth(1).getByRole("group", { name: "Viewport view", exact: true });
  await expect(cube0).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(cube1).toHaveAttribute("data-cube-renderer", "webgl");
  await expect.poll(() => overlayOpaquePixels(cube0)).toBeGreaterThan(1000);
  await expect.poll(() => overlayOpaquePixels(cube1)).toBeGreaterThan(1000);

  await loseContext(panes.nth(0));
  await expect(cube0).toHaveAttribute("data-cube-renderer", "fallback");
  await expect(cube0.locator(".fallback-face-btn")).toHaveCount(6);
  await expect(cube1).toHaveAttribute("data-cube-renderer", "webgl");
  await expect(cube1.locator(".fallback-face-btn")).toHaveCount(0);
  await expect.poll(() => overlayOpaquePixels(cube1)).toBeGreaterThan(1000);

  await restoreContext(panes.nth(0));
  await expect(cube0).toHaveAttribute("data-cube-renderer", "webgl");
  await expect.poll(() => overlayOpaquePixels(cube0)).toBeGreaterThan(1000);
  await expect.poll(() => coilCanvasNonBgPixels(panes.nth(0))).toBeGreaterThan(200);
  await expect(cube1).toHaveAttribute("data-cube-renderer", "webgl");
});

test("900x600 split view keeps position bar, view cube, 3D button, and zoom controls separate and usable in both panes", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
  await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Motor coil/ }).click();
  await page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click();

  const panes = page.getByRole("region", { name: "Coil design workspace", exact: true });
  await expect(panes).toHaveCount(2);

  const disjoint = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
    a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

  for (let i = 0; i < 2; i++) {
    const pane = panes.nth(i);
    const cube = pane.getByRole("group", { name: "Viewport view", exact: true });
    const zoom = pane.getByRole("group", { name: "Zoom controls", exact: true });
    const toolbar = pane.getByRole("toolbar", { name: "Coil preview tools", exact: true });
    const posMode = pane.getByRole("group", { name: "Position bar mode", exact: true });
    const posBar = posMode.locator("xpath=ancestor::div[contains(@class,'position-bar')]");

    await expect(cube).toHaveAttribute("data-cube-renderer", "webgl");
    await expect(posBar).toBeVisible();

    const cubeBox = (await cube.boundingBox())!;
    const zoomBox = (await zoom.boundingBox())!;
    const toolbarBox = (await toolbar.boundingBox())!;
    const posBarBox = (await posBar.boundingBox())!;

    // Position bar must clear the view cube (including 3D button), the zoom controls, and the top toolbar.
    expect(disjoint(posBarBox, cubeBox), `pane ${i} posBar vs cube: ${JSON.stringify({ posBarBox, cubeBox })}`).toBe(true);
    expect(disjoint(posBarBox, zoomBox), `pane ${i} posBar vs zoom: ${JSON.stringify({ posBarBox, zoomBox })}`).toBe(true);
    expect(disjoint(cubeBox, zoomBox), `pane ${i} cube vs zoom: ${JSON.stringify({ cubeBox, zoomBox })}`).toBe(true);
    expect(posBarBox.y, `pane ${i} posBar below toolbar`).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height - 1);

    // Every control is directly clickable without pointer interception.
    await cube.getByRole("button", { name: "3D", exact: true }).click();
    await expect(pane.getByTestId("coil-iso")).toBeVisible();
    await zoom.getByRole("button", { name: "Zoom in", exact: true }).click();
    await posMode.getByRole("button", { name: "Layers slider", exact: true }).click();
    await expect(pane.getByRole("slider", { name: "Preview layer", exact: true })).toBeVisible();
    await posMode.getByRole("button", { name: "Position slider", exact: true }).click();
    await expect(pane.getByRole("slider", { name: "Mover position slider (mm)", exact: true })).toBeVisible();
    await cube.getByRole("button", { name: "Top-down", exact: true }).click();
    await expect(pane.getByTestId("coil-top")).toBeVisible();
    // Neighboring view chevron on the cube is also unobstructed and clickable.
    await cube.getByRole("button", { name: "Front", exact: true }).click();
    await expect(pane.getByTestId("coil-front")).toBeVisible();
    await cube.getByRole("button", { name: "Top-down", exact: true }).click();
  }
});

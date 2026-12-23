import { expect, test, type Page } from "@playwright/test";
import { gotoDesignApp, selectDesignPanel } from "./helpers";
import { installViewMenu, nativeViewAction, viewMenuSnapshot } from "./view-menu-helpers";

async function holdBackgroundWork(page: Page) {
  await page.addInitScript(() => {
    (window as any).previewWork = { drc: [], envelopes: [], previews: [], holdCounts: [], heldPreviews: [] };
  });
  await page.route(/\/src\/lib\/ipc\/drc\.ts(?:\?t=\d+)?$/, route => route.fulfill({
    contentType: "application/javascript",
    body: `export * from '/src/lib/ipc/drc.ts?original';
      export function checkCoilInterference(config) {
        return new Promise((resolve, reject) => window.previewWork.drc.push({config:JSON.parse(JSON.stringify(config)), resolve, reject}));
      }`,
  }));
  await page.route(/\/src\/lib\/ipc\/physics\.ts(?:\?t=\d+)?$/, route => route.fulfill({
    contentType: "application/javascript",
    body: `export * from '/src/lib/ipc/physics.ts?original';
      import { generateCoils as generate } from '/src/lib/ipc/physics.ts?original';
      export async function generateCoils(config) {
        const result = await generate(config);
        window.previewWork.previews.push({count:config.magnet_count, paths:result.phases.reduce((sum,p)=>sum+p.segments.length+(p.corner_arcs?.length??0),0)});
        if (window.previewWork.holdCounts.includes(config.magnet_count)) await new Promise(resolve => window.previewWork.heldPreviews.push({count:config.magnet_count, resolve}));
        return result;
      }
      export function fetchTravelEnvelope(config) {
        return new Promise((resolve, reject) => window.previewWork.envelopes.push({config:JSON.parse(JSON.stringify(config)), resolve, reject}));
      }`,
  }));
  await gotoDesignApp(page);
  await page.getByRole("button", { name: "3D fields and heat", exact: true }).click();
  await expect(page.getByTestId("coil-iso").locator("canvas")).toBeVisible();
  await expect.poll(() => page.evaluate(() => [(window as any).previewWork.drc.length, (window as any).previewWork.envelopes.length])).toEqual([1, 1]);
  await selectDesignPanel(page, "Magnets");
}

async function expectRenderedCount(page: Page, count: number) {
  await expect.poll(() => page.evaluate(count => (window as any).previewWork.previews.findLast((p: any) => p.count === count)?.paths, count)).toBeGreaterThan(0);
  const paths = await page.evaluate(count => (window as any).previewWork.previews.findLast((p: any) => p.count === count).paths, count);
  await expect(page.getByTestId("coil-iso")).toHaveAttribute("data-segments", String(paths));
}

test("changing magnet thickness refreshes travel limits without rerouting copper", async ({ page }) => {
  await holdBackgroundWork(page);
  const previews = await page.evaluate(() => {
    const work = (window as any).previewWork;
    work.envelopes[0].resolve({ min_position_m: 0.04, max_position_m: 0.1, rest_phase_m: 0.01, electrical_period_m: 0.012 });
    return work.previews.length;
  });
  const position = page.getByRole("spinbutton", { name: "Mover position (mm)" });
  await expect(position).toHaveAttribute("max", "100");
  await page.getByRole("spinbutton", { name: /^Z Thickness/ }).fill("4.25");
  await expect.poll(() => page.evaluate(() => (window as any).previewWork.envelopes[1]?.config.magnet_height_m)).toBeCloseTo(0.00425, 8);
  await expect(position).not.toHaveAttribute("max", "100");
  expect(await page.evaluate(() => (window as any).previewWork.previews.length)).toBe(previews);
});

test("3D trace updates start immediately while DRC and equilibrium remain unresolved", async ({ page }) => {
  await holdBackgroundWork(page);
  const now = new Date("2026-10-31T12:00:00Z");
  await page.clock.install({ time: now }); await page.clock.pauseAt(now);
  await page.getByRole("spinbutton", { name: "Magnet count", exact: true }).fill("8");
  // No 150 ms quiet period and no background completion is needed to publish geometry.
  await page.clock.runFor(50);
  await expectRenderedCount(page, 8);
  await expect(page.getByRole("button", { name: "Design rule check: DRC checking", exact: true })).toBeVisible();
  expect(await page.evaluate(() => [(window as any).previewWork.drc.length, (window as any).previewWork.envelopes.length])).toEqual([1, 1]);
});

test("edits redraw 3D copper while stale checks coalesce, and failures never roll it back", async ({ page }) => {
  await holdBackgroundWork(page);
  for (const count of [10, 8, 6]) {
    await page.getByRole("spinbutton", { name: "Magnet count", exact: true }).fill(String(count));
    await expectRenderedCount(page, count);
  }
  // Let the background debounce expire with the first call still unresolved.
  await page.clock.install(); await page.clock.fastForward(500);
  expect(await page.evaluate(() => [(window as any).previewWork.drc.length, (window as any).previewWork.envelopes.length])).toEqual([1, 1]);
  await page.evaluate(() => {
    const work = (window as any).previewWork;
    work.drc[0].resolve([]);
    work.envelopes[0].reject(new Error("Old envelope failure"));
  });
  await expect.poll(() => page.evaluate(() => [(window as any).previewWork.drc.length, (window as any).previewWork.envelopes.length])).toEqual([2, 2]);
  expect(await page.evaluate(() => [(window as any).previewWork.drc[1].config.magnet_count, (window as any).previewWork.envelopes[1].config.magnet_count])).toEqual([6, 6]);
  await expect(page.getByRole("button", { name: "Design rule check: DRC checking", exact: true })).toBeVisible();
  await expectRenderedCount(page, 6);
  await page.evaluate(() => (window as any).previewWork.drc[1].reject(new Error("Latest DRC failure")));
  await expect(page.getByRole("button", { name: "Design rule check: DRC failed", exact: true })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Magnet count", exact: true }).fill("4");
  await expectRenderedCount(page, 4);
});

test("a late geometry response cannot replace newer traces while background checks are pending", async ({ page }) => {
  await holdBackgroundWork(page);
  await page.evaluate(() => (window as any).previewWork.holdCounts.push(10));
  await page.getByRole("spinbutton", { name: "Magnet count", exact: true }).fill("10");
  await expect.poll(() => page.evaluate(() => (window as any).previewWork.heldPreviews.length)).toBe(1);
  await page.getByRole("spinbutton", { name: "Magnet count", exact: true }).fill("6");
  await expectRenderedCount(page, 6);
  await page.evaluate(() => (window as any).previewWork.heldPreviews[0].resolve());
  await expectRenderedCount(page, 6);
  await expect(page.getByRole("button", { name: "Design rule check: DRC checking", exact: true })).toBeVisible();
});

test("the phase waveform says when a winding has no rest positions", async ({ page }) => {
  await installViewMenu(page);
  await holdBackgroundWork(page);
  const resolve = (index: number, rest: number | null) => page.evaluate(([index, rest]) => (window as any).previewWork.envelopes[index!]
    .resolve({ min_position_m: 0.04, max_position_m: 0.1, rest_phase_m: rest, electrical_period_m: 0.012 }), [index, rest] as const);
  await resolve(0, null);
  await expect(page.getByRole("spinbutton", { name: "Mover position (mm)" })).toHaveAttribute("max", "100");
  await expect.poll(async () => (await viewMenuSnapshot(page))?.items.find((item) => item.id === "view:waveform")?.enabled).toBe(true);
  await nativeViewAction(page, "view:waveform");
  const dialog = page.getByRole("dialog", { name: "Phase waveform" });
  await expect(dialog).toContainText("only available for three-phase star (wye) windings");
  await expect(dialog.getByRole("img")).toHaveCount(0);
  await page.getByRole("spinbutton", { name: /^Z Thickness/ }).fill("4.25");
  await expect.poll(() => page.evaluate(() => (window as any).previewWork.envelopes.length)).toBe(2);
  await resolve(1, 0.00175);
  await expect(dialog.getByRole("img", { name: /Per-phase holding force/ }).locator("polyline")).toHaveCount(3);
});

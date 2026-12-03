import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { gotoDesignApp, openCoilPreview } from "./helpers";

/**
 * Mover screenshot tooling (kata 8tc4).
 *
 * Captures the app at the min and max mover-position slider endpoints so
 * the magnet position can be VERIFIED VISUALLY against the copper band —
 * the field-verification loop for the travel-envelope endpoint spec
 * (kata xb16 / 5c7r).
 *
 * Run with: `pnpm shot:mover` (desktop-tauri project, 1280×800).
 * Output: the run's Playwright artifacts, or MOVER_SCREENSHOT_DIR when set.
 *
 * The browser build uses a fixed mock travel envelope. The test checks the
 * estimated-travel warning, the 75 mm sweep, and the physical mover bounds
 * printed at each endpoint.
 */

const MOVER_BLOCK = 'div[aria-label="Mover position"]';
// Bits UI slider thumb (kata 2npg): a span with role="slider" carrying the
// accessible name — no native <input type="range"> anymore.
const SLIDER = `${MOVER_BLOCK} [role="slider"][aria-label="Mover position slider (mm)"]`;
const READOUT = '[role="group"][aria-label="Preview status"]';

test("capture the mover at the min and max travel endpoints", async ({
  page,
}, testInfo) => {
  await gotoDesignApp(page);
  await openCoilPreview(page);
  const slider = page.locator(SLIDER).first();
  await slider.waitFor({ state: "visible", timeout: 15_000 });

  // The warning distinguishes the mock travel limits from a solver result.
  await expect(
    page.getByText("Travel limits are estimated. Simulation backend unavailable.").first(),
  ).toBeVisible({ timeout: 10_000 });

  // Wait for the debounced preview/envelope stream to settle. The
  // placeholder envelope (36 → 111 mm at defaults) gives the 75 mm sweep
  // the readout prints — the readout pins below carry the assertion.
  const readout = page.locator(READOUT).first();
  await expect.poll(async () => Number(await slider.getAttribute("aria-valuemax")) - Number(await slider.getAttribute("aria-valuemin"))).toBe(75);

  const outDir = process.env.MOVER_SCREENSHOT_DIR ?? testInfo.outputDir;
  fs.mkdirSync(outDir, { recursive: true });

  const setEndpoint = async (which: "min" | "max") => {
    // Bits slider thumbs jump to the exact endpoints on Home/End (keyboard
    // a11y), so no value poking + synthetic input events are needed.
    await slider.press(which === "min" ? "Home" : "End");
  };

  const shoot = async (label: "min" | "max", expectedExtent: string) => {
    await setEndpoint(label);
    // The readout prints the drawn strip extent ("Mover extent: X - Y mm")
    // from the SAME bounds the canvas overlay draws — pin it so the number,
    // the picture and the slider can never silently disagree.
    await expect(readout).toContainText(expectedExtent, { timeout: 5000 });
    const text = ((await readout.textContent()) ?? "").replace(/\s+/g, " ").trim();
    // eslint-disable-next-line no-console
    console.log(`[mover-at-${label}] ${text}`);
    // Full page (the reflection + readouts) plus the coil canvas itself —
    // the inline CoilPreview canvas draws the magnet strip over the traces;
    // the app scrolls internally so a plain fullPage shot misses it.
    await page.screenshot({
      path: path.join(outDir, `mover-at-${label}.png`),
      fullPage: true,
    });
    const canvas = page.locator("canvas:visible").first();
    await canvas.scrollIntoViewIfNeeded();
    await canvas.screenshot({
      path: path.join(outDir, `mover-at-${label}-canvas.png`),
    });
  };

  // Frontend defaults with the placeholder envelope (36 → 111 mm), span
  // 70.5 mm (physical outer-edge span) → strip 0.8 → 71.3 mm at min,
  // 75.8 → 146.3 mm at max — readout = array centre ± span / 2.
  await shoot("min", "0.8 – 71.3 mm");
  await shoot("max", "75.8 – 146.3 mm");
});

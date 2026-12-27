import { describe, expect, it } from "vitest";
import { fitClearingChrome } from "./viewportInset";
import { fitWorldToView } from "./viewport";

const bounds = { minX: 0, minY: 0, maxX: 0.1, maxY: 0.02 };

describe("fitClearingChrome", () => {
  it("leaves drawings that already clear the toolbar, cube, and bottom bar completely untouched", () => {
    const viewW = 1000;
    const viewH = 600;
    const pad = 30;
    const natural = fitWorldToView(bounds, viewW, viewH, pad, 1);
    const fitted = fitClearingChrome(bounds, viewW, viewH, pad, 1, {
      toolbarHeight: 40,
      cubeWidth: 100,
      cubeHeight: 140,
      bottomHeight: 120,
    });
    expect(fitted).toEqual(natural);
  });

  it("reserves toolbar height when the toolbar would cover the top of the drawing", () => {
    const fitted = fitClearingChrome(bounds, 1000, 360, 0, 1, {
      toolbarHeight: 120,
      cubeWidth: 0,
      cubeHeight: 0,
      bottomHeight: 0,
    });
    const drawingTop = fitted.ty - bounds.maxY * fitted.s;
    expect(drawingTop).toBeGreaterThanOrEqual(120 - 1e-6);
  });

  it("reserves bottom bar height when the card would cover the drawing, but avoids collapsing into a sliver", () => {
    const fitted = fitClearingChrome(bounds, 1000, 360, 0, 1, {
      toolbarHeight: 0,
      cubeWidth: 0,
      cubeHeight: 0,
      bottomHeight: 120,
    });
    const drawingBottom = fitted.ty - bounds.minY * fitted.s;
    expect(drawingBottom).toBeLessThanOrEqual(360 - 120 + 1e-6);

    // When bottomHeight would leave less than 35% of the view, do not crush the drawing.
    const natural = fitWorldToView(bounds, 1000, 360, 0, 1);
    const notCrushed = fitClearingChrome(bounds, 1000, 360, 0, 1, {
      toolbarHeight: 0,
      cubeWidth: 0,
      cubeHeight: 0,
      bottomHeight: 260,
    });
    expect(notCrushed).toEqual(natural);
  });

  it("keeps a wide board at 1280x800-like proportions completely clear of the view cube and bottom bar with maximum scale", () => {
    const wideBoard = { minX: 0, minY: 0, maxX: 0.118, maxY: 0.025 };
    const fitted = fitClearingChrome(wideBoard, 670, 230, 30, 1, {
      toolbarHeight: 28,
      cubeWidth: 61,
      cubeHeight: 98,
      bottomHeight: 40,
    });
    const drawingTop = fitted.ty - wideBoard.maxY * fitted.s;
    const drawingBottom = fitted.ty - wideBoard.minY * fitted.s;
    const drawingRight = fitted.tx + wideBoard.maxX * fitted.s;
    expect(drawingTop).toBeGreaterThanOrEqual(28 - 1e-6);
    expect(drawingTop >= 98 - 1e-6 || drawingRight <= 670 - 61 + 1e-6).toBe(true);
    expect(drawingBottom).toBeLessThanOrEqual(230 - 40 + 1e-6);
  });

  it("places an ultra-wide board below the cube when full width gives a larger scale than left-of-cube", () => {
    const ultraWide = { minX: 0, minY: 0, maxX: 0.2, maxY: 0.02 };
    const fitted = fitClearingChrome(ultraWide, 670, 230, 30, 1, {
      toolbarHeight: 28,
      cubeWidth: 80,
      cubeHeight: 98,
      bottomHeight: 40,
    });
    const drawingTop = fitted.ty - ultraWide.maxY * fitted.s;
    const drawingBottom = fitted.ty - ultraWide.minY * fitted.s;
    expect(drawingTop).toBeGreaterThanOrEqual(98 - 1e-6);
    expect(drawingBottom).toBeLessThanOrEqual(230 - 40 + 1e-6);
  });

  it("does not shrink a tall narrow board that already clears the top-right cube horizontally", () => {
    const tallNarrow = { minX: 0, minY: 0, maxX: 0.03, maxY: 0.08 };
    const natural = fitWorldToView(tallNarrow, 670, 230, 30, 1);
    const fitted = fitClearingChrome(tallNarrow, 670, 230, 30, 1, {
      toolbarHeight: 28,
      cubeWidth: 61,
      cubeHeight: 98,
      bottomHeight: 0,
    });
    expect(fitted).toEqual(natural);
  });

  it("uses horizontal clearance for a tall board in a narrow pane when it preserves a larger scale than below-cube", () => {
    const tallBoard = { minX: 0, minY: 0, maxX: 0.065, maxY: 0.05 };
    const fitted = fitClearingChrome(tallBoard, 360, 280, 20, 1, {
      toolbarHeight: 30,
      cubeWidth: 80,
      cubeHeight: 130,
      bottomHeight: 0,
    });
    const drawingTop = fitted.ty - tallBoard.maxY * fitted.s;
    const drawingRight = fitted.tx + tallBoard.maxX * fitted.s;
    expect(drawingTop >= 130 - 1e-6 || drawingRight <= 360 - 80 + 1e-6).toBe(true);
    expect(fitted.s).toBeGreaterThan(3500);
  });

  it("clears both the view cube and the bottom bar while editing segments / picking terminals", () => {
    const wideBoard = { minX: 0, minY: 0, maxX: 0.1, maxY: 0.03 };
    const fitted = fitClearingChrome(wideBoard, 670, 240, 30, 1, {
      toolbarHeight: 45,
      cubeWidth: 65,
      cubeHeight: 110,
      bottomHeight: 48,
      requireBottom: true,
    });
    const drawingTop = fitted.ty - wideBoard.maxY * fitted.s;
    const drawingBottom = fitted.ty - wideBoard.minY * fitted.s;
    const drawingRight = fitted.tx + wideBoard.maxX * fitted.s;
    expect(drawingTop).toBeGreaterThanOrEqual(45 - 1e-6);
    expect(drawingTop >= 110 - 1e-6 || drawingRight <= 670 - 65 + 1e-6).toBe(true);
    expect(drawingBottom).toBeLessThanOrEqual(240 - 48 + 1e-6);
  });
});

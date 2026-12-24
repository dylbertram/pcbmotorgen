import { describe, expect, it } from "vitest";
import { bottomInsetFor, topInsetFor } from "./viewportInset";

const bounds = { minX: 0, minY: 0, maxX: 0.1, maxY: 0.02 };

describe("topInsetFor", () => {
  it("keeps the drawing centred when it already clears the top bar", () => {
    expect(topInsetFor(bounds, 1000, 600, 0, 120)).toBe(0);
  });

  it("reserves top bar height when the bar would cover the top of the drawing", () => {
    // Centred in 360 px the drawing starts at y=80, behind a 120 px top bar.
    expect(topInsetFor(bounds, 1000, 360, 0, 120)).toBe(120);
  });

  it("does not squeeze the drawing into less than half the view", () => {
    expect(topInsetFor(bounds, 1000, 360, 0, 200)).toBe(0);
  });
});

describe("bottomInsetFor", () => {
  it("keeps the drawing centred when it already clears the card", () => {
    // 1000 px wide: the drawing is 200 px tall, so it ends at 400 of 600.
    expect(bottomInsetFor(bounds, 1000, 600, 0, 120)).toBe(0);
  });

  it("reserves the card's height when the card would cover the drawing", () => {
    // Centred in 360 px the drawing ends at 280, under a card starting at 240.
    expect(bottomInsetFor(bounds, 1000, 360, 0, 120)).toBe(120);
  });

  it("does not squeeze the drawing into less than half the view", () => {
    expect(bottomInsetFor(bounds, 1000, 360, 0, 200)).toBe(0);
  });
});

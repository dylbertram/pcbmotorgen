import { describe, expect, it } from "vitest";
import { DESIGN_PANELS, isDesignPanel, isLeftPanel, sideDrawerWidth } from "./previewPanels";

describe("preview panel placement", () => {
  it("places each design panel on the left", () => {
    for (const { id } of DESIGN_PANELS) {
      expect(isDesignPanel(id)).toBe(true);
      expect(isLeftPanel(id)).toBe(true);
    }
  });

  it("distinguishes other left panels from right panels and no panel", () => {
    for (const id of ["terminals", "driver"] as const) {
      expect(isDesignPanel(id)).toBe(false);
      expect(isLeftPanel(id)).toBe(true);
    }
    for (const id of ["layers", "fields", null] as const) {
      expect(isDesignPanel(id)).toBe(false);
      expect(isLeftPanel(id)).toBe(false);
    }
  });

  it("scales design drawers proportionally in split panes and gives fields 256px", () => {
    expect(sideDrawerWidth(null, 1280)).toBe(0);
    expect(sideDrawerWidth("routing", 1280)).toBe(400);
    expect(sideDrawerWidth("routing", 637)).toBeCloseTo(286.65, 2);
    expect(sideDrawerWidth("routing", 390)).toBe(258);
    expect(sideDrawerWidth("fields", 1280)).toBe(256);
    expect(sideDrawerWidth("layers", 1280)).toBe(240);
  });
});

import { describe, expect, it } from "vitest";
import { warningClasses, warningFieldLabel, warningLabel } from "./preflightWarning";

describe("warningClasses", () => {
  it("returns a distinct tailwind triple per severity", () => {
    const error = warningClasses("error");
    const warning = warningClasses("warning");
    const info = warningClasses("info");
    expect(error).toContain("rose");
    expect(warning).toContain("amber");
    expect(info).toContain("sky");
    const set = new Set([error, warning, info]);
    expect(set.size).toBe(3);
  });
});

describe("warningLabel", () => {
  it("formats each severity in sentence case", () => {
    expect(warningLabel("error")).toBe("Error");
    expect(warningLabel("warning")).toBe("Warning");
    expect(warningLabel("info")).toBe("Info");
  });
});

describe("warningFieldLabel", () => {
  it("maps backend field keys to plain labels", () => {
    expect(warningFieldLabel("num_layers")).toBe("Copper layers");
    expect(warningFieldLabel("active_area_length_m")).toBe("Active length");
    expect(warningFieldLabel("board_width_m")).toBe("Board width");
    expect(warningFieldLabel("design_rules")).toBe("Design rules");
    expect(warningFieldLabel("trace_width_mm")).toBe("Trace width");
    expect(warningFieldLabel("custom_field")).toBe("Custom field");
    expect(warningFieldLabel(null)).toBeNull();
  });
});

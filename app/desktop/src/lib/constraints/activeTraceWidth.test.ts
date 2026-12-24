import { describe, expect, it } from "vitest";
import cases from "../testFixtures/automaticTraceWidths.json";
import { automaticTraceWidth, braidClearanceWidthMm, type ActiveTraceWidthInput } from "./activeTraceWidth";

const BASE: ActiveTraceWidthInput = {
  magnet_cross_width_mm: 10, pole_pitch_mm: 6, phases: 3, num_layers: 4,
  routing_pattern: "infinity-braid", routing_params: { num_strands: 4, connection: 2 },
  trace_width_mm: 0.127, min_space_mm: 0.127, min_via_drill_mm: 0.2, min_via_annular_ring_mm: 0.1,
};

describe("automatic active trace width", () => {
  // The native test automatic_trace_widths_keep_the_braid_clear runs the
  // design-rule check on the same widths.
  it.each(cases)("matches the checked width for $num_strands strands on $num_layers layers, magnets $magnet_cross_width_mm mm", (c) => {
    expect(automaticTraceWidth({
      ...BASE, magnet_cross_width_mm: c.magnet_cross_width_mm, pole_pitch_mm: c.electrical_pitch_mm / 2, num_layers: c.num_layers,
      routing_params: { num_strands: c.num_strands, connection: c.connection, pole_matched: c.pole_matched },
      trace_width_mm: c.trace_width_mm, min_space_mm: c.min_space_mm, min_via_drill_mm: c.via_drill_mm,
    })).toEqual({ widthMm: c.width_mm, widened: c.widened });
  });

  it("is 1.5 times the magnet width for the default design", () => {
    expect(automaticTraceWidth(BASE)).toEqual({ widthMm: 15, widened: false });
  });

  it("falls back to the magnets when no width can clear the strands", () => {
    const crowded = { ...BASE, routing_params: { num_strands: 40, connection: 2 } };
    expect(braidClearanceWidthMm(crowded)).toBeNull();
    expect(automaticTraceWidth(crowded)).toEqual({ widthMm: 15, widened: false });
  });

  it("only widens the braid, and stays inside the field limits", () => {
    expect(automaticTraceWidth({ ...BASE, routing_pattern: "quad-stack", magnet_cross_width_mm: 2 })).toEqual({ widthMm: 3, widened: false });
    expect(automaticTraceWidth({ ...BASE, magnet_cross_width_mm: 200 }).widthMm).toBe(80);
    expect(automaticTraceWidth({ ...BASE, routing_pattern: "quad-stack", magnet_cross_width_mm: Number.NaN }).widthMm).toBe(1);
  });
});

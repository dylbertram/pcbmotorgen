import { describe, expect, it } from "vitest";
import { coilJobKey } from "./coilJobKey";
import type { CadGeometry } from "../types";
import type { VisualizationInput } from "../types/simulationVisualization";

const geometry = { layer_z_mm: [0], trace_width_mm: 0.2 } as CadGeometry;
const input = { config: { magnet_count: 6 }, drive: {}, cadGeometry: null, moverPositionM: 0.01 } as unknown as VisualizationInput;

describe("coilJobKey", () => {
  it("ignores the mover, which does not change the coils' own field", () => {
    expect(coilJobKey({ ...input, moverPositionM: 0.02 }, geometry)).toBe(coilJobKey(input, geometry));
  });
  it("changes with the design, the drive and the copper", () => {
    const key = coilJobKey(input, geometry);
    expect(coilJobKey({ ...input, config: { ...input.config, magnet_count: 7 } }, geometry)).not.toBe(key);
    expect(coilJobKey({ ...input, drive: { ...input.drive, pwm_hz: 1 } } as VisualizationInput, geometry)).not.toBe(key);
    expect(coilJobKey(input, { ...geometry, trace_width_mm: 0.3 })).not.toBe(key);
  });
});

import { describe, expect, it } from "vitest";
import type { BackplaneAnalysis, BackplaneStack, MagneticState } from "../types/backplane";
import { backplaneAlerts } from "./backplaneAlerts";

const state = (flux_overload: number): MagneticState => ({
  mu_initial: 2500, bsat_t: 0.45, mu_effective: 2500, mu_incremental: 2500, linear_peak_b_t: 0.2, linear_mean_b_t: 0.2,
  mean_b_t: 0.2, peak_b_t: 0.2, flux_overload, required_thickness_m: null, mnzn_thickness_m: null,
});
const analysis = (layers: number[], housing: number | null = null) =>
  ({ layer_states: layers.map(state), housing_state: housing === null ? null : state(housing), warnings: [] }) as unknown as BackplaneAnalysis;
const stack = (layers: number, housing = false): BackplaneStack => ({
  layers: Array.from({ length: layers }, () => ({ material: "mn_zn_ferrite" as const, thickness_m: 0.002 })),
  housing: housing ? { material: "aluminum6061", thickness_m: 0.003, gap_m: 0.001 } : null,
});

describe("backplane alerts", () => {
  it("stays quiet without results or trouble", () => {
    expect(backplaneAlerts(stack(1), null, null)).toEqual([]);
    expect(backplaneAlerts(null, analysis([2]), null)).toEqual([]);
    expect(backplaneAlerts(stack(1), analysis([1]), { net_thrust_n: 3 })).toEqual([]);
  });
  it("names each saturated part and how far over it is", () => {
    expect(backplaneAlerts(stack(2, true), analysis([0.5, 1.44], 2), null)).toEqual([
      "Layer 2 saturates (1.4× the flux it can carry).", "Housing saturates (2.0× the flux it can carry).",
    ]);
  });
  it("ignores layer results that belong to another stack", () => {
    expect(backplaneAlerts(stack(2), analysis([3]), null)).toEqual([]);
  });
  it("reports drag larger than thrust", () => {
    expect(backplaneAlerts(stack(1), analysis([0.5]), { net_thrust_n: -1 })).toEqual(["Drag exceeds thrust at the target speed."]);
  });
});

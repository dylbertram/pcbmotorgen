import { describe, expect, it } from "vitest";
import { fetchTravelEnvelope } from "../ipc";
import {
  PLACEHOLDER_TRAVEL_ENVELOPE,
  isPlaceholderEnvelope,
} from "./travelEnvelopePlaceholder";
import { ConfigStore } from "../stores/config.svelte";
import { MotionStore } from "../stores/motion.svelte";
import { stripBoundsDomainMm } from "../geometry/moverBounds";

describe("envelope consumption chain", () => {
  // PLACEHOLDER REFERENCE PINS (kata ab30) — the mock IPC returns the shared
  // fixed placeholder, whose numbers are the rounded output of the authority
  // (crates/pcbmotorgen-simulation `equilibrium::routed_travel`) for the
  // default design, whose copper spans [0, 155.5] mm.
  // If these numbers move, the placeholder literal was edited and the
  // dev-mode screenshots shift with it.
  it("placeholder mock envelope drives MotionStore bounds and keeps the warning visible", async () => {
    const config = new ConfigStore();
    const ipc = config.toIpc();
    const env = await fetchTravelEnvelope(ipc);
    // The mock is a fixed literal, NOT computed: it IS the shared constant.
    expect(isPlaceholderEnvelope(env)).toBe(true);
    expect(env).toBe(PLACEHOLDER_TRAVEL_ENVELOPE);
    expect(env.min_position_m).toBeCloseTo(0.03525, 10);
    expect(env.max_position_m).toBeCloseTo(0.12025, 10);
    expect(env.rest_phase_m).toBeCloseTo(0.00175, 10);
    expect(env.electrical_period_m).toBeCloseTo(0.012, 10);

    const motion = new MotionStore(config);
    // Before any envelope: placeholder bounds (35.25/120.25 mm) + warning raised.
    expect(motion.moverMinMm).toBeCloseTo(35.25, 3);
    expect(motion.moverMaxMm).toBeCloseTo(120.25, 3);
    expect(motion.envelopeWarning).not.toBeNull();
    expect(motion.envelopeWarning?.message).toContain(
      "Travel envelope unavailable — backend required",
    );

    motion.setEnvelope(env);
    // The placeholder IS what the mock returned, so the warning STAYS
    // visible — placeholder numbers are never presented as real physics.
    expect(motion.envelopeWarning).not.toBeNull();
    expect(motion.moverMinMm).toBeCloseTo(35.25, 3);
    expect(motion.moverMaxMm).toBeCloseTo(120.25, 3);
    expect(motion.restPhaseMm).toBeCloseTo(1.75, 3);
    expect(motion.electricalPeriodMm).toBeCloseTo(12, 3);

    // At either limit the outer magnet edge is flush with the copper end.
    motion.commit(motion.moverMinMm);
    expect(stripBoundsDomainMm(config, motion).startMm).toBeCloseTo(0, 6);
    expect(stripBoundsDomainMm(config, motion).endMm).toBeCloseTo(70.5, 6);

    // Keep the placeholder warning: these limits are not configuration-derived.
    motion.commit(motion.moverMaxMm);
    expect(stripBoundsDomainMm(config, motion).startMm).toBeCloseTo(85, 6);
    expect(stripBoundsDomainMm(config, motion).endMm).toBeCloseTo(155.5, 6);
  });

  it("rejects implausible envelopes (mm reported as metres) and keeps the flagged placeholder", async () => {
    const config = new ConfigStore();
    const motion = new MotionStore(config);
    // The regression from the measured-track unit bug: a 203 554 mm track
    // shipped as metres → slider max ≈ 203 554 mm. Must be rejected.
    motion.setEnvelope({
      min_position_m: 0.022,
      max_position_m: 190.0,
      rest_phase_m: 0.01,
      electrical_period_m: 0.012,
    });
    expect(motion.envelope).toBeNull();
    // Rejection is NOT silent (kata ab30): the placeholder stays active and
    // the "travel envelope unavailable" warning remains raised.
    expect(motion.usingPlaceholderEnvelope).toBe(true);
    expect(motion.envelopeWarning).not.toBeNull();
    expect(motion.moverMinMm).toBeCloseTo(35.25, 3);

    // A plausible, non-placeholder envelope installs and CLEARS the warning:
    // the bounds now come from the backend value alone.
    motion.setEnvelope({
      min_position_m: 0.04,
      max_position_m: 0.1,
      rest_phase_m: 0.01,
      electrical_period_m: 0.012,
    });
    expect(motion.envelope).not.toBeNull();
    expect(motion.usingPlaceholderEnvelope).toBe(false);
    expect(motion.envelopeWarning).toBeNull();
    expect(motion.moverMinMm).toBeCloseTo(40, 3);
    expect(motion.moverMaxMm).toBeCloseTo(100, 3);
    expect(motion.restPhaseMm).toBeCloseTo(10, 3);
  });

  it("accepts a board several times longer than a short requested travel", () => {
    // Many star openings need more periods than the travel does.
    const config = new ConfigStore();
    config.magnet_count = 2;
    config.desired_travel_mm = 5;
    const motion = new MotionStore(config);
    motion.setEnvelope({ min_position_m: 0.005_25, max_position_m: 0.06, rest_phase_m: 0.001, electrical_period_m: 0.012 });
    expect(motion.envelopeWarning).toBeNull();
    expect(motion.moverMaxMm).toBeCloseTo(60, 3);
  });

  it("keeps real limits when the winding has no rest positions", () => {
    const motion = new MotionStore(new ConfigStore());
    motion.setEnvelope({ min_position_m: 0.04, max_position_m: 0.1, rest_phase_m: null, electrical_period_m: 0.012 });
    expect(motion.moverMaxMm).toBeCloseTo(100, 3);
    expect(motion.restPhaseMm).toBeNull();
    expect(motion.envelopeWarning).toBeNull();
  });

  it("installs the backend envelope and drives every consumer bound", async () => {
    // Six 6 mm magnets on 141 mm of copper, as the native command returns it.
    const config = new ConfigStore();
    config.magnet_count = 6;
    config.magnet_width_mm = 6;
    config.desired_travel_mm = 105;
    const motion = new MotionStore(config);
    motion.setEnvelope({
      min_position_m: 0.018,
      max_position_m: 0.123,
      rest_phase_m: 0.004,
      electrical_period_m: 0.012,
    });
    expect(motion.usingPlaceholderEnvelope).toBe(false);
    expect(motion.envelopeWarning).toBeNull();
    expect(motion.moverMinMm).toBeCloseTo(18, 3);
    expect(motion.moverMaxMm).toBeCloseTo(123, 3);

    motion.commit(motion.moverMaxMm);
    expect(stripBoundsDomainMm(config, motion).startMm).toBeCloseTo(105, 3);
    expect(stripBoundsDomainMm(config, motion).endMm).toBeCloseTo(141, 3);
    expect(motion.moverMaxMm - motion.moverMinMm).toBeCloseTo(105, 3);
  });
});

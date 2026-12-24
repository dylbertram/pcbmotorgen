/**
 * Shared mover-position state for the coil preview.
 *
 * Owned by the document session and shared by its preview and motion controls,
 * so changing position keeps the magnet overlay synchronized.
 *
 * The value is the CENTER of the magnet array in ABSOLUTE TRACK coordinates
 * (the routing/domain frame: the copper active area is
 * [0, active_area_length_m], no padding offset) — the same frame every
 * preview draws in. Motion input is continuous: a coreless motor has no
 * detent/cogging force.
 *
 * Travel envelope (kata ab30): the RANGE endpoints and the rest phase come
 * EXCLUSIVELY from the backend — the `travel_envelope` Tauri command backed
 * by `pcbmotorgen_simulation::equilibrium::routed_travel` (the physical
 * magnet array flush with each end of the routed copper). This store does NOT re-derive that
 * math. Until a plausible envelope is installed — and whenever the
 * browser-dev placeholder mock is active — the bounds come from the shared
 * fixed PLACEHOLDER_TRAVEL_ENVELOPE (lib/simulation/travelEnvelopePlaceholder.ts) and the
 * "travel envelope unavailable — backend required" warning is raised via
 * `envelopeWarning`, so placeholder numbers are never mistaken for real
 * physics.
 */

import type { ConfigStore } from "./config.svelte";
import type { TravelEnvelopeDto } from "../types";
import type { Finding } from "../constraints/validation";
import {
  PLACEHOLDER_TRAVEL_ENVELOPE,
  isPlaceholderEnvelope,
} from "../simulation/travelEnvelopePlaceholder";

/** The validation warning raised while only the placeholder envelope is
 *  active. The message text is the kata ab30 contract — keep the wording. */
const ENVELOPE_PLACEHOLDER_WARNING: Finding = {
  id: "travel-envelope-unavailable",
  level: "warning",
  message:
    "Travel envelope unavailable — backend required. Showing the fixed " +
    "placeholder envelope (default design, 35.25–120.25 mm), which is not " +
    "derived from this configuration.",
};

export class MotionStore {
  /** Raw mover-centre input (mm) before clamping. */
  positionMm = $state(60);

  /**
   * Envelope installed from the backend (SI metres); null until a plausible
   * one arrives. Null ⇒ the shared placeholder is active and
   * `envelopeWarning` is raised.
   */
  envelope = $state.raw<TravelEnvelopeDto | null>(null);

  constructor(private config: ConfigStore) { }

  /**
   * Electrical period P_e (mm): one full 360° cycle = 2 pole pitches.
   * P_e is a user INPUT echoed back by the envelope, so the config remains
   * its source — this is not envelope math re-derivation.
   */
  electricalPeriodMm = $derived.by(() => this.config.pole_pitch_mm * 2);

  /**
   * The envelope currently driving the bounds: the backend value when one is
   * installed, otherwise the shared fixed placeholder. The native command
   * computes the envelope; the store does not re-derive it from config.
   */
  activeEnvelope = $derived.by(
    () => this.envelope ?? PLACEHOLDER_TRAVEL_ENVELOPE,
  );

  /**
   * Rest phase φ (mm): stable rest centres satisfy x ≡ φ (mod P_e).
   * Comes from the backend envelope, or the flagged placeholder while none
   * is installed. Null when the winding has no known rest positions.
   */
  restPhaseMm = $derived.by(() => {
    const phase = this.activeEnvelope.rest_phase_m;
    return phase === null ? null : phase * 1000;
  });

  /**
   * Leftmost allowed mover centre (mm) — from the backend envelope, or the
   * flagged placeholder. A mechanical limit, not a stable rest position.
   */
  moverMinMm = $derived(this.activeEnvelope.min_position_m * 1000);

  /**
   * Rightmost allowed mover centre (mm). The backend never inverts the
   * envelope (on a degenerate copper region max clamps to min); the
   * Math.max guard only preserves that ordering defensively — it derives no
   * geometry.
   */
  moverMaxMm = $derived.by(() =>
    Math.max(this.moverMinMm, this.activeEnvelope.max_position_m * 1000),
  );

  /**
   * True while the active bounds are the placeholder rather than a plausible
   * backend envelope — before the first envelope arrives, after a
   * sanity-gate rejection, and whenever the browser-dev mock (which returns
   * the shared placeholder constant) is the source.
   */
  usingPlaceholderEnvelope = $derived(
    this.envelope === null || isPlaceholderEnvelope(this.envelope),
  );

  /**
   * The validation warning to surface (or null): raised exactly while the
   * placeholder envelope drives the bounds, so placeholder numbers are
   * never silently presented as real physics.
   */
  envelopeWarning = $derived<Finding | null>(
    this.usingPlaceholderEnvelope ? ENVELOPE_PLACEHOLDER_WARNING : null,
  );

  /** Clamped mover centre; all consumers read this. */
  clampedPositionMm = $derived(
    Number.isFinite(this.positionMm)
      ? Math.max(this.moverMinMm, Math.min(this.moverMaxMm, this.positionMm))
      : this.moverMinMm,
  );
  /** Commit a raw position (slider or number field) into the store. */
  commit(value: number): void {
    if (!Number.isFinite(value)) return;
    this.positionMm = value;
  }

  /**
   * Install a fetched backend envelope (SI metres → internal mm).
   *
   * Sanity-gated: positions must be plausible coordinates ON this board
   * (finite, ordered, non-negative, and within ten times the requested
   * length; whole periods and star openings make short boards longer than
   * requested). A backend unit slip — e.g. millimetre geometry reported
   * as metres — would otherwise blow the slider up to ~200 000 mm and shrink
   * the CoilPreview camera to a speck. On rejection the envelope is NOT
   * installed: the placeholder stays active and `envelopeWarning` remains
   * raised, so the situation is disclosed instead of silently substituted
   * (kata ab30 — there is no TS re-derivation to fall back to any more).
   */
  setEnvelope(dto: TravelEnvelopeDto): void {
    const minMm = dto.min_position_m * 1000;
    const maxMm = dto.max_position_m * 1000;
    const domainMm = this.config.trace_total_length_mm;
    const plausible =
      Number.isFinite(minMm) &&
      Number.isFinite(maxMm) &&
      minMm >= 0 &&
      maxMm >= minMm &&
      maxMm <= domainMm * 10;
    if (!plausible) return;
    this.envelope = dto;
  }
}

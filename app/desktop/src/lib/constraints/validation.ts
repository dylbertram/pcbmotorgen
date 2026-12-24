/**
 * Cross-field design validation rules.
 *
 * These checks explain conflicts between fields without changing the last
 * committed input value. NumberField handles single-field type/range
 * blocking; these rules do not automatically repair cross-field conflicts.
 */

import { MAX_MAGNET_COUNT, MAX_PCB_LAYERS } from "../types/simulationLimits";
import { validatePcbStackup, type PcbStackupMm } from "../pcb/pcbStackup";
import { errorMessage } from "../utils/errorMessage";
import type { BackplaneStack } from "../types/backplane";
import { validateBackplaneInput } from "./backplaneValidation";

export type FindingLevel = "error" | "warning";

export interface Finding {
  id: string;
  level: FindingLevel;
  message: string;
}

/** Structural view of the config fields the validation rules consume. */
export interface DesignConfigInput {
  travel_mm: number;
  mover_span_mm: number;
  magnet_count: number;
  /** X length of one magnet (mm) — the user-facing input. The pole fill
   *  factor is DERIVED from this and the pole pitch inside the rule below. */
  magnet_width_mm: number;
  /** Electrical pitch P_e (mm); the pole pitch is τp = P_e / 2. */
  electrical_pitch_mm: number;
  min_space_mm: number;
  magnet_cross_width_mm: number;
  active_area_width_mm: number;
  num_layers: number;
  max_layers: number;
  routing_pattern: string;
  strands_per_phase: number;
  min_trace_mm: number;
  /** Nominal (actual) trace width (mm); must clear `min_trace_mm`. */
  trace_width_mm: number;
  peak_force_n: number;
  target_force_n: number;
  backplane?: BackplaneStack | null;
  pcb_stackup_mm?: PcbStackupMm | null;
}

/** Run all cross-field checks against `config`. */
export function validateDesign(config: DesignConfigInput): Finding[] {
  const next: Finding[] = validateBackplaneInput(config.backplane);
  if (config.pcb_stackup_mm) {
    try { validatePcbStackup(config.pcb_stackup_mm, config.num_layers); }
    catch (error) { next.push({ id: "pcb-stackup", level: "error", message: errorMessage(error) }); }
  }
  const travel = config.travel_mm;

  if (!Number.isFinite(travel) || travel <= 0) {
    next.push({
      id: "travel-negative",
      level: "error",
      message:
        `Travel must be greater than 0 mm ` +
        `(currently ${Number.isFinite(travel) ? `${travel.toFixed(1)} mm` : "invalid"}; ` +
        `mover span is ${config.mover_span_mm.toFixed(1)} mm).`,
    });
  }

  if (!Number.isInteger(config.magnet_count) || config.magnet_count < 2) {
    next.push({
      id: "magnet-count",
      level: "error",
      message: `Magnet count must be an integer ≥ 2 (currently ${config.magnet_count}).`,
    });
  }
  if (config.magnet_count > MAX_MAGNET_COUNT) {
    next.push({ id: "magnet-count-limit", level: "error", message: `Coreless screening supports at most ${MAX_MAGNET_COUNT} magnets.` });
  }
  if (!Number.isInteger(config.max_layers) || config.max_layers < 2 || config.max_layers % 2 !== 0 || config.max_layers > MAX_PCB_LAYERS || config.num_layers > MAX_PCB_LAYERS) {
    next.push({ id: "pcb-layer-limit", level: "error", message: `PCB layers must be even, 2–${MAX_PCB_LAYERS}. Saved geometry is unchanged.` });
  }

  if (
    config.electrical_pitch_mm <= 0 ||
    !Number.isFinite(config.electrical_pitch_mm)
  ) {
    next.push({
      id: "electrical-pitch",
      level: "error",
      message: `Electrical pitch must be greater than 0 mm (currently ${config.electrical_pitch_mm}).`,
    });
  }

  // Pole fill factor derived from the width input: k = W_m / τp —
  // the electrical pitch P_e is twice the pole pitch: τp = P_e / 2.
  const polePitchMm = config.electrical_pitch_mm / 2;
  const k = polePitchMm > 0 ? config.magnet_width_mm / polePitchMm : Number.NaN;
  if (Number.isFinite(k) && k > 1.0) {
    next.push({
      id: "magnet-fill",
      level: "error",
      message:
        `Magnet X length (${config.magnet_width_mm.toFixed(2)} mm) exceeds the ${polePitchMm.toFixed(2)} mm pole pitch. ` +
        `Set magnet X length ≤ ${polePitchMm.toFixed(2)} mm or electrical pitch ≥ ${(2 * config.magnet_width_mm).toFixed(2)} mm.`,
    });
  } else if (!Number.isFinite(k) || k < 0.5) {
    next.push({
      id: "magnet-fill",
      level: "error",
      message: polePitchMm > 0
        ? `Magnet X length (${config.magnet_width_mm.toFixed(2)} mm) gives fill factor ${Number.isFinite(k) ? k.toFixed(2) : "invalid"} ` +
          `for a ${polePitchMm.toFixed(2)} mm pole pitch; must be 0.50–1.00 (${(0.5 * polePitchMm).toFixed(2)}–${polePitchMm.toFixed(2)} mm).`
        : `Magnet X length (${config.magnet_width_mm.toFixed(2)} mm) requires a positive electrical pitch for a valid 0.50–1.00 fill factor.`,
    });
  } else if (k > 0.85) {
    next.push({
      id: "magnet-fill-leakage",
      level: "warning",
      message:
        `Fill factor ${k.toFixed(2)} is above 0.85; flux can leak between adjacent ` +
        "magnets instead of through the coils. End-to-end magnets (k = 1.00) are allowed, " +
        "with higher spatial harmonics.",
    });
  }

  if (config.magnet_cross_width_mm > config.active_area_width_mm) {
    next.push({
      id: "magnet-cross-width",
      level: "warning",
      message:
        `Magnet Y width (${config.magnet_cross_width_mm.toFixed(1)} mm) ` +
        `exceeds active trace width (${config.active_area_width_mm.toFixed(1)} mm); ` +
        "magnets will not fully couple with the copper.",
    });
  }

  if (config.num_layers < 2 || config.num_layers % 2 !== 0) {
    next.push({
      id: "layer-count",
      level: "error",
      message: `Copper layers must be even and ≥ 2 (currently ${config.num_layers}).`,
    });
  } else if (config.num_layers > config.max_layers) {
    next.push({
      id: "layer-limit",
      level: "error",
      message:
        `Copper layers (${config.num_layers}) exceed the maximum (${config.max_layers}).`,
    });
  }

  if (config.routing_pattern === "infinity-braid" && config.num_layers < 2) {
    next.push({
      id: "infinity-layer-requirement",
      level: "error",
      message: "Infinity Braid requires at least 2 copper layers.",
    });
  }

  const strandHeight = config.active_area_width_mm / Math.max(config.strands_per_phase, 1);
  const minimumStrandHeight = config.trace_width_mm + config.min_space_mm;
  if (config.strands_per_phase > 1 && strandHeight < minimumStrandHeight) {
    next.push({
      id: "strand-clearance",
      level: "warning",
      message:
        `Each strand has ${strandHeight.toFixed(2)} mm, below the ${minimumStrandHeight.toFixed(2)} mm ` +
        "needed for trace width plus gap. Reduce strands or increase active trace width.",
    });
  }

  if (!(config.trace_width_mm > 0) || config.trace_width_mm < config.min_trace_mm) {
    next.push({
      id: "trace-width",
      level: "error",
      message: !(config.trace_width_mm > 0)
        ? `Trace width (${config.trace_width_mm} mm) must be positive and at least the minimum trace width (${config.min_trace_mm} mm).`
        : `Trace width (${config.trace_width_mm} mm) must be at least the minimum trace width (${config.min_trace_mm} mm).`,
    });
  }

  if (config.peak_force_n < config.target_force_n) {
    next.push({
      id: "force-target-order",
      level: "warning",
      message: `Peak target should be at least the continuous target (${config.target_force_n.toFixed(2)} N).`,
    });
  }

  return next;
}

interface CopperPoint { x: number; y: number }
interface ImportedCopper {
  segments: { start: CopperPoint; end: CopperPoint }[];
  curves: { start: CopperPoint; end: CopperPoint }[];
}

/**
 * Centre of imported copper across travel (mm), or null without any copper
 * that makes thrust. Only copper running across the travel axis does, so the
 * centre is weighted by its extent in Y.
 */
export function importedCopperCenterMm(copper: ImportedCopper): number | null {
  let weight = 0;
  let moment = 0;
  for (const { start, end } of [...copper.segments, ...copper.curves]) {
    const across = Math.abs(end.y - start.y);
    weight += across;
    moment += across * (start.y + end.y) / 2;
  }
  return weight > 0 ? moment / weight : null;
}

/**
 * Warn when imported copper is not centred under the magnets, which sit at half
 * the active trace width.
 */
export function importedCopperOffset(
  copper: ImportedCopper, areaWidthMm: number, magnetWidthMm: number,
): Finding | null {
  const copperCentre = importedCopperCenterMm(copper);
  if (copperCentre === null) return null;
  const magnetCentre = areaWidthMm / 2;
  const offset = Math.abs(copperCentre - magnetCentre);
  if (offset <= magnetWidthMm * 0.1) return null;
  return {
    id: "imported-copper-offset",
    level: "warning",
    message: `Imported copper is centered ${offset.toFixed(1)} mm off the magnets, reducing thrust. ` +
      `Center it at Y = ${magnetCentre.toFixed(1)} mm${copperCentre > 0 ? `, or set active trace width to ${(2 * copperCentre).toFixed(1)} mm` : ""}.`,
  };
}

/** True when any rule produced an error-severity finding. */
export function hasErrors(findings: Finding[]): boolean {
  return findings.some((finding) => finding.level === "error");
}

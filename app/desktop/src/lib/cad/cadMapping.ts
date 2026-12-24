import type { CadGeometry, LinearMotorConfig } from "../types";
import { coilNamesWithPaths, phaseOf, PHASE_LABELS } from "./cadPhases";
import { PointIndex } from "../geometry/pointIndex";
import { splinePointAt } from "../geometry/curvePaths";
import { coilsMissingEnds } from "./cadTerminals";

/** How far a trace end may sit from a via centre and still connect. */
const VIA_REACH_MM = 1e-6;

/** Early UI checks. The backend repeats these before every motor workflow. */
export function cadMappingProblems(g: CadGeometry, phases: number, minimumWidth: number): string[] {
  const problems: string[] = [];
  if (!Number.isFinite(g.trace_width_mm) || g.trace_width_mm < minimumWidth || g.trace_width_mm <= 0)
    problems.push(`Imported trace width must be at least ${minimumWidth} mm.`);
  if (!g.layer_z_mm.length || !g.layer_z_mm.every(Number.isFinite)) problems.push("Set finite copper layer heights.");
  const labels = PHASE_LABELS.slice(0, phases);
  const coils = coilNamesWithPaths(g);
  const missingEnds = new Set(coilsMissingEnds(g));
  if (!coils.length) problems.push("Imported geometry has no copper.");
  for (const coil of coils) {
    if (!labels.includes(phaseOf(g, coil) ?? "")) problems.push(`Assign a configured motor phase (${labels.join(", ")}) to coil '${coil}'.`);
    if (!g.coil_terminals?.[coil] || missingEnds.has(coil)) problems.push(`Select driver and opposite ends for coil '${coil}'.`);
  }
  for (const label of labels) {
    if (!coils.some((coil) => phaseOf(g, coil) === label)) problems.push(`No imported coil is assigned to phase ${label}.`);
  }
  const endpoints = [
    ...g.routing.segments.map((s) => ({ ...s, points: [s.start, s.end] })),
    ...g.routing.curves.map((s) => ({ ...s, points: [s.start, s.end] })),
    ...(g.routing.splines ?? []).map((s) => ({ ...s, points: [splinePointAt(s, s.knots[s.degree]), splinePointAt(s, s.knots[s.control_points.length])] })),
  ];
  for (const s of endpoints) {
    if (!Number.isInteger(s.layer) || s.layer < 0 || s.layer >= g.layer_z_mm.length)
      problems.push(`Coil '${s.net}' refers to missing layer ${s.layer + 1}.`);
  }
  const traceEnds = new PointIndex<{ x: number; y: number; layer: number }>(VIA_REACH_MM);
  for (const { net, layer, points } of endpoints) {
    for (const { x, y } of points) traceEnds.add(net, x, y, { x, y, layer });
  }
  g.routing.vias.forEach((v, i) => {
    if (v.from_layer === v.to_layer) problems.push(`Via ${i + 1} must connect distinct copper layers.`);
    for (const layer of [v.from_layer, v.to_layer]) {
      if (!Number.isInteger(layer) || layer < 0 || layer >= g.layer_z_mm.length)
        problems.push(`Via ${i + 1} refers to missing layer ${layer + 1}.`);
    }
    // A through-hole barrel may join inner layers with unused outer stubs.
    const lo = Math.min(v.from_layer, v.to_layer);
    const hi = Math.max(v.from_layer, v.to_layer);
    const landed = new Set(traceEnds.near(v.net, v.position.x, v.position.y).filter((end) => end.layer >= lo && end.layer <= hi
      && Math.hypot(end.x - v.position.x, end.y - v.position.y) <= VIA_REACH_MM).map((end) => end.layer));
    if (landed.size < 2)
      problems.push(`Via ${i + 1} on coil '${v.net}' must connect trace endpoints on at least two distinct copper layers within its span.`);
  });
  return [...new Set(problems)];
}

export function assertCadMapping(g: CadGeometry | null, config: LinearMotorConfig): void {
  if (!g) return;
  const problems = cadMappingProblems(g, config.phases, config.min_trace_m * 1000);
  if (problems.length) throw new Error(problems.join(" "));
}

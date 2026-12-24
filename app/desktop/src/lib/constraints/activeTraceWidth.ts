/**
 * Width of the active traces across travel, calculated from the magnets.
 *
 * Mean thrust per root watt peaks when the traces reach past the magnets by
 * about a quarter of the magnet width on each side. The peak is flat: 1.5 times
 * the magnet width stays within 2% of it over the pitches, layer counts, strand
 * counts and air gaps measured for this rule.
 */
export const WIDTH_PER_MAGNET = 1.5;
/** Limits of the width field (mm). */
export const MIN_ACTIVE_TRACE_WIDTH_MM = 1;
export const MAX_ACTIVE_TRACE_WIDTH_MM = 80;

export interface ActiveTraceWidthInput {
  magnet_cross_width_mm: number;
  pole_pitch_mm: number;
  phases: number;
  num_layers: number;
  routing_pattern: string;
  routing_params: Record<string, number>;
  trace_width_mm: number;
  min_space_mm: number;
  min_via_drill_mm: number;
  min_via_annular_ring_mm: number;
}

/**
 * Narrowest infinity braid that keeps its clearances (mm), or null when no
 * width can. Narrow braids run flatter, which brings neighbouring strands and
 * the rows of vias at the edge closer together.
 *
 * Checked against the design-rule check through automaticTraceWidths.json.
 */
export function braidClearanceWidthMm(c: ActiveTraceWidthInput): number | null {
  const strands = Math.max(2, Math.trunc(c.routing_params.num_strands ?? 5));
  const phases = Math.max(1, c.phases);
  const step = c.pole_pitch_mm / (phases * strands);
  const pad = c.min_via_drill_mm + 2 * c.min_via_annular_ring_mm;
  // Via centre to the centreline of the next strand.
  const need = pad / 2 + c.trace_width_mm / 2 + c.min_space_mm;
  const slope = need / step;
  if (!(slope < 1)) return null;
  let width = c.pole_pitch_mm * slope / Math.sqrt(1 - slope * slope);
  const connection = Math.round(c.routing_params.connection ?? 0);
  if (connection !== 0) {
    // Leads run along the outer via rows, one row pitch apart.
    const rows = 2 * phases * strands;
    width = Math.max(width, rows * need);
    if (c.num_layers > 2) {
      // Series vias between layer pairs sit half a step beside a braid via.
      const rise = (pad + c.min_space_mm) ** 2 - (step / 2) ** 2;
      if (rise > 0) width = Math.max(width, rows * Math.sqrt(rise));
    }
  }
  return width;
}

/** The automatic width (mm), and whether clearance made it wider. */
export function automaticTraceWidth(c: ActiveTraceWidthInput): { widthMm: number; widened: boolean } {
  const clamp = (mm: number) => Math.min(MAX_ACTIVE_TRACE_WIDTH_MM, Math.max(MIN_ACTIVE_TRACE_WIDTH_MM, mm));
  // Whole tenths, rounded up so rounding never costs clearance.
  const tenths = (mm: number) => Math.ceil(mm * 10 - 1e-6) / 10;
  const fromMagnets = clamp(tenths(WIDTH_PER_MAGNET * c.magnet_cross_width_mm));
  const clear = c.routing_pattern === "infinity-braid" ? braidClearanceWidthMm(c) : null;
  if (clear === null || clear <= fromMagnets || clear > MAX_ACTIVE_TRACE_WIDTH_MM) {
    return { widthMm: Number.isFinite(fromMagnets) ? fromMagnets : MIN_ACTIVE_TRACE_WIDTH_MM, widened: false };
  }
  return { widthMm: clamp(tenths(clear)), widened: true };
}

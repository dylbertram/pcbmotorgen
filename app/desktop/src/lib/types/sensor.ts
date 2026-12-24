/** Native inductive position sensor generator and preview contracts (mm). */
import type { CadRouteCurve, CadRouteSpline } from "./dxf";
export interface SensorConfig {
  /** How far the target moves. The sensing wavelength is this plus the target length. */
  travel_mm: number;
  /** Length of the target along the travel. */
  target_length_mm: number;
  x_start_mm: number;
  amplitude_mm: number;
  turns: number;
  trace_width_mm: number;
  trace_gap_mm: number;
  min_trace_mm: number;
  min_clearance_mm: number;
  via_drill_mm: number;
  via_plating_um: number;
  via_size_mm: number;
  arc_step_mm: number;
  chip_lead_in_mm: number;
  bulge_apex_offset_mm: number;
  tx_enabled: boolean;
  rx_tx_gap_mm: number;
  tx_strand_pitch_mm: number;
  tx_corner_offset_mm: number;
  tx_trace_width_mm: number;
  tx_via_drill_mm: number;
  tx_via_size_mm: number;
}

export interface SensorPoint {
  x: number;
  y: number;
}

export interface SensorRouteSegment {
  start: SensorPoint;
  end: SensorPoint;
  layer: number;
  net: string;
  is_active: boolean;
}

export interface SensorVia {
  position: SensorPoint;
  from_layer: number;
  to_layer: number;
  net: string;
}

export interface SensorNetGeometry {
  name: string;
  segments: SensorRouteSegment[];
  curves?: CadRouteCurve[];
  splines?: CadRouteSpline[];
  vias: SensorVia[];
  via_drill_mm?: number;
  via_plating_um?: number;
  trace_width_mm: number;
  via_size_mm: number;
}

/** A lead to the sensor chip. CL1 and CL2 share the GND return. */
export interface SensorTerminal {
  name: string;
  net: string;
  position: SensorPoint;
}

export interface SensorGeometry {
  nets: SensorNetGeometry[];
  /** Ends of the leads, not physical KiCad pads. */
  terminal_markers: SensorTerminal[];
  /** Length of one sensing period. */
  period_mm?: number;
  board_bounds_mm: [number, number, number, number];
}

export const DEFAULT_SENSOR_CONFIG: SensorConfig = {
  travel_mm: 100,
  target_length_mm: 20,
  x_start_mm: 0,
  amplitude_mm: 5.66,
  turns: 2,
  trace_width_mm: 0.15,
  trace_gap_mm: 0.4,
  min_trace_mm: 0.127,
  min_clearance_mm: 0.2,
  via_drill_mm: 0.2,
  via_plating_um: 25,
  via_size_mm: 0.6,
  arc_step_mm: 0.25,
  chip_lead_in_mm: 22,
  bulge_apex_offset_mm: 2,
  tx_enabled: true,
  rx_tx_gap_mm: 16,
  tx_strand_pitch_mm: 0.45,
  tx_corner_offset_mm: 16,
  tx_trace_width_mm: 0.15,
  tx_via_drill_mm: 0.2,
  tx_via_size_mm: 0.6,
};

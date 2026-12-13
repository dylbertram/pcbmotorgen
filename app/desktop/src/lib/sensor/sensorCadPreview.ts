import type { CadGeometry, SensorConfig, SensorGeometry, SensorNetGeometry } from "../types";

export function sensorScene(sensor: SensorGeometry | null, imported: CadGeometry | null, config: SensorConfig) {
  const nets = sensor?.nets ?? [];
  const names = nets.map(n => n.name).sort();
  // Generated sensor layer zero is the front face. Keep the original indices
  // for visibility, and place the back face at the same depth as DXF export.
  const geometry: CadGeometry | null = imported ?? (nets.length ? {
    layer_z_mm: [0, -1.6],
    trace_width_mm: nets[0].trace_width_mm,
    routing: {
      format_version: 2,
      segments: nets.flatMap(n => n.segments),
      curves: nets.flatMap(n => n.curves ?? []),
      splines: nets.flatMap(n => n.splines ?? []),
      vias: nets.flatMap(n => n.vias),
    },
  } : null);
  const depths = geometry?.layer_z_mm ?? [0, -1.6];
  return {
    geometry,
    thickness: Math.max(...depths) - Math.min(...depths) || 1.6,
    layers: depths.map((_, idx) => ({ idx })),
    coils: names.map((name, idx) => ({ name, idx, colorIdx: idx })),
    sizes: new Map(nets.map(n => [n.name, {
      width: n.trace_width_mm, diameter: n.via_size_mm,
      drill: n.via_drill_mm ?? config.via_drill_mm,
      plating: (n.via_plating_um ?? config.via_plating_um) / 1000,
    }])),
  };
}

export type SensorScene = ReturnType<typeof sensorScene>;

/** Map imported CAD geometry to the sensor preview without changing its nets. */
export function cadGeometryToSensorPreview(cad: CadGeometry, viaSize: number): SensorGeometry {
  const nets = new Map<string, SensorNetGeometry>();
  const netFor = (name: string): SensorNetGeometry => {
    let net = nets.get(name);
    if (!net) {
      net = { name, segments: [], curves: [], splines: [], vias: [], trace_width_mm: cad.trace_width_mm, via_size_mm: viaSize };
      nets.set(name, net);
    }
    return net;
  };
  const points = [];
  for (const segment of cad.routing.segments) {
    netFor(segment.net).segments.push(segment);
    points.push(segment.start, segment.end);
  }
  for (const curve of cad.routing.curves) {
    netFor(curve.net).curves!.push(curve);
    points.push(curve.start, curve.mid, curve.end);
  }
  for (const spline of cad.routing.splines ?? []) {
    netFor(spline.net).splines!.push(spline);
    points.push(...spline.control_points);
  }
  for (const via of cad.routing.vias) {
    netFor(via.net).vias.push(via);
    points.push(via.position);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return {
    nets: [...nets.values()],
    terminal_markers: [],
    board_bounds_mm: points.length ? [minX, minY, maxX, maxY] : [0, 0, 1, 1],
  };
}

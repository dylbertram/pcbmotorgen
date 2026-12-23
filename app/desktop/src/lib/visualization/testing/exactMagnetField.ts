import type { FieldPreview, VisualizationRequest } from "../../types/simulationVisualization";

/** Closed-form alternating cuboid magnets, for tests only. */
type Point = [number, number, number];
export interface TestArray { pitch: number; count: number; width: number; cross: number; height: number; gap: number; board: number; br: number }
export const TEST_ARRAY: TestArray = { pitch: .006, count: 12, width: .0045, cross: .02, height: .003, gap: .0005, board: .02, br: 1.3 };

/** Field of a uniformly charged rectangle centred at the origin, times 4π. */
function sheet(x: number, y: number, z: number, a: number, b: number): Point {
  const out: Point = [0, 0, 0];
  for (const i of [0, 1]) for (const j of [0, 1]) {
    const sign = (i + j) % 2 ? -1 : 1, u = x + (i ? -a : a), v = y + (j ? -b : b), r = Math.hypot(u, v, z);
    out[0] -= sign * Math.log(r + v); out[1] -= sign * Math.log(r + u); out[2] += sign * Math.atan2(u * v, z * r);
  }
  return out;
}

export function testMagnets(mover: number, m = TEST_ARRAY): FieldPreview["magnets"] {
  return Array.from({ length: m.count }, (_, i) => ({ center_m: [mover + i * m.pitch, m.board / 2, m.gap + m.height / 2],
    size_m: [m.width, m.cross, m.height], positive_z: i % 2 === 0 }));
}

export function exactMagnetField(p: Point, mover: number, m = TEST_ARRAY): Point {
  const out: Point = [0, 0, 0];
  for (const magnet of testMagnets(mover, m)) {
    const pole = magnet.positive_z ? m.br : -m.br;
    const [x, y, z] = p.map((v, axis) => v - magnet.center_m[axis]);
    const top = sheet(x, y, z - m.height / 2, m.width / 2, m.cross / 2), bottom = sheet(x, y, z + m.height / 2, m.width / 2, m.cross / 2);
    for (let axis = 0; axis < 3; axis++) out[axis] += pole * (top[axis] - bottom[axis]) / (4 * Math.PI);
    if (Math.abs(x) < m.width / 2 && Math.abs(y) < m.cross / 2 && Math.abs(z) < m.height / 2) out[2] += pole;
  }
  return out;
}

/** What the native sampler returns for this grid. */
export function exactPreview(grid: Pick<VisualizationRequest, "bounds_m" | "counts">, mover: number): FieldPreview {
  const samples: FieldPreview["samples"] = [];
  const at = (axis: number, i: number) => grid.bounds_m[axis][0] + (grid.bounds_m[axis][1] - grid.bounds_m[axis][0]) * i / (grid.counts[axis] - 1);
  for (let z = 0; z < grid.counts[2]; z++) for (let y = 0; y < grid.counts[1]; y++) for (let x = 0; x < grid.counts[0]; x++) {
    const position_m: Point = [at(0, x), at(1, y), at(2, z)], b_t = exactMagnetField(position_m, mover);
    samples.push({ position_m, b_t, magnitude_t: Math.hypot(...b_t) });
  }
  return { method: "analytical-pm-only-xyz", scope: "test", samples, magnets: testMagnets(mover) };
}

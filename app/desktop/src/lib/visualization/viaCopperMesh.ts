import { BufferGeometry, ExtrudeGeometry, Path, Shape, Vector2, type Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ring } from "polygon-clipping";
import type { NetSize } from "./coilScene";

const VIA_RADIAL_SEGMENTS = 48;
export interface CopperPad {
  point: Vector3;
  thickness: number;
  layer: number;
  net: string;
  size?: NetSize;
}

/** One shared polygon for pads and trace cutouts, so their edges meet exactly. */
export function viaCircle(x: number, y: number, radius: number): Ring {
  const ring: Ring = Array.from({ length: VIA_RADIAL_SEGMENTS }, (_, i) => {
    const angle = i * 2 * Math.PI / VIA_RADIAL_SEGMENTS;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });
  return [...ring, ring[0]];
}

function annularSolid(x: number, z: number, innerRadius: number, outerRadius: number, bottom: number, height: number): BufferGeometry {
  const points = (radius: number) => viaCircle(x, -z, radius).slice(0, -1).map(([a, b]) => new Vector2(a, b));
  const shape = new Shape(points(outerRadius));
  shape.holes.push(new Path(points(innerRadius).reverse()));
  const geometry = new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, bottom, 0);
  return geometry;
}

function mergeAndDispose(parts: BufferGeometry[]): BufferGeometry {
  const result = parts.length ? mergeGeometries(parts)! : new BufferGeometry();
  parts.forEach(part => part.dispose());
  return result;
}

/** Annuli use their actual copper thickness and layer positions. */
export function annularPadsGeometry(pads: CopperPad[], diameter: number, drill: number): BufferGeometry {
  return mergeAndDispose(pads.map(({ point, thickness, size }) => annularSolid(point.x, point.z,
    (size?.drill ?? drill) / 2, (size?.diameter ?? diameter) / 2, point.y - thickness / 2, thickness)));
}

/** Hollow plated barrel, rather than an opaque tube spanning the bore. */
export function viaBarrelsGeometry(paths: { points: Vector3[]; size?: NetSize }[], drill: number, plating: number): BufferGeometry {
  const parts = paths.flatMap(({ points, size }) => {
    const a = points[0], b = points.at(-1);
    if (!a || !b || Math.abs(a.y - b.y) < 1e-12) return [];
    const bore = (size?.drill ?? drill) / 2;
    return [annularSolid(a.x, a.z, bore, bore + (size?.plating ?? plating), Math.min(a.y, b.y), Math.abs(a.y - b.y))];
  });
  return mergeAndDispose(parts);
}

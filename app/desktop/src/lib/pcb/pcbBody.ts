import type { CadGeometry } from "../types";
import { extent } from "../utils/extent";
import type { CoilScene } from "../visualization/coilScene";

/** Context envelope, not an exportable/manufacturing board outline. A 1 mm
 * edge allowance encloses all copper, including hidden layers and terminals. */
export function computePcbBody(geometry: CadGeometry, scene: CoilScene, thicknessMm: number, boardTopMm?: number) {
  if (!(thicknessMm > 0) || !Number.isFinite(thicknessMm)) throw new Error("PCB thickness must be positive and finite.");
  const points = [...scene.paths.flatMap(p => p.points), ...scene.vias.flatMap(v => v.points), ...scene.terminals.map(t => t.point)];
  const [lowX, highX] = extent(points.map(p => p.x)), [lowZ, highZ] = extent(points.map(p => p.z));
  const margin = scene.scale + scene.width / 2;
  const minX = lowX - margin, maxX = highX + margin;
  const minZ = lowZ - margin, maxZ = highZ + margin;
  const topMm = boardTopMm ?? Math.max(...geometry.layer_z_mm);
  return { size: [maxX - minX, thicknessMm * scene.scale, maxZ - minZ] as [number, number, number],
    position: [(minX + maxX) / 2, (topMm - thicknessMm / 2 - scene.centerMm[1]) * scene.scale, (minZ + maxZ) / 2] as [number, number, number] };
}

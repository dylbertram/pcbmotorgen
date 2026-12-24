import { Vector3 } from "three";
import { cameraBasis, type AxisCamera, type ViewMode } from "./viewCube";

export type { AxisCamera };
export type AxisView = ViewMode;

/** Board XYZ -> the renderer's X/Z-minus-Y frame -> screen directions. */
export function viewportAxes(view: AxisView, camera: AxisCamera | null) {
  const { right, up, backward } = cameraBasis(view, camera);
  return [
    { name: "X", vector: new Vector3(1, 0, 0), color: "#f87171" },
    { name: "Y", vector: new Vector3(0, 0, -1), color: "#34d399" },
    { name: "Z", vector: new Vector3(0, 1, 0), color: "#60a5fa" },
  ].map(axis => ({ name: axis.name, color: axis.color, x: axis.vector.dot(right), y: -axis.vector.dot(up), depth: axis.vector.dot(backward) }))
    // End-on axes have no useful screen direction. Hide them instead of
    // drawing a dot and label over the remaining axes.
    .filter(axis => Math.hypot(axis.x, axis.y) >= .08)
    .sort((a, b) => a.depth - b.depth);
}

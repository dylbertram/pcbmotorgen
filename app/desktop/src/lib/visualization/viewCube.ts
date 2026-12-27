import { Vector3 } from "three";

export type OrthoView = "top" | "bottom" | "front" | "back" | "left" | "right";
export type ViewMode = OrthoView | "iso";
export type Vec3 = readonly [number, number, number];
export type ChevronEdge = "top" | "bottom" | "left" | "right";

export interface AxisCamera {
  position: number[];
  target: number[];
  up?: number[];
}

export interface ViewFaceSpec {
  id: OrthoView;
  label: string;
  shortLabel: string;
  normal: Vec3;
  /** Local +X (text right) in Three.js world space. */
  u3D: Vec3;
  /** Local +Y (text down, matching canvas +Y) in Three.js world space. */
  v3D: Vec3;
  cameraUp: Vec3;
}

export interface ViewCornerSpec {
  id: string;
  label: string;
  vertex: Vec3;
  direction: [number, number, number];
}

export interface BoardAxisSpec {
  name: "X" | "Y" | "Z";
  direction: Vec3;
  darkColor: string;
  lightColor: string;
}

export interface AxisScreenDirection {
  name: "X" | "Y" | "Z";
  x: number;
  y: number;
  depth: number;
}

export const DEFAULT_ISO_DIRECTION: [number, number, number] = [12, 10, 14];

/**
 * Six orthographic cube faces in Three.js world coordinates, where board
 * (X, Y, Z) maps to Three.js (X, Z, -Y). For every face, u3D x (-v3D) = normal,
 * guaranteeing right-handed, non-mirrored face textures.
 */
export const VIEW_FACES: readonly ViewFaceSpec[] = [
  { id: "top", label: "Top-down", shortLabel: "Top", normal: [0, 1, 0], u3D: [1, 0, 0], v3D: [0, 0, 1], cameraUp: [0, 0, -1] },
  { id: "bottom", label: "Bottom", shortLabel: "Bottom", normal: [0, -1, 0], u3D: [1, 0, 0], v3D: [0, 0, -1], cameraUp: [0, 0, 1] },
  { id: "front", label: "Front", shortLabel: "Front", normal: [0, 0, 1], u3D: [1, 0, 0], v3D: [0, -1, 0], cameraUp: [0, 1, 0] },
  { id: "back", label: "Back", shortLabel: "Back", normal: [0, 0, -1], u3D: [-1, 0, 0], v3D: [0, -1, 0], cameraUp: [0, 1, 0] },
  { id: "left", label: "Left", shortLabel: "Left", normal: [-1, 0, 0], u3D: [0, 0, 1], v3D: [0, -1, 0], cameraUp: [0, 1, 0] },
  { id: "right", label: "Right", shortLabel: "Right", normal: [1, 0, 0], u3D: [0, 0, -1], v3D: [0, -1, 0], cameraUp: [0, 1, 0] },
];

export const VIEW_FACE_BY_ID: Readonly<Record<OrthoView, ViewFaceSpec>> = Object.fromEntries(
  VIEW_FACES.map((face) => [face.id, face]),
) as Record<OrthoView, ViewFaceSpec>;

/** Neighboring faces around each straight view (tied to view mode, never an angle). */
export const STRAIGHT_NEIGHBORS: Readonly<Record<OrthoView, Readonly<Record<ChevronEdge, OrthoView>>>> = {
  top: { top: "back", bottom: "front", left: "left", right: "right" },
  bottom: { top: "front", bottom: "back", left: "left", right: "right" },
  front: { top: "top", bottom: "bottom", left: "left", right: "right" },
  back: { top: "top", bottom: "bottom", left: "right", right: "left" },
  left: { top: "top", bottom: "bottom", left: "back", right: "front" },
  right: { top: "top", bottom: "bottom", left: "front", right: "back" },
};

export const VIEW_CORNERS: readonly ViewCornerSpec[] = ([-1, 1] as const).flatMap((sy) =>
  ([-1, 1] as const).flatMap((sz) =>
    ([-1, 1] as const).map((sx) => {
      const yName = sy > 0 ? "Top" : "Bottom";
      const zName = sz > 0 ? "Front" : "Back";
      const xName = sx > 0 ? "Right" : "Left";
      return {
        id: `${yName.toLowerCase()}-${zName.toLowerCase()}-${xName.toLowerCase()}`,
        label: `3D view (${yName}-${zName}-${xName})`,
        vertex: [sx, sy, sz] as const,
        direction: [12 * sx, 10 * sy, 14 * sz] as [number, number, number],
      };
    }),
  ),
);

/** Board (X_min, Y_min, Z_min) corner in Three.js cube space = (-1, -1, +1). */
export const TRIAD_ORIGIN: Vec3 = [-1, -1, 1];

/** Fixed board axes starting at TRIAD_ORIGIN and running along its three cube edges. */
export const BOARD_AXES: readonly BoardAxisSpec[] = [
  { name: "X", direction: [1, 0, 0], darkColor: "#f87171", lightColor: "#b91c1c" },
  { name: "Y", direction: [0, 0, -1], darkColor: "#34d399", lightColor: "#047857" },
  { name: "Z", direction: [0, 1, 0], darkColor: "#60a5fa", lightColor: "#1d4ed8" },
];

export function isViewMode(value: string | undefined): value is ViewMode {
  return value === "top" || value === "bottom" || value === "front" || value === "back" || value === "left" || value === "right" || value === "iso";
}

export function defaultCameraDirection(view: ViewMode): [number, number, number] {
  if (view === "iso") return [...DEFAULT_ISO_DIRECTION];
  const n = VIEW_FACE_BY_ID[view].normal;
  return [n[0], n[1], n[2]];
}

export function defaultCameraUp(view: ViewMode): [number, number, number] {
  if (view === "iso") return [0, 1, 0];
  const up = VIEW_FACE_BY_ID[view].cameraUp;
  return [up[0], up[1], up[2]];
}

export function cameraBasis(view: ViewMode, camera: AxisCamera | null): {
  right: Vector3;
  up: Vector3;
  backward: Vector3;
} {
  const fallbackDir = defaultCameraDirection(view);
  let backward = camera
    ? new Vector3().fromArray(camera.position).sub(new Vector3().fromArray(camera.target))
    : new Vector3().fromArray(fallbackDir);
  if (backward.lengthSq() < 1e-12) backward = new Vector3().fromArray(fallbackDir);
  backward.normalize();

  const refUp = new Vector3().fromArray(camera?.up ?? defaultCameraUp(view));
  if (refUp.lengthSq() < 1e-12) refUp.set(0, 1, 0);
  else refUp.normalize();

  let right = refUp.clone().cross(backward);
  if (right.lengthSq() < 1e-8) {
    // Degenerate camera up nearly parallel to view axis: fall back to a perpendicular axis.
    const fallbackUp = Math.abs(backward.y) > 0.9 ? new Vector3(0, 0, -Math.sign(backward.y || 1)) : new Vector3(0, 1, 0);
    right = fallbackUp.cross(backward);
  }
  right.normalize();
  const up = backward.clone().cross(right).normalize();
  return { right, up, backward };
}

/**
 * Screen-space projection of all three board axes (X, Y, Z) with no angle
 * threshold — every axis is always reported regardless of viewing angle.
 */
export function computeAxisDirections(view: ViewMode, camera: AxisCamera | null): AxisScreenDirection[] {
  const { right, up, backward } = cameraBasis(view, camera);
  return BOARD_AXES.map((axis) => {
    const v = new Vector3().fromArray(axis.direction);
    return {
      name: axis.name,
      x: v.dot(right),
      y: -v.dot(up),
      depth: v.dot(backward),
    };
  });
}

/** Whether a face's outward normal points toward the camera (exact front-face sign). */
export function isFaceFrontFacing(id: OrthoView, view: ViewMode, camera: AxisCamera | null): boolean {
  const { backward } = cameraBasis(view, camera);
  const n = VIEW_FACE_BY_ID[id].normal;
  return n[0] * backward.x + n[1] * backward.y + n[2] * backward.z > 0;
}

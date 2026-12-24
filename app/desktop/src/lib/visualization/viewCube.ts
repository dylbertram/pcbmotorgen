import { Vector3 } from "three";

export type OrthoView = "top" | "bottom" | "front" | "back" | "left" | "right";
export type ViewMode = OrthoView | "iso";
export type Vec3 = readonly [number, number, number];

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
  /** Local +Y (text down, matching SVG +Y) in Three.js world space. */
  v3D: Vec3;
  cameraUp: Vec3;
}

export interface ViewCornerSpec {
  id: string;
  label: string;
  vertex: Vec3;
  direction: [number, number, number];
}

export interface ProjectedFace {
  id: OrthoView;
  label: string;
  shortLabel: string;
  depth: number;
  showText: boolean;
  points: string;
  center: [number, number];
  box: { left: number; top: number; width: number; height: number };
  clipPath: string;
  textTransform: string;
  shade: number;
}

export type ChevronEdge = "top" | "bottom" | "left" | "right";

export interface ProjectedChevron {
  id: OrthoView;
  label: string;
  edge: ChevronEdge;
  x: number;
  y: number;
  points: string;
}

export interface ProjectedCorner {
  id: string;
  label: string;
  direction: [number, number, number];
  x: number;
  y: number;
  depth: number;
}

export interface ProjectedAxis {
  name: "X" | "Y" | "Z";
  color: string;
  x: number;
  y: number;
  depth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lx: number;
  ly: number;
  inFront: boolean;
}

export interface ViewCubeProjection {
  faces: ProjectedFace[];
  chevrons: ProjectedChevron[];
  corners: ProjectedCorner[];
  occludedFaces: ViewFaceSpec[];
  axes: ProjectedAxis[];
  origin: [number, number];
  ortho: boolean;
}

export const DEFAULT_ISO_DIRECTION: [number, number, number] = [12, 10, 14];

/**
 * Six orthographic cube faces in Three.js world coordinates, where board
 * (X, Y, Z) maps to Three.js (X, Z, -Y). For every face, u3D x (-v3D) = normal,
 * guaranteeing a positive 2D text Jacobian determinant whenever normal . camBack > 0.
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

/** Board (X_min, Y_min, Z_min) in Three.js space = (-1, -1, +1). */
const TRIAD_ORIGIN = new Vector3(-1, -1, 1);

const BOARD_AXES: readonly { name: "X" | "Y" | "Z"; vector: Vector3; color: string }[] = [
  { name: "X", vector: new Vector3(1, 0, 0), color: "#f87171" },
  { name: "Y", vector: new Vector3(0, 0, -1), color: "#34d399" },
  { name: "Z", vector: new Vector3(0, 1, 0), color: "#60a5fa" },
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

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function projectViewCube(view: ViewMode, camera: AxisCamera | null, size = 88): ViewCubeProjection {
  const { right, up, backward } = cameraBasis(view, camera);
  const cx = size / 2;
  const cy = size / 2;
  // Half-edge length in SVG pixels: leaves room for edge chevrons & axis tips inside [0, size].
  const half = size * 0.255;

  const projectPoint = (p: Vector3): [number, number] => [
    cx + half * p.dot(right),
    cy - half * p.dot(up),
  ];

  // 1. Project front-facing faces (back-to-front painter's order).
  const faces: ProjectedFace[] = [];
  for (const face of VIEW_FACES) {
    const n = new Vector3().fromArray(face.normal);
    const depth = n.dot(backward);
    if (depth <= 0.12) continue;
    const u = new Vector3().fromArray(face.u3D);
    const v = new Vector3().fromArray(face.v3D);
    // 4 corners in clockwise SVG order: (-1,-1), (+1,-1), (+1,+1), (-1,+1) in (u, v)
    const verts: [number, number][] = [
      projectPoint(n.clone().addScaledVector(u, -1).addScaledVector(v, -1)),
      projectPoint(n.clone().addScaledVector(u, 1).addScaledVector(v, -1)),
      projectPoint(n.clone().addScaledVector(u, 1).addScaledVector(v, 1)),
      projectPoint(n.clone().addScaledVector(u, -1).addScaledVector(v, 1)),
    ];
    const xs = verts.map(([x]) => x);
    const ys = verts.map(([, y]) => y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const width = Math.max(1, Math.max(...xs) - left);
    const height = Math.max(1, Math.max(...ys) - top);
    const clipPath = `polygon(${verts
      .map(([x, y]) => `${round(((x - left) / width) * 100)}% ${round(((y - top) / height) * 100)}%`)
      .join(", ")})`;
    const center = projectPoint(n);
    const a = u.dot(right);
    const b = -u.dot(up);
    const c = v.dot(right);
    const d = -v.dot(up);
    const textTransform = `matrix(${round(a)} ${round(b)} ${round(c)} ${round(d)} ${round(center[0])} ${round(center[1])})`;
    // 3-tone shading: top-lit + depth bias so faces clearly separate in 3D.
    const shade = face.id === "top" ? 0 : face.id === "bottom" ? 2 : depth > 0.65 ? 0 : depth > 0.38 ? 1 : 2;
    faces.push({
      id: face.id,
      label: face.label,
      shortLabel: face.shortLabel,
      depth,
      showText: depth >= 0.25,
      points: verts.map(([x, y]) => `${round(x)},${round(y)}`).join(" "),
      center: [round(center[0]), round(center[1])],
      box: { left: round(left), top: round(top), width: round(width), height: round(height) },
      clipPath,
      textTransform,
      shade,
    });
  }
  faces.sort((a, b) => a.depth - b.depth);

  // 2. Adjacent edge chevrons when head-on to a single orthographic face.
  const ortho = view !== "iso" && faces.length === 1 && faces[0].depth > 0.985;
  const chevrons: ProjectedChevron[] = [];
  if (ortho) {
    const offset = half + size * 0.095;
    const arm = size * 0.05;
    const tip = size * 0.036;
    const edgeSpecs: { edge: ChevronEdge; dir: Vector3; x: number; y: number; points: string }[] = [
      { edge: "top", dir: up, x: cx, y: cy - offset, points: `${round(cx - arm)},${round(cy - offset + tip)} ${round(cx)},${round(cy - offset - tip)} ${round(cx + arm)},${round(cy - offset + tip)}` },
      { edge: "bottom", dir: up.clone().negate(), x: cx, y: cy + offset, points: `${round(cx - arm)},${round(cy + offset - tip)} ${round(cx)},${round(cy + offset + tip)} ${round(cx + arm)},${round(cy + offset - tip)}` },
      { edge: "left", dir: right.clone().negate(), x: cx - offset, y: cy, points: `${round(cx - offset + tip)},${round(cy - arm)} ${round(cx - offset - tip)},${round(cy)} ${round(cx - offset + tip)},${round(cy + arm)}` },
      { edge: "right", dir: right, x: cx + offset, y: cy, points: `${round(cx + offset - tip)},${round(cy - arm)} ${round(cx + offset + tip)},${round(cy)} ${round(cx + offset - tip)},${round(cy + arm)}` },
    ];
    for (const spec of edgeSpecs) {
      let best = VIEW_FACES[0];
      let bestDot = -Infinity;
      for (const face of VIEW_FACES) {
        const d = new Vector3().fromArray(face.normal).dot(spec.dir);
        if (d > bestDot) {
          bestDot = d;
          best = face;
        }
      }
      chevrons.push({ id: best.id, label: best.label, edge: spec.edge, x: round(spec.x), y: round(spec.y), points: spec.points });
    }
  }

  // 3. Clickable corners belonging to at least one visible face (frontmost when overlapping).
  const visibleNormals = faces.map((f) => new Vector3().fromArray(VIEW_FACE_BY_ID[f.id].normal));
  const cornersByPos = new Map<string, ProjectedCorner>();
  for (const corner of VIEW_CORNERS) {
    const v = new Vector3().fromArray(corner.vertex);
    if (!visibleNormals.some((n) => v.dot(n) > 0.5)) continue;
    const depth = v.dot(backward);
    if (ortho && depth < 0) continue;
    const [x, y] = projectPoint(v);
    const key = `${Math.round(x)},${Math.round(y)}`;
    const prev = cornersByPos.get(key);
    if (!prev || depth > prev.depth) {
      cornersByPos.set(key, {
        id: corner.id,
        label: corner.label,
        direction: [...corner.direction],
        x: round(x),
        y: round(y),
        depth,
      });
    }
  }
  const corners = [...cornersByPos.values()].sort((a, b) => a.depth - b.depth);

  // 4. Occluded faces (exposed via focus-revealed keyboard buttons so every view has 1 real button).
  const directIds = new Set<OrthoView>([
    ...faces.map((f) => f.id),
    ...chevrons.map((c) => c.id),
  ]);
  const occludedFaces = VIEW_FACES.filter((f) => !directIds.has(f.id));

  // 5. XYZ triad along visible outer silhouette edges (preferring TRIAD_ORIGIN (-1, -1, +1)).
  const origin = projectPoint(TRIAD_ORIGIN);
  const axisLen = half * 2.25;
  const labelLen = axisLen + size * 0.085;
  const pickAxisStart = (axisVec: Vector3): Vector3 => {
    const candidates: { start: Vector3; n1: Vector3; n2: Vector3 }[] = [];
    if (Math.abs(axisVec.x) > 0.5) {
      for (const y of [-1, 1]) for (const z of [-1, 1]) {
        candidates.push({ start: new Vector3(-Math.sign(axisVec.x), y, z), n1: new Vector3(0, y, 0), n2: new Vector3(0, 0, z) });
      }
    } else if (Math.abs(axisVec.y) > 0.5) {
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        candidates.push({ start: new Vector3(x, -Math.sign(axisVec.y), z), n1: new Vector3(x, 0, 0), n2: new Vector3(0, 0, z) });
      }
    } else {
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        candidates.push({ start: new Vector3(x, y, -Math.sign(axisVec.z)), n1: new Vector3(x, 0, 0), n2: new Vector3(0, y, 0) });
      }
    }
    candidates.sort((a, b) => {
      const aVis1 = a.n1.dot(backward) > 0.12;
      const aVis2 = a.n2.dot(backward) > 0.12;
      const bVis1 = b.n1.dot(backward) > 0.12;
      const bVis2 = b.n2.dot(backward) > 0.12;
      const aSil = aVis1 !== aVis2 ? 1 : 0;
      const bSil = bVis1 !== bVis2 ? 1 : 0;
      if (aSil !== bSil) return bSil - aSil;
      const aVis = aVis1 || aVis2 ? 1 : 0;
      const bVis = bVis1 || bVis2 ? 1 : 0;
      if (aVis !== bVis) return bVis - aVis;
      const aDist = a.start.distanceToSquared(TRIAD_ORIGIN);
      const bDist = b.start.distanceToSquared(TRIAD_ORIGIN);
      if (aDist !== bDist) return aDist - bDist;
      return a.start.y - b.start.y;
    });
    return candidates[0].start;
  };
  const axes: ProjectedAxis[] = BOARD_AXES.map((axis) => {
    const start3d = pickAxisStart(axis.vector);
    const startPx = projectPoint(start3d);
    const dx = axis.vector.dot(right);
    const dy = -axis.vector.dot(up);
    const depth = axis.vector.dot(backward);
    const proj2d = Math.hypot(dx, dy);
    const tipDist = proj2d * axisLen;
    const labelDist = proj2d > 1e-6 ? Math.max(tipDist + size * 0.085, size * 0.14) / proj2d : labelLen;
    return {
      name: axis.name,
      color: axis.color,
      x: dx,
      y: dy,
      depth,
      x1: round(startPx[0]),
      y1: round(startPx[1]),
      x2: round(startPx[0] + dx * axisLen),
      y2: round(startPx[1] + dy * axisLen),
      lx: round(startPx[0] + dx * labelDist),
      ly: round(startPx[1] + dy * labelDist),
      inFront: true,
    };
  })
    .filter((axis) => Math.hypot(axis.x, axis.y) >= 0.08)
    .sort((a, b) => a.depth - b.depth);

  return {
    faces,
    chevrons,
    corners,
    occludedFaces,
    axes,
    origin: [round(origin[0]), round(origin[1])],
    ortho,
  };
}

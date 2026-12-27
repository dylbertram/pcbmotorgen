import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  BOARD_AXES,
  DEFAULT_ISO_DIRECTION,
  STRAIGHT_NEIGHBORS,
  TRIAD_ORIGIN,
  VIEW_CORNERS,
  VIEW_FACES,
  computeAxisDirections,
  defaultCameraDirection,
  defaultCameraUp,
  isFaceFrontFacing,
  type OrthoView,
} from "./viewCube";
import { ViewCubeSceneController } from "./viewCubeScene";

describe("viewCube 3D geometry, axes, and raycasting", () => {
  it("defines 6 right-handed faces where u3D x (-v3D) = normal (zero mirroring)", () => {
    expect(VIEW_FACES).toHaveLength(6);
    for (const face of VIEW_FACES) {
      const u = new Vector3().fromArray(face.u3D);
      const textUp = new Vector3().fromArray(face.v3D).negate();
      const normal = new Vector3().fromArray(face.normal);
      const cross = u.clone().cross(textUp);
      expect(cross.distanceTo(normal)).toBeLessThan(1e-9);
    }
  });

  it("maps each straight view to its 4 exact neighboring faces without angle thresholds", () => {
    const expectedNeighbors: Record<OrthoView, { top: OrthoView; bottom: OrthoView; left: OrthoView; right: OrthoView }> = {
      top: { top: "back", bottom: "front", left: "left", right: "right" },
      bottom: { top: "front", bottom: "back", left: "left", right: "right" },
      front: { top: "top", bottom: "bottom", left: "left", right: "right" },
      back: { top: "top", bottom: "bottom", left: "right", right: "left" },
      left: { top: "top", bottom: "bottom", left: "back", right: "front" },
      right: { top: "top", bottom: "bottom", left: "front", right: "back" },
    };
    for (const face of VIEW_FACES) {
      expect(STRAIGHT_NEIGHBORS[face.id]).toEqual(expectedNeighbors[face.id]);
      expect(isFaceFrontFacing(face.id, face.id, null)).toBe(true);
      for (const other of VIEW_FACES) {
        if (other.id !== face.id) {
          expect(isFaceFrontFacing(other.id, face.id, null)).toBe(false);
        }
      }
    }
  });

  it("keeps all 6 faces with normal toward camera visible (no angle threshold) across full 360° orbit sweeps", () => {
    const controller = new ViewCubeSceneController(1);
    const elevationsDeg = [-45, -15, 0, 15, 35, 65];
    const radius = 15;

    for (const elevDeg of elevationsDeg) {
      const elev = (elevDeg * Math.PI) / 180;
      for (let azDeg = 0; azDeg < 360; azDeg += 10) {
        const az = (azDeg * Math.PI) / 180;
        const pos = [
          radius * Math.cos(elev) * Math.sin(az),
          radius * Math.sin(elev),
          radius * Math.cos(elev) * Math.cos(az),
        ];
        controller.syncCamera("iso", { position: pos, target: [0, 0, 0], up: [0, 1, 0] });
        const state = controller.getInspectionState();

        // Every face whose outward normal points toward the camera (dot > 0) stays visible with its label.
        for (const face of state.faces) {
          if (face.dot > 1e-6) {
            expect(face.visible).toBe(true);
            expect(face.hasLabel).toBe(true);
          } else if (face.dot < -1e-6) {
            expect(face.visible).toBe(false);
          }
        }

        // Fixed triad origin never jumps to another corner or edge; all 3 axes stay attached and visible.
        expect(state.triadCornerVertex).toEqual([-1, -1, 1]);
        expect(state.axes).toHaveLength(3);
        for (const axis of state.axes) {
          expect(axis.originWorld).toEqual(state.triadOriginWorld);
          expect(axis.shaftVisible).toBe(true);
          expect(axis.labelVisible).toBe(true);
        }
      }
    }

    controller.dispose();
  });

  it("roots X, Y, Z at the board min-X, min-Y, min-Z corner and never drops end-on axes", () => {
    expect(TRIAD_ORIGIN).toEqual([-1, -1, 1]);
    expect(BOARD_AXES.map((a) => a.name)).toEqual(["X", "Y", "Z"]);
    for (const face of VIEW_FACES) {
      const dirs = computeAxisDirections(face.id, null);
      expect(dirs).toHaveLength(3);
      expect(dirs.map((d) => d.name)).toEqual(["X", "Y", "Z"]);
    }
    const topAxes = Object.fromEntries(computeAxisDirections("top", null).map((a) => [a.name, a]));
    expect(topAxes.X.x).toBeCloseTo(1, 5);
    expect(topAxes.Y.y).toBeCloseTo(-1, 5);
    expect(topAxes.Z.depth).toBeCloseTo(1, 5);

    const front = Object.fromEntries(computeAxisDirections("front", null).map((a) => [a.name, a]));
    expect(front.X.x).toBeCloseTo(1, 5);
    expect(front.Z.y).toBeCloseTo(-1, 5);
    expect(front.Y.depth).toBeCloseTo(-1, 5);

    const back = Object.fromEntries(computeAxisDirections("back", null).map((a) => [a.name, a]));
    expect(back.X.x).toBeCloseTo(-1, 5);
    expect(back.Z.y).toBeCloseTo(-1, 5);
    expect(back.Y.depth).toBeCloseTo(1, 5);

    const left = Object.fromEntries(computeAxisDirections("left", null).map((a) => [a.name, a]));
    expect(left.Y.x).toBeCloseTo(-1, 5);
    expect(left.Z.y).toBeCloseTo(-1, 5);
    expect(left.X.depth).toBeCloseTo(-1, 5);

    const right = Object.fromEntries(computeAxisDirections("right", null).map((a) => [a.name, a]));
    expect(right.Y.x).toBeCloseTo(1, 5);
    expect(right.Z.y).toBeCloseTo(-1, 5);
    expect(right.X.depth).toBeCloseTo(1, 5);

    const bottom = Object.fromEntries(computeAxisDirections("bottom", null).map((a) => [a.name, a]));
    expect(bottom.X.x).toBeCloseTo(1, 5);
    expect(bottom.Y.y).toBeCloseTo(1, 5);
    expect(bottom.Z.depth).toBeCloseTo(-1, 5);
  });

  it("follows camera orientation while ignoring zoom and translation", () => {
    const a = computeAxisDirections("iso", { position: [12, 10, 14], target: [0, 0, 0], up: [0, 1, 0] });
    const b = computeAxisDirections("iso", { position: [24, 20, 28], target: [12, 10, 14], up: [0, 1, 0] });
    expect(a).toEqual(b);
    expect(computeAxisDirections("iso", { position: [-12, 10, 14], target: [0, 0, 0] })).not.toEqual(a);
  });

  it("raycasts directly onto rendered 3D faces and visible corners while rejecting hidden back corners", () => {
    const controller = new ViewCubeSceneController(1);

    // Dead-on each straight view: center ray hits that exact face.
    for (const face of VIEW_FACES) {
      controller.syncCamera(face.id, null);
      const centerHit = controller.pick(0, 0);
      expect(centerHit).toEqual({ kind: "face", id: face.id, label: face.label });
    }

    // In default iso view (+12, +10, +14): projected centers of top, front, right each pick that exact face.
    controller.syncCamera("iso", null);
    const isoState = controller.getInspectionState();
    for (const id of ["top", "front", "right"] as const) {
      const face = isoState.faces.find((f) => f.id === id)!;
      expect(face.visible).toBe(true);
      const hit = controller.pick(face.ndcCenter[0], face.ndcCenter[1]);
      expect(hit).toEqual({ kind: "face", id, label: VIEW_FACES.find((f) => f.id === id)!.label });
    }

    // Center of the cube in iso view hits the frontmost Top-Front-Right corner (+1, +1, +1), never the back corner (-1, -1, -1).
    const cornerPos = new Vector3(1, 1, 1).project(controller.camera);
    const cornerHit = controller.pick(cornerPos.x, cornerPos.y);
    expect(cornerHit).toMatchObject({ kind: "corner", id: "top-front-right", direction: DEFAULT_ISO_DIRECTION });

    // Outside the cube returns null.
    expect(controller.pick(0.95, 0.95)).toBeNull();
    expect(controller.pick(1.2, 0)).toBeNull();

    controller.dispose();
  });

  it("defines 8 octant corners with Top-Front-Right matching the default 3D direction and deterministic fallbacks", () => {
    expect(VIEW_CORNERS).toHaveLength(8);
    const tfr = VIEW_CORNERS.find((c) => c.id === "top-front-right");
    expect(tfr?.label).toBe("3D view (Top-Front-Right)");
    expect(tfr?.direction).toEqual(DEFAULT_ISO_DIRECTION);
    expect(defaultCameraDirection("bottom")).toEqual([0, -1, 0]);
    expect(defaultCameraUp("bottom")).toEqual([0, 0, 1]);
    expect(defaultCameraDirection("back")).toEqual([0, 0, -1]);
    expect(defaultCameraDirection("right")).toEqual([1, 0, 0]);
  });

  it("tracks theme, hover, active, and focus state changes cleanly", () => {
    const controller = new ViewCubeSceneController(1);
    expect(
      controller.updateAppearance({
        theme: "dark",
        activeFace: "top",
        hoveredFace: null,
        hoveredCorner: null,
        focusedFace: null,
      }),
    ).toBe(true);
    // Identical state is a no-op.
    expect(
      controller.updateAppearance({
        theme: "dark",
        activeFace: "top",
        hoveredFace: null,
        hoveredCorner: null,
        focusedFace: null,
      }),
    ).toBe(false);
    // Theme switch triggers update.
    expect(
      controller.updateAppearance({
        theme: "light",
        activeFace: "top",
        hoveredFace: "front",
        hoveredCorner: "top-front-right",
        focusedFace: "top",
      }),
    ).toBe(true);
    controller.dispose();
  });
});

import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  DEFAULT_ISO_DIRECTION,
  VIEW_CORNERS,
  VIEW_FACES,
  defaultCameraDirection,
  defaultCameraUp,
  projectViewCube,
  type OrthoView,
} from "./viewCube";

function parseMatrixDeterminant(transform: string): number {
  const match = transform.match(/^matrix\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\)$/);
  expect(match).not.toBeNull();
  const [, a, b, c, d] = match!.map(Number);
  return a * d - b * c;
}

describe("viewCube projection and view mapping", () => {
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

  it("maps each orthographic face dead-on with identity text matrix, 4 adjacent chevrons, 4 corners, and 1 occluded opposite face", () => {
    const expectedNeighbors: Record<OrthoView, { top: OrthoView; bottom: OrthoView; left: OrthoView; right: OrthoView; opposite: OrthoView }> = {
      top: { top: "back", bottom: "front", left: "left", right: "right", opposite: "bottom" },
      bottom: { top: "front", bottom: "back", left: "left", right: "right", opposite: "top" },
      front: { top: "top", bottom: "bottom", left: "left", right: "right", opposite: "back" },
      back: { top: "top", bottom: "bottom", left: "right", right: "left", opposite: "front" },
      left: { top: "top", bottom: "bottom", left: "back", right: "front", opposite: "right" },
      right: { top: "top", bottom: "bottom", left: "front", right: "back", opposite: "left" },
    };

    for (const face of VIEW_FACES) {
      const proj = projectViewCube(face.id, null, 88);
      expect(proj.ortho).toBe(true);
      expect(proj.faces).toHaveLength(1);
      expect(proj.faces[0].id).toBe(face.id);
      expect(proj.faces[0].showText).toBe(true);
      expect(parseMatrixDeterminant(proj.faces[0].textTransform)).toBeCloseTo(1, 3);
      expect(proj.chevrons).toHaveLength(4);
      const byEdge = Object.fromEntries(proj.chevrons.map((c) => [c.edge, c.id]));
      const exp = expectedNeighbors[face.id];
      expect(byEdge).toEqual({ top: exp.top, bottom: exp.bottom, left: exp.left, right: exp.right });
      expect(proj.occludedFaces.map((f) => f.id)).toEqual([exp.opposite]);
      expect(proj.corners).toHaveLength(4);
      // Exactly 2 visible in-plane board axes; end-on axis hidden.
      expect(proj.axes).toHaveLength(2);
    }
  });

  it("keeps positive text Jacobian determinant (never mirrored) across arbitrary 3D camera angles", () => {
    const angles = [
      [12, 10, 14],
      [-12, 10, 14],
      [12, -10, 14],
      [-12, -10, -14],
      [12, 10, -14],
      [3, 18, -5],
      [-7, -2, 11],
      [0.2, 15, 0.2],
    ];
    for (const pos of angles) {
      const proj = projectViewCube("iso", { position: pos, target: [0, 0, 0], up: [0, 1, 0] }, 88);
      expect(proj.ortho).toBe(false);
      expect(proj.faces.length).toBeGreaterThanOrEqual(1);
      expect(proj.faces.length).toBeLessThanOrEqual(3);
      // All 6 faces accounted for without duplicates across faces + occludedFaces.
      const allIds = [...proj.faces.map((f) => f.id), ...proj.occludedFaces.map((f) => f.id)];
      expect(new Set(allIds).size).toBe(6);
      expect(allIds).toHaveLength(6);
      for (const face of proj.faces) {
        expect(parseMatrixDeterminant(face.textTransform)).toBeGreaterThan(0);
      }
    }
  });

  it("defines 8 octant corners with Top-Front-Right matching the default 3D direction", () => {
    expect(VIEW_CORNERS).toHaveLength(8);
    const tfr = VIEW_CORNERS.find((c) => c.id === "top-front-right");
    expect(tfr?.label).toBe("3D view (Top-Front-Right)");
    expect(tfr?.direction).toEqual(DEFAULT_ISO_DIRECTION);
  });

  it("uses deterministic fallback vectors when camera is null (2D/WebGL fallback)", () => {
    expect(defaultCameraDirection("bottom")).toEqual([0, -1, 0]);
    expect(defaultCameraUp("bottom")).toEqual([0, 0, 1]);
    expect(defaultCameraDirection("back")).toEqual([0, 0, -1]);
    expect(defaultCameraDirection("right")).toEqual([1, 0, 0]);
    const iso = projectViewCube("iso", null, 88);
    expect(iso.faces.map((f) => f.id).sort()).toEqual(["front", "right", "top"]);
    expect(iso.axes.map((a) => a.name).sort()).toEqual(["X", "Y", "Z"]);
  });
});

import { describe, expect, it } from "vitest";
import { fieldSamplingGrid, type FieldSamplingInput } from "./fieldSampling";
import { FIELD_SAMPLE_CAP, fieldMaximum, fieldSliceGeometry, sampledFieldGrid } from "./simulationFieldGeometry";
import { exactMagnetField, exactPreview, TEST_ARRAY as m } from "./testing/exactMagnetField";

const copper = { x: [0, .147] as [number, number], y: [0, .02] as [number, number], zMin: -.0016 };
const input = (patch: Partial<FieldSamplingInput> = {}): FieldSamplingInput => ({ source: "pm", moverPositionM: .035, pitchM: m.pitch,
  magnetCount: m.count, magnetWidthM: m.width, magnetTopM: m.gap + m.height, copper, detail: "standard", ...patch });
type Point = [number, number, number];

/** Relative error of the drawn |B|, and how much it changes at points riding with the magnets. */
function motionCheck(source: FieldSamplingInput["source"], y = m.board / 2) {
  const riding: Point[] = [];
  for (let x = -.005; x < .071; x += .0005) for (const z of [-.002, 0, m.gap / 2, m.gap + m.height / 2, m.gap + m.height + .001]) riding.push([x, y, z]);
  let error = 0, norm = 0;
  const seen = riding.map(() => [] as number[]);
  for (let step = 0; step < 7; step++) {
    const mover = .035 + step * .00113;
    const grid = sampledFieldGrid(exactPreview(fieldSamplingGrid(input({ source, moverPositionM: mover })), mover));
    riding.forEach(([x, py, z], i) => {
      const p: Point = [mover + x, py, z];
      if (grid.insideMagnet(p)) return;
      const drawn = Math.hypot(...grid.sample(p)!), exact = Math.hypot(...exactMagnetField(p, mover));
      seen[i].push(drawn); error += (drawn - exact) ** 2; norm += exact ** 2;
    });
  }
  const used = seen.filter((values) => values.length === 7);
  const change = used.reduce((sum, v) => sum + Math.max(...v) - Math.min(...v), 0) / used.reduce((sum, v) => sum + v[0], 0);
  return { error: Math.sqrt(error / norm), change };
}

describe("field sampling grid", () => {
  it("draws the magnets' field accurately and identically at every mover position", () => {
    const { error, change } = motionCheck("pm");
    expect(change).toBeLessThan(1e-6);
    expect(error).toBeLessThan(.1);
  });

  it("stays accurate near the ends of the magnets", () => {
    expect(motionCheck("pm", .0015).error).toBeLessThan(.15);
  });

  it("follows moving magnets on a fixed board grid when coils are included", () => {
    const { error, change } = motionCheck("coils-and-pm");
    expect(error).toBeLessThan(.12);
    expect(change).toBeLessThan(.15);
  });

  it("does not depend on the mover for coils alone", () => {
    expect(fieldSamplingGrid(input({ source: "coils", moverPositionM: .1 }))).toEqual(fieldSamplingGrid(input({ source: "coils" })));
  });

  it("stays inside the native limits for long boards at the finest detail", () => {
    for (const source of ["pm", "coils", "coils-and-pm"] as const) for (const length of [.1, .4, .9]) {
      const { counts } = fieldSamplingGrid(input({ source, detail: "fine", copper: { ...copper, x: [0, length] } }));
      expect(counts[0] * counts[1] * counts[2]).toBeLessThanOrEqual(FIELD_SAMPLE_CAP);
      expect(Math.max(...counts)).toBeLessThanOrEqual(512);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("magnet interiors", () => {
  const field = exactPreview(fieldSamplingGrid(input()), .035);
  it("do not set the color scale", () => {
    const grid = sampledFieldGrid(field);
    const outside = Math.max(...field.samples.filter((s) => !grid.insideMagnet(s.position_m)).map((s) => s.magnitude_t));
    expect(fieldMaximum(field)).toBe(outside);
  });

  it("are cut out exactly at the magnet faces", () => {
    const slice = fieldSliceGeometry(field, { centerMm: [0, 0, 0], scale: 1 }, .5), points = slice.getAttribute("position");
    let area = 0;
    for (let i = 0; i < points.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [points.getX(i + k), points.getY(i + k)]);
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    }
    slice.dispose();
    const { bounds } = sampledFieldGrid(field);
    const whole = (bounds[0][1] - bounds[0][0]) * (bounds[2][1] - bounds[2][0]) * 1e6;
    expect(area).toBeCloseTo(whole - m.count * m.width * m.height * 1e6, 1);
  });
});

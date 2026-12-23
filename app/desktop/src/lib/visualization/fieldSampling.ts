import type { VisualizationRequest } from "../types/simulationVisualization";
import { FIELD_SAMPLE_CAP } from "./simulationFieldGeometry";

export type FieldDetail = "standard" | "fine";
export interface FieldSamplingInput {
  source: NonNullable<VisualizationRequest["field_source"]>;
  moverPositionM: number;
  pitchM: number;
  magnetCount: number;
  magnetWidthM: number;
  /** Top face of the magnets above the PCB top. */
  magnetTopM: number;
  copper: { x: [number, number]; y: [number, number]; zMin: number };
  detail: FieldDetail;
}

/** The native sampler's limit on each axis. */
const AXIS_CAP = 512;

/**
 * Where to sample the field. The poles alternate every pitch, so the spacing
 * follows the pitch: a fixed number of samples per board would skip poles.
 *
 * Samples keep fixed places relative to their source. For magnets alone the
 * grid rides with the magnets, so the picture is the same at every position.
 * With coils it stays on the board.
 */
export function fieldSamplingGrid(input: FieldSamplingInput): Pick<VisualizationRequest, "bounds_m" | "counts"> {
  const { source, moverPositionM: mover, pitchM: pitch, copper } = input;
  const magnets = [mover - input.magnetWidthM / 2, mover + (input.magnetCount - 1) * pitch + input.magnetWidthM / 2];
  const [left, right] = source === "pm" ? magnets : source === "coils" ? copper.x
    : [Math.min(copper.x[0], magnets[0]), Math.max(copper.x[1], magnets[1])];
  const origin = source === "pm" ? mover : 0;
  const bottom = copper.zMin - pitch * .6, top = input.magnetTopM + pitch * .6;
  const fine = input.detail === "fine";

  // Half a step off the magnet centres keeps samples off the magnet faces.
  const along = (step: number) => {
    const first = Math.floor((left - pitch * .6 - origin) / step) - .5, last = Math.ceil((right + pitch * .6 - origin) / step) + .5;
    return { bounds: [origin + first * step, origin + last * step] as [number, number], count: Math.round(last - first) + 1 };
  };
  let step = pitch / (fine ? 12 : 8), across = 11, up = Math.ceil((top - bottom) / (pitch / (fine ? 16 : 12))) + 1;
  let x = along(step);
  // Long boards give up height and width detail before detail along the poles.
  while (x.count > AXIS_CAP || x.count * across * up > FIELD_SAMPLE_CAP) {
    if (x.count <= AXIS_CAP && up > 24) up--;
    else if (x.count <= AXIS_CAP && across > 7) across--;
    else if (x.count <= AXIS_CAP && up > 16) up--;
    else x = along(step *= 1.05);
  }
  return { bounds_m: [x.bounds, [copper.y[0] - .001, copper.y[1] + .001], [bottom, top]], counts: [x.count, across, up] };
}

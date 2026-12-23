import type { CadGeometry } from "../types";
import type { VisualizationInput } from "../types/simulationVisualization";

/** Identifies the design a coil-only field belongs to. The mover position is
 * left out: moving the magnets does not change the coils' own field. */
export function coilJobKey({ moverPositionM: _, ...design }: VisualizationInput, geometry: CadGeometry): string {
  return JSON.stringify([design, geometry]);
}

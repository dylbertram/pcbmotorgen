import type { BackplaneAnalysis, BackplaneStack, MagneticState } from "../types/backplane";
import type { DriveBackplane } from "../types/drive";

/** One line per problem in the last results that calls for a different stack.
 * The full warnings are shown with the results. */
export function backplaneAlerts(stack: BackplaneStack | null, analysis: BackplaneAnalysis | null, drive: Pick<DriveBackplane, "net_thrust_n"> | null): string[] {
  if (!stack) return [];
  const alerts: string[] = [];
  const check = (part: string, state: MagneticState) => {
    if (state.flux_overload > 1) alerts.push(`${part} saturates (${state.flux_overload.toFixed(1)}× the flux it can carry).`);
  };
  if (analysis?.layer_states.length === stack.layers.length) {
    analysis.layer_states.forEach((state, i) => check(`Layer ${i + 1}`, state));
    if (stack.housing && analysis.housing_state) check("Housing", analysis.housing_state);
  }
  if ((drive?.net_thrust_n ?? 0) < 0) alerts.push("Drag exceeds thrust at the target speed.");
  return alerts;
}

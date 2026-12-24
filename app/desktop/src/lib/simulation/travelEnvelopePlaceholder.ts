import type { TravelEnvelopeDto } from "../types";

/**
 * Fixed UI placeholder, not a configuration-derived travel envelope. These
 * values match the default design (12 magnets of 4.5 mm, 12 mm electrical
 * period, copper from 0 to 155.5 mm) and
 * keep the preview usable until the native backend responds. They are not
 * valid for other configurations. MotionStore
 * must surface its unavailable warning whenever this is active. Actual
 * envelope calculation belongs to the native travel_envelope command.
 */
export const PLACEHOLDER_TRAVEL_ENVELOPE: TravelEnvelopeDto = {
  min_position_m: 0.035_25,
  max_position_m: 0.120_25,
  rest_phase_m: 0.001_75,
  electrical_period_m: 0.012,
};

/** Native IPC returns a fresh object; the browser mock returns this instance. */
export function isPlaceholderEnvelope(dto: TravelEnvelopeDto | null | undefined): boolean {
  return dto === PLACEHOLDER_TRAVEL_ENVELOPE;
}

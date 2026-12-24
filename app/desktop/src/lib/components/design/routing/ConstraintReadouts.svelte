<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { RoutingDimensionsDto } from "../../../types";
  import type { TraceMeasure } from "../../../preview/previewGeometry";
  import {
    phaseBandPitchMm as phaseBandPitchMmFor,
    phaseBandPitchDifferenceMm as phaseBandPitchDifferenceMmFor,
  } from "../../../geometry/phaseBands";
  import { formatMetresMm } from "../../../format";
  import { isPositiveFiniteDimension } from "../../../geometry/dimensionValues";
  import { bandValueSpan, formatMarginSpanMm, formatSpanMm } from "./constraintSpans";
  import Disclosure from "../../ui/Disclosure.svelte";
  import Stat from "../../ui/Stat.svelte";
  import StatGrid from "../../ui/StatGrid.svelte";
  import Formula from "../../ui/Formula.svelte";
  import windingBandSvg from "../../../assets/winding-band.svg";

  let {
    config,
    measuredTrace = null,
    routingDimensions = null,
  }: {
    config: ConfigStore;
    /** Copper extent MEASURED from the returned coil payload; the board size
     *  is unknown until one arrives. */
    measuredTrace?: TraceMeasure | null;
    /** `routing_dimensions` sidecar of the last coil payload (metres at the
     *  IPC boundary). Null until a payload arrives; the per-slot metrics
     *  inside are additionally pattern-dependent and stay null when the
     *  pattern declares no leg grid. */
    routingDimensions?: RoutingDimensionsDto | null;
  } = $props();

  // Vernier phase-band dimensions are derived from the configured ratio.
  let phaseBandPitchMm = $derived(
    phaseBandPitchMmFor(config.pole_pitch_mm, config.phases, config.spacing_ratio),
  );
  let pitchDifferenceMm = $derived(
    phaseBandPitchDifferenceMmFor(config.pole_pitch_mm, config.phases, config.spacing_ratio),
  );

  // --- Routing-payload metrics (metres at the IPC boundary) ---------------
  // Per-slot metrics are pattern-declared: an em-dash means the pattern
  // declares no leg grid (or no payload has arrived yet).

  /** Pass-through for finite positive metre quantities; everything else is null. */
  function validMetres(v: number | null | undefined): number | null {
    return isPositiveFiniteDimension(v) ? v : null;
  }

  let slotCount = $derived(
    typeof routingDimensions?.slot_count === "number" && routingDimensions.slot_count > 0
      ? routingDimensions.slot_count
      : null,
  );
  let slotPitchM = $derived(validMetres(routingDimensions?.slot_pitch_m));
  let interleaveStepM = $derived(validMetres(routingDimensions?.interleave_step_m));

  let slotWidthM = $derived(
    bandValueSpan((routingDimensions?.phase_band_widths ?? []).map((b) => b.slot_width_m)),
  );
  let bandWidthM = $derived(
    bandValueSpan((routingDimensions?.phase_band_widths ?? []).map((b) => b.band_width_m)),
  );
  let bandMarginM = $derived(
    bandValueSpan((routingDimensions?.phase_band_widths ?? []).map((b) => b.margin_m)),
  );

  let slotGroupCaption = $derived(
    routingDimensions === null
      ? "Waiting for geometry"
      : slotCount === null
        ? "No leg grid"
        : "",
  );
</script>

<div class="mt-3 space-y-3 border-t border-slate-700 pt-3" aria-label="Derived constraint dimensions">
  <StatGrid>
    <Stat label="Board length" help="Length of the copper along travel, measured between trace centerlines. Add your edge margin for the board outline."
      value={measuredTrace ? `${measuredTrace.traceLengthMm.toFixed(1)} mm` : "—"} />
    <Stat label="Board width" help="Width of the copper across travel, including the leads, measured between trace centerlines. Add your edge margin for the board outline."
      value={measuredTrace ? `${measuredTrace.traceWidthMm.toFixed(1)} mm` : "—"} />
    <Stat label="Available travel" help="Travel that keeps every magnet over copper. Whole braid periods can make it longer than the travel you ask for."
      equation={String.raw`d_{\mathrm{max}} = L_{\mathrm{board}} - L_{\mathrm{mover}}`}
      value={measuredTrace ? `${Math.max(0, measuredTrace.traceLengthMm - config.mover_span_mm).toFixed(1)} mm` : "—"} />
    <Stat label="Mover span" value={`${config.mover_span_mm.toFixed(1)} mm`} />
    <Stat label="Pole pitch" value={`${config.pole_pitch_mm.toFixed(2)} mm`} />
    <Stat label="Magnet gap (auto)" helpLabel="About magnet gap"
      help="Space between adjacent magnets, set by pole pitch and magnet length." equation={String.raw`g_m = \tau_p - W_m`}
      value={`${config.magnet_gap_mm.toFixed(1)} mm`} />
    <Stat label="Band margin" help="Available width minus bundle width. A negative value means the bundle does not fit."
      equation={String.raw`M = W_{\mathrm{available}} - W_{\mathrm{bundle}}`} image={windingBandSvg}
      imageAlt="Conductor bundle width and the remaining band margin." helpLabel="About band margin"
      value={formatMarginSpanMm(bandMarginM)} tone={bandMarginM && bandMarginM[0] < 0 ? "error" : "normal"} />
  </StatGrid>

  <Disclosure title="Winding dimensions">
    <StatGrid>
      <Stat label="Phase-band pitch" helpLabel="About phase-band pitch"
        help="Band spacing for the Vernier winding. Not the physical slot pitch. Here m is phase count and r is spacing ratio."
        equation={String.raw`\tau_b = \frac{\tau_p}{m}\,r`} value={`${phaseBandPitchMm.toFixed(2)} mm`} />
      <Stat label="Band-pitch difference" helpLabel="About band-pitch difference"
        help="Nominal pitch per phase minus configured band pitch, clamped to zero. This is not an equilibrium rest position."
        value={`${pitchDifferenceMm.toFixed(2)} mm`} />
      <Stat label="Slot count" helpLabel="About slot count" note={slotGroupCaption || undefined}
        help="Active conductor positions in this pattern. Blank if the pattern has no leg grid." value={slotCount ?? "—"} />
      <Stat label="Slot pitch" helpLabel="About slot pitch" help="Distance between conductor positions along the stator, not the Vernier band spacing."
        equation={String.raw`\tau_s = \frac{L_{\mathrm{stator}}}{N_{\mathrm{slots}}}`} value={slotPitchM === null ? "—" : formatMetresMm(slotPitchM)}>
        {#snippet labelExtra()}<Formula tex={String.raw`\tau_s`} />{/snippet}
      </Stat>
      <Stat label="Interleave step" helpLabel="About interleave step"
        help="Conductor spacing in a braided winding. Here m is phase count and n is strands per period."
        equation={String.raw`\delta = \frac{\tau_p}{m\,n}`} value={interleaveStepM === null ? "—" : formatMetresMm(interleaveStepM)} />
      <Stat label="Slot width (one leg)" helpLabel="About slot width"
        help="Width of one conductor leg along travel. A range means the bands differ." value={formatSpanMm(slotWidthM)} />
      <Stat label="Band width (bundle)" helpLabel="About band width"
        help="Width of the full conductor bundle along travel. A range means the bands differ." value={formatSpanMm(bandWidthM)} />
    </StatGrid>
  </Disclosure>
</div>

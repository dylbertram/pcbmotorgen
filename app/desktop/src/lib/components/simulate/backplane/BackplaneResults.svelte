<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { CadGeometry } from "../../../types";
  import type { DriveBackplane } from "../../../types/drive";
  import { layerMaterialLabel, type BackplaneAnalysis, type MagneticState } from "../../../types/backplane";
  import Stat from "../../ui/Stat.svelte";
  import StatGrid from "../../ui/StatGrid.svelte";
  import HousingMotionPanel from "./HousingMotionPanel.svelte";
  import PeriodicReferencePanel from "./PeriodicReferencePanel.svelte";

  /** What the backplane and housing do: results of the last run and two
   * studies that run on request. */
  let { config, analysis, drive, cadGeometry = null, active }: {
    config: ConfigStore;
    analysis: BackplaneAnalysis | null;
    drive: DriveBackplane | null;
    cadGeometry?: CadGeometry | null;
    /** Whether this view is on screen. */
    active: boolean;
  } = $props();

  let root = $state<HTMLElement | null>(null);
  const headingId = $props.id();
  const layers = $derived(config.backplane?.layers ?? []);
  const housing = $derived(config.backplane?.housing ?? null);
  const watts = (value: number) => `${value.toPrecision(3)} W`;

  export function show(): void {
    root?.scrollIntoView({ block: "start" });
    root?.focus({ preventScroll: true });
  }

  /** One line on how a layer carries the magnet flux. */
  function stateSummary(state: MagneticState): string {
    if (state.bsat_t === null || state.mu_initial <= 1) return "linear";
    if (state.flux_overload > 1) {
      return `saturated, ${state.flux_overload.toFixed(1)}× flux, μr ${state.mu_initial.toFixed(0)}→${state.mu_effective.toFixed(1)}`;
    }
    return `${state.peak_b_t.toPrecision(3)} T peak, Bsat ${state.bsat_t.toFixed(2)} T`;
  }
</script>

<section bind:this={root} tabindex="-1" aria-labelledby={headingId} class="scroll-mt-3 space-y-3 text-xs text-slate-300 focus:outline-none">
  <h3 id={headingId} class="font-semibold text-slate-100">Backplane and housing</h3>
  <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] items-start gap-x-6 gap-y-4">
    <section class="min-w-0 space-y-2" aria-label="Backplane estimates">
      <h4 class="font-medium text-slate-200">Estimates from the last run</h4>
      {#if analysis}
        <StatGrid ariaLabel="Backplane estimates">
          <Stat label="Image strength R" value={analysis.image_strength.toFixed(3)}
            note={analysis.linear_image_strength !== analysis.image_strength ? `unsaturated ${analysis.linear_image_strength.toFixed(3)}` : undefined} />
          <Stat label="Inductance factor" value={`${analysis.inductance_factor.toFixed(2)}×`} />
          <Stat label="Normal attraction" value={`${analysis.attraction_n.toPrecision(3)} N`} />
          {#if drive}
            <Stat label={`L at ${(config.drive.pwm_hz / 1e3).toFixed(0)} kHz PWM`} value={`${(drive.pwm_inductance_h * 1e6).toFixed(2)} µH`} note={`${drive.pwm_inductance_factor.toFixed(2)}×`} />
            <Stat label="Added R at PWM" value={`${(drive.pwm_resistance_ohm * 1e3).toPrecision(3)} mΩ`} />
            <Stat label="Eddy loss from ripple" value={watts(drive.ripple_eddy_loss_w)} />
            <Stat label={`Drag at ${config.drive.target_speed_m_s} m/s`} value={`${drive.drag_n.toPrecision(3)} N`} note={watts(drive.drag_power_w)} />
            {#if drive.net_thrust_n != null}
              <Stat label="Thrust minus drag" value={`${drive.net_thrust_n.toPrecision(3)} N`} tone={drive.net_thrust_n < 0 ? "warning" : "normal"} />
            {/if}
            {#if drive.drag_limited_speed_m_s != null}
              <Stat label="Drag/thrust crossing" value={`${drive.drag_limited_speed_m_s.toPrecision(3)} m/s`} tone="warning" />
            {/if}
          {/if}
        </StatGrid>
        <ul class="space-y-0.5 text-[11px]">
          {#if analysis.layer_states.length === layers.length}
            {#each analysis.layer_states as state, i (i)}
              <li class="flex justify-between gap-2">
                <span>Layer {i + 1}, {layerMaterialLabel(layers[i].material)}</span>
                <span class="text-right font-mono" class:text-amber-200={state.flux_overload > 1}>{stateSummary(state)}</span>
              </li>
            {/each}
          {/if}
          {#if housing && analysis.housing_state && analysis.housing_state.mu_initial > 1}
            <li class="flex justify-between gap-2"><span>Housing</span><span class="text-right font-mono">{stateSummary(analysis.housing_state)}</span></li>
          {/if}
        </ul>
        {#if analysis.warnings.length}
          <ul class="list-disc space-y-0.5 pl-4 text-[11px] text-amber-200">
            {#each analysis.warnings as warning, i (i)}<li>{warning}</li>{/each}
          </ul>
        {/if}
        <p class="text-[11px] leading-relaxed text-amber-200" role="note">
          Screening estimates for infinite flat layers, not the finite housing shape. Edges, slots and current return
          paths need a 3D solve. Near-knee saturation, drag and operating speed need independent
          validation before choosing material thickness or bearing loads. May lag recent edits.
        </p>
      {:else}
        <p class="text-[11px] text-slate-400">Results appear after the next simulation run.</p>
      {/if}
    </section>
    {#if housing}<HousingMotionPanel {config} {cadGeometry} {active} />{/if}
    <PeriodicReferencePanel {config} />
  </div>
</section>

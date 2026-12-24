<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import Button from "../../ui/Button.svelte";
  import Disclosure from "../../ui/Disclosure.svelte";
  import type { PeriodicStaticReference } from "../../../types/periodicReference";
  import { periodicBackplaneReference } from "../../../ipc/physics";
  import { errorMessage } from "../../../utils/errorMessage";

  let { config }: { config: ConfigStore } = $props();
  let input = $derived(config.toIpc());
  let inputKey = $derived(JSON.stringify(input));
  let pending = $state(false);
  let result = $state.raw<{ key: string; data: PeriodicStaticReference } | null>(null);
  let failure = $state.raw<{ key: string; message: string } | null>(null);
  let current = $derived(result?.key === inputKey ? result.data : null);
  let lastRun = $derived(current?.runs.at(-1));
  let error = $derived(failure?.key === inputKey ? failure.message : null);
  let stale = $derived(result !== null && result.key !== inputKey);

  async function runReference() {
    if (pending) return;
    const key = inputKey;
    // A plain snapshot prevents later edits from changing the in-flight input.
    const snapshot = JSON.parse(key);
    pending = true;
    failure = null;
    result = null;
    try {
      const data = await periodicBackplaneReference(snapshot);
      result = { key, data };
    } catch (cause) {
      failure = { key, message: errorMessage(cause) };
    } finally {
      pending = false;
    }
  }
</script>

<section class="min-w-0 space-y-2" aria-label="Periodic static reference">
  <h4 class="text-xs font-medium text-slate-200">Periodic static reference</h4>
  <p class="text-[11px] leading-relaxed text-slate-400">
    Coupled vector-field check for thickness and saturation (1 magnetic layer; optional nonmagnetic housing). Runs on request; preview unchanged.
  </p>
  <Button disabled={pending} onclick={runReference}>{pending ? "Running reference…" : "Run periodic reference"}</Button>
  <div aria-live="polite" class="space-y-2 text-[11px] leading-relaxed">
    {#if error}
      <p class="text-amber-300">{error}</p>
    {:else if stale}
      <p class="text-amber-300">Settings changed. Run again for current values.</p>
    {:else if current && lastRun}
      <dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-slate-300">
        <dt>PCB-top field ratio (magnet center)</dt>
        <dd class="text-right font-mono tabular-nums">{lastRun.field_ratio_at_pm_centre_pcb_top.toFixed(4)}×</dd>
        <dt>Periodic pressure (magnet width)</dt>
        <dd class="text-right font-mono tabular-nums">{(lastRun.mean_pressure_over_magnet_width_pa / 1000).toFixed(3)} kPa</dd>
        <dt>Sampled peak B in layer</dt>
        <dd class="text-right font-mono tabular-nums">{lastRun.quadrature_sampled_peak_b_t.toFixed(3)} T</dd>
        <dt>Sampled fraction above knee</dt>
        <dd class="text-right font-mono tabular-nums">{(lastRun.quadrature_saturated_fraction * 100).toFixed(1)}%</dd>
        <dt>Isolated-sheet DC factors (2 alignments)</dt>
        <dd class="text-right font-mono tabular-nums">{lastRun.isolated_sheet_dc_factors_per_alignment[0].toFixed(4)}× / {lastRun.isolated_sheet_dc_factors_per_alignment[1].toFixed(4)}×</dd>
        <dt>Max static refinement change</dt>
        <dd class="text-right font-mono tabular-nums">{(100 * Math.max(current.max_field_refinement_change, current.max_pressure_refinement_change)).toFixed(2)}%</dd>
      </dl>
      {#if current.warnings.length}
        <ul class="list-disc space-y-0.5 pl-4 text-amber-200">
          {#each current.warnings as warning (warning)}<li>{warning}</li>{/each}
        </ul>
      {/if}
      <ul class="space-y-1 text-slate-400">
        <li>Above the knee, B can exceed saturation polarization via μ₀H; peak is sampled, not a sharp-edge maximum.</li>
        <li>DC factors use two isolated 20 µm sinusoidal sheets at the PCB faces, not your winding — not a min inductance or safe PWM ripple limit.</li>
        <li class="text-amber-300">Infinite periodic array and cross-depth — not finite-motor force or bearing load. Excludes winding AC impedance, housing eddy currents, and PWM.</li>
      </ul>
      <Disclosure title="Resolution and model limits">
        <p class="mt-1">Reference completed in {current.elapsed_seconds.toFixed(1)} s.</p>
        <p class="mt-1">Largest DC factor refinement change: {current.max_dc_factor_absolute_refinement_change.toPrecision(3)}.</p>
        <ul class="mt-1 list-disc space-y-1 pl-4">
          {#each current.runs as run (run.angular_samples + ":" + run.odd_modes + ":" + run.depth_cells)}
            <li>{run.depth_cells} depth cells, {run.odd_modes} odd modes, {run.angular_samples} angles;
              residual {run.relative_gradient_residual.toExponential(1)}</li>
          {/each}
        </ul>
      </Disclosure>
    {/if}
  </div>
</section>

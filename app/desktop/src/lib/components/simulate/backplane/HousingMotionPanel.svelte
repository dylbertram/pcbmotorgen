<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { HousingMotionAnalysis } from "../../../types/drive";
  import type { CadGeometry } from "../../../types";
  import Checkbox from "../../ui/Checkbox.svelte";
  import Notice from "../../ui/Notice.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import Stat from "../../ui/Stat.svelte";
  import StatGrid from "../../ui/StatGrid.svelte";
  import { validateBackplaneInput } from "../../../constraints/backplaneValidation";
  import { analyzeHousingMotion } from "../../../ipc";
  import { errorMessage } from "../../../utils/errorMessage";

  let { config, cadGeometry = null, active = true }: {
    config: ConfigStore;
    cadGeometry?: CadGeometry | null;
    /** Calculates only while on screen. */
    active?: boolean;
  } = $props();
  let result = $state<HousingMotionAnalysis | null>(null);
  let error = $state<string | null>(null);
  let pending = $state(false);
  const enabled = $derived(config.drive.housing_motion != null);
  const inputError = $derived(validateBackplaneInput(config.backplane).find((finding) => finding.level === "error")?.message ??
    (enabled && (!Number.isFinite(config.drive.housing_motion?.duration_s) || (config.drive.housing_motion?.duration_s ?? 0) <= 0)
      ? "Steady exposure must have a positive finite duration." : null));

  // An independent request lifecycle prevents unrelated driver errors and
  // late responses for previous geometry from replacing housing results.
  $effect(() => {
    const profile = config.drive.housing_motion;
    void JSON.stringify(config.toIpc());
    void JSON.stringify(cadGeometry);
    const configSnapshot = $state.snapshot(config.toIpc());
    const geometrySnapshot = $state.snapshot(cadGeometry);
    const speed = config.drive.target_speed_m_s;
    const duration_s = profile?.duration_s;
    const invalid = inputError;
    let cancelled = false;
    result = null; error = null; pending = false;
    if (!active || !profile || invalid) return;
    pending = true;
    const timer = setTimeout(async () => {
      try {
        const next = await analyzeHousingMotion(configSnapshot, { duration_s: duration_s! }, speed, geometrySnapshot);
        if (!cancelled) { result = next; pending = false; }
      } catch (cause) {
        if (!cancelled) { error = errorMessage(cause); pending = false; }
      }
    }, 120);
    return () => { cancelled = true; clearTimeout(timer); };
  });
  function enable(value: boolean) {
    config.drive = { ...config.drive, housing_motion: value ? { duration_s: 0.1 } : null };
  }
  function duration(value: number) {
    config.drive = { ...config.drive, housing_motion: { duration_s: value } };
  }
</script>

<section class="min-w-0 space-y-2" aria-label="Experimental housing motion">
  <h4 class="text-xs font-medium text-slate-200">Housing motion</h4>
  <Checkbox label="Estimate drag and heating (experimental)" checked={enabled} onChange={enable} />
  {#if enabled}
    <Notice level="warning" live={false}>
      Planar steady-travel screening with magnetic feedback, not finite 3D housing or temperature prediction.
      Starts, stops, slots and finite ends are not resolved. No hardware rating.
    </Notice>
    <NumberSetting label="Steady exposure" unit="s" value={config.drive.housing_motion?.duration_s ?? 0.1} min={0.000001} step={0.01}
      ariaLabel="Housing steady exposure duration (s)" onCommit={duration} />
    <NumberSetting label="Motion speed" unit="m/s" value={config.drive.target_speed_m_s} min={0} step={0.1} ariaLabel="Housing motion speed (m/s)"
      onCommit={(value) => { config.drive = { ...config.drive, target_speed_m_s: value }; }} />
    {#if inputError || error}
      <p role="alert" class="text-[11px] text-amber-200">Housing motion estimate unavailable: {inputError ?? error}</p>
    {:else if pending}
      <p role="status" class="text-[11px] text-slate-400">Calculating current housing motion settings. No previous estimate is reused.</p>
    {:else if result?.status === "experimental"}
      <p class="text-[11px] text-slate-300" aria-label="Housing calculation method">
        {#if result.estimate.method === "linear_planar_odd_harmonics_region_joule_v2"}
          Linear planar travel harmonics through {result.estimate.max_travel_harmonic}.
          Omitted travel-source power bound: {result.estimate.travel_tail_bound_w?.toPrecision(2)} W.
        {:else}
          Effective-DC shielding, fundamental only. Higher-harmonic heating is not resolved for this stack.
        {/if}
        Driver drag diagnostics remain fundamental-only and can differ from housing results.
      </p>
      <StatGrid ariaLabel="Experimental housing motion results">
        <Stat label="Housing-equivalent drag" value={`${result.estimate.housing_drag_n.toPrecision(3)} N`} />
        <Stat label="Total stack drag" value={`${result.estimate.total_stack_drag_n.toPrecision(3)} N`} />
        <Stat label="Housing Joule heat" value={`${result.estimate.housing_joule_power_w.toPrecision(3)} W`} />
        <Stat label="Housing exposure energy" value={`${result.estimate.housing_energy_j.toPrecision(3)} J`} />
        <Stat label="Total stack Joule heat" value={`${result.estimate.total_stack_joule_power_w.toPrecision(3)} W`} />
        <Stat label="Equivalent travel" value={`${(result.estimate.equivalent_travel_m * 1e3).toPrecision(3)} mm`} />
      </StatGrid>
      <ul class="list-disc space-y-1 pl-4 text-[11px] text-amber-200">
        {#each result.estimate.warnings as warning (warning)}<li>{warning}</li>{/each}
      </ul>
    {:else if result?.status === "unavailable"}
      <p role="alert" class="text-[11px] text-amber-200">Housing motion estimate unavailable: {result.reason}</p>
    {:else}
      <p role="status" class="text-[11px] text-slate-400">Choose a supported housing and motion profile to calculate. No previous estimate is reused.</p>
    {/if}
  {/if}
</section>

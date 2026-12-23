<script lang="ts">
  import Button from "../ui/Button.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import DriverSelector from "./DriverSelector.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import seriesInductorSvg from "../../assets/series-inductor.svg";

  let { config, onOpenDriverCalculator }: {
    config: ConfigStore;
    onOpenDriverCalculator?: () => void;
  } = $props();
</script>

<fieldset class="space-y-2">
  <legend class="text-xs font-semibold text-slate-200">Driver inductor</legend>
  <NumberSetting label="Per phase" unit="µH" value={config.drive.series_inductance_h * 1e6} min={0} step={1}
    ariaLabel="Series inductor per phase (µH)" helpLabel="About series inductance"
    help="One external inductor per driver output. Applies to every phase; 0 means none. Not part of PCB geometry."
    equation={String.raw`V_L = L\frac{\mathrm{d}i}{\mathrm{d}t}`} image={seriesInductorSvg}
    imageAlt="Each driver output connects through an added inductor to a PCB winding."
    onCommit={(v) => { config.drive = { ...config.drive, series_inductance_h: v * 1e-6 }; }} />
  <p class="text-[11px] text-slate-400">Adding inductance can reduce PWM current ripple, but needs more voltage at speed.</p>
</fieldset>
<div class="mt-4 border-t border-slate-700 pt-3"><DriverSelector {config} /></div>
<div class="mt-4 space-y-2 border-t border-slate-700 pt-3">
  <p class="text-xs text-slate-400">These are the motor's saved drive assumptions. Compare other drivers independently in the calculator.</p>
  <Button variant="link" onclick={onOpenDriverCalculator} disabled={!onOpenDriverCalculator}>Open driver calculator</Button>
</div>

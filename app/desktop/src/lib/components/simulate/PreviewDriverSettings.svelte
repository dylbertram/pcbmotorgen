<script lang="ts">
  import Button from "../ui/Button.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import DriverSelector from "./DriverSelector.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import seriesInductorSvg from "../../assets/series-inductor.svg";

  let { config, onOpenDriverCalculator }: {
    config: ConfigStore;
    onOpenDriverCalculator?: () => void;
  } = $props();
</script>

<div class="space-y-3">
  <PanelSection title="Driver inductor" ariaLabel="Driver inductor">
    <NumberSetting label="Per phase" unit="µH" value={config.drive.series_inductance_h * 1e6} min={0} step={1}
      ariaLabel="Series inductor per phase (µH)" helpLabel="About series inductance"
      help="One external inductor per phase at the driver output (0 = none; not on the PCB). Lowers PWM ripple, but needs more voltage at speed."
      equation={String.raw`V_L = L\frac{\mathrm{d}i}{\mathrm{d}t}`} image={seriesInductorSvg}
      imageAlt="Each driver output connects through an added inductor to a PCB winding."
      onCommit={(v) => { config.drive = { ...config.drive, series_inductance_h: v * 1e-6 }; }} />
  </PanelSection>
  <div class="border-t border-slate-700 pt-2.5">
    <DriverSelector {config} />
  </div>
  <div class="space-y-1.5 border-t border-slate-700 pt-2.5">
    <p class="text-[11px] leading-snug text-slate-400">Saved with this motor. Compare other drivers in the calculator.</p>
    <Button variant="link" onclick={onOpenDriverCalculator} disabled={!onOpenDriverCalculator}>Open driver calculator</Button>
  </div>
</div>

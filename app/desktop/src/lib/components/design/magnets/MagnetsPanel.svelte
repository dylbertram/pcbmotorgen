<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { MAX_MAGNET_COUNT } from "../../../types/simulationLimits";
  import MagnetGradeHelper from "./MagnetGradeHelper.svelte";
  import MagnetIsoView from "./MagnetIsoView.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";

  let { config }: { config: ConfigStore } = $props();
</script>

<section id="magnets-heading" aria-label="Magnets" class="space-y-3">
  <div class="settings-grid">
    <NumberSetting id="magnet-count" label="Magnet count" value={config.magnet_count} min={2} max={MAX_MAGNET_COUNT} step={1} integer
      onCommit={(value) => (config.magnet_count = value)} />
    <NumberSetting id="magnet-width" label="X length" unit="mm" value={config.magnet_width_mm}
      min={0.5 * config.pole_pitch_mm} max={1.0 * config.pole_pitch_mm} step={0.1}
      ariaLabel="X Length (mm), magnet length along the travel axis" helpLabel="About X Length"
      help="Magnet length along travel. The default fill factor is 0.75; higher values leave less gap."
      equation={String.raw`k = \frac{W_m}{\tau_p},\qquad g_m = \tau_p - W_m`}
      note={config.magnet_width_mm / config.pole_pitch_mm > 0.85 ? "Flux leakage between adjacent magnets." : undefined} noteTone="warning"
      onCommit={(value) => (config.magnet_width_mm = value)} />
    <NumberSetting id="magnet-cross-width" label="Y width" unit="mm" value={config.magnet_cross_width_mm} min={0.1} max={40} step={0.1}
      ariaLabel="Y Width (mm), magnet width across the stator" helpLabel="About magnet width"
      help="Width across the stator. Sets the active conductor length."
      onCommit={(value) => (config.magnet_cross_width_mm = value)} />
    <NumberSetting id="magnet-height" label="Z thickness" unit="mm" value={config.magnet_height_mm} min={0.1} max={20} step={0.1}
      ariaLabel="Z Thickness (mm), magnetisation-axis thickness" helpLabel="About magnet thickness"
      help={`Thickness along magnetisation. For a coreless motor, aim for at least ${(config.pole_pitch_mm * 0.5).toFixed(1)} mm.`}
      equation={String.raw`h_m \gtrsim \frac{\tau_p}{2}`}
      onCommit={(value) => (config.magnet_height_mm = value)} />
  </div>
  <MagnetGradeHelper {config} />
  <MagnetIsoView {config} />
</section>

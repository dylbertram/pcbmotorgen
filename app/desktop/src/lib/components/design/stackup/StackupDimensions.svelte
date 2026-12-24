<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import TravelStackupView from "./TravelStackupView.svelte";

  let { config }: { config: ConfigStore } = $props();
</script>

<div class="space-y-3">
  <div class="mx-auto w-full max-w-[240px]"><TravelStackupView {config} /></div>
  <div class="settings-grid">
    <NumberSetting id="air-gap" label="Air gap" unit="mm" value={config.air_gap_mm} min={0} step={0.05}
      helpLabel="About air gap" help="Clearance from PCB top to magnets. Smaller gaps increase field strength."
      onCommit={(value) => (config.air_gap_mm = value)} />
  </div>
</div>

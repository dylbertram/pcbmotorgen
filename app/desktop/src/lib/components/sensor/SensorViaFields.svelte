<script lang="ts">
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import ViaSizingGuide from "../pcb/ViaSizingGuide.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import Stat from "../ui/Stat.svelte";
  import StatGrid from "../ui/StatGrid.svelte";

  let { store, tx = false }: { store: SensorStore; tx?: boolean } = $props();
  let name = $derived(tx ? "TX" : "RX");
  let prefix = $derived(tx ? "sensor-tx" : "sensor-rx");
  let holeMm = $derived(tx ? store.config.tx_via_drill_mm : store.config.via_drill_mm);
  let diameter = $derived(tx ? store.config.tx_via_size_mm : store.config.via_size_mm);
  let ringMm = $derived(Number(((diameter - holeMm) / 2).toFixed(12)));
  let barrelMm = $derived(holeMm + 2 * store.config.via_plating_um / 1000);
  const mm = (value: number) => `${value.toFixed(3)} mm`;
</script>

<div class="mt-3 space-y-2.5">
  <div class="settings-grid">
    <NumberSetting label={`${name} via hole size`} unit="mm" id={`${prefix}-via-drill`}
      help="Finished hole diameter. Changing it keeps the ring width fixed."
      value={holeMm} min={0.01} step={0.01} onCommit={(v) => store.setVia(tx, v, ringMm)} />
    <NumberSetting label={`${name} annular ring width`} unit="mm" id={`${prefix}-via-ring`}
      help="Copper around one side of the hole. The outer diameter includes two ring widths."
      value={ringMm} min={0.01} step={0.01} onCommit={(v) => store.setVia(tx, holeMm, v)} />
  </div>
  <StatGrid ariaLabel={`${name} via dimensions`}>
    <Stat label="Via diameter" value={mm(diameter)} helpLabel="About via diameter"
      help="Outer copper diameter. Includes the ring on both sides of the hole."
      equation={String.raw`D_{\mathrm{via}} = D_{\mathrm{hole}} + 2w_{\mathrm{ring}}`} />
    <Stat label="Barrel outer diameter" value={mm(barrelMm)} />
  </StatGrid>
  <Disclosure title="Via sizing diagram">
    <ViaSizingGuide {holeMm} {ringMm} {barrelMm} showStats={false} />
  </Disclosure>
</div>

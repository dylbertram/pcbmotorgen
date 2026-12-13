<script lang="ts">
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import ViaSizingGuide from "../pcb/ViaSizingGuide.svelte";
  import DimensionField from "../pcb/DimensionField.svelte";

  let { store, tx = false }: { store: SensorStore; tx?: boolean } = $props();
  let name = $derived(tx ? "TX" : "RX");
  let prefix = $derived(tx ? "sensor-tx" : "sensor-rx");
  let holeMm = $derived(tx ? store.config.tx_via_drill_mm : store.config.via_drill_mm);
  let diameter = $derived(tx ? store.config.tx_via_size_mm : store.config.via_size_mm);
  let ringMm = $derived(Number(((diameter - holeMm) / 2).toFixed(12)));
  let barrelMm = $derived(holeMm + 2 * store.config.via_plating_um / 1000);
</script>

<ViaSizingGuide {holeMm} {ringMm}>
  <DimensionField label={`${name} via hole size (mm)`} id={`${prefix}-via-drill`}
    help="Finished hole diameter. Changing it keeps the ring width fixed."
    value={holeMm} min={0.01} step={0.01} onCommit={(v) => store.setVia(tx, v, ringMm)} />
  <DimensionField label={`${name} annular ring width (mm)`} id={`${prefix}-via-ring`}
    help="Copper around one side of the hole. The outer diameter includes two ring widths."
    value={ringMm} min={0.01} step={0.01} onCommit={(v) => store.setVia(tx, holeMm, v)} />
  <p class="flex flex-wrap justify-between gap-1 text-xs text-slate-300">
    Barrel outer diameter
    <span class="tabular-nums">{barrelMm.toFixed(3)} mm</span>
  </p>
</ViaSizingGuide>

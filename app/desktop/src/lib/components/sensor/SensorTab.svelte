<script lang="ts">
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Field from "../ui/Field.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import SelectMenu from "../ui/SelectMenu.svelte";
  import Stat from "../ui/Stat.svelte";
  import StatGrid from "../ui/StatGrid.svelte";
  import SensorViaFields from "./SensorViaFields.svelte";

  let { store, onImportCad }: { store: SensorStore; onImportCad: () => void } = $props();
  const sources = $derived([
    ...(store.cadGeometry ? [{ value: "imported", label: store.cadGeometry.source_file_name || "Imported DXF design" }] : []),
    { value: "generated", label: "Inductive sensor" },
    { value: "load", label: "Load design from file…", action: true },
  ]);
  const bounds = $derived(store.error ? undefined : store.geometry?.board_bounds_mm);

</script>

<div class="sensor-settings min-w-0 space-y-4">
  <div class="space-y-2">
    <Field label="Routing source" for="sensor-source" wide>
      <SelectMenu id="sensor-source" label="Routing source" items={sources} value={store.cadGeometry ? "imported" : "generated"}
        onChange={value => {
          if (value === "load") onImportCad();
          if (value === "generated") store.cadGeometry = null;
        }} />
    </Field>
    {#if store.cadGeometry}
      <p class="text-[11px] leading-relaxed text-slate-400">Imported CAD sets the trace paths and widths. Choose Inductive sensor to return to the generator.</p>
    {/if}
  </div>

  <PanelSection title="Sensor dimensions" level={2}>
    <div class="settings-grid">
      <NumberSetting label="Travel" unit="mm" id="sensor-travel" value={store.config.travel_mm} min={1} step={1} onCommit={(v) => store.set("travel_mm", v)}
        help="How far the target moves over the sensor." />
      <NumberSetting label="Target length" unit="mm" id="sensor-target-length" value={store.config.target_length_mm} min={1} step={1} onCommit={(v) => store.set("target_length_mm", v)}
        help="Length of the metal target along the travel. The receivers are longer than the travel by this much, so the whole target stays over them." />
      <NumberSetting label="X start" unit="mm" id="sensor-x-start" value={store.config.x_start_mm} step={1} onCommit={(v) => store.set("x_start_mm", v)} />
      <NumberSetting label="Amplitude" unit="mm" id="sensor-amplitude" value={store.config.amplitude_mm} min={0.1} step={0.1} onCommit={(v) => store.set("amplitude_mm", v)} />
      <NumberSetting label="Turns per receiver" id="sensor-turns" value={store.config.turns} min={1} max={8} step={1} integer onCommit={(v) => store.set("turns", v)}
        help="More than 2 turns need a wider trace gap, because the vias of the middle turns sit between their neighbors." />
    </div>
    <div class="mt-3 border-t border-slate-700 pt-3" aria-label="Derived sensor dimensions">
      <StatGrid>
        <Stat label="Wavelength" help="Length of one sensing period: travel plus target length."
          value={`${(store.config.travel_mm + store.config.target_length_mm).toFixed(1)} mm`} />
        <Stat label="Board length" help="Length of the copper including the transmitter and leads, measured between trace centerlines. Add your edge margin for the board outline."
          value={bounds ? `${(bounds[2] - bounds[0]).toFixed(1)} mm` : "—"} />
        <Stat label="Board width" help="Width of the copper across travel, measured between trace centerlines. Add your edge margin for the board outline."
          value={bounds ? `${(bounds[3] - bounds[1]).toFixed(1)} mm` : "—"} />
      </StatGrid>
    </div>
  </PanelSection>

  <PanelSection title="Traces & board" level={2}>
    <div class="settings-grid">
      <NumberSetting label="Minimum trace width" unit="mm" id="sensor-min-trace-width" value={store.config.min_trace_mm} min={0.01} step={0.001} onCommit={(v) => store.set("min_trace_mm", v)}
        help="Smallest trace your manufacturer can make. Both RX and TX widths must meet this limit." />
      <NumberSetting label="Minimum trace gap" unit="mm" id="sensor-clearance" value={store.config.min_clearance_mm} min={0.01} step={0.01} onCommit={(v) => store.set("min_clearance_mm", v)}
        help="Minimum space between trace edges. For TX, subtract trace width from strand pitch." />
      <NumberSetting label="Via plating" unit="µm" id="sensor-via-plating" value={store.config.via_plating_um} min={5} max={100} step={5} onCommit={(v) => store.set("via_plating_um", v)}
        help="Copper thickness on each side of the finished hole. Plating must fit inside the annular ring." />
      <NumberSetting label="KiCad spline step" unit="mm" id="sensor-arc-step" value={store.config.arc_step_mm} min={0.02} step={0.05} onCommit={(v) => store.set("arc_step_mm", v)} />
    </div>
  </PanelSection>

  <PanelSection title="Receiver" level={2}>
    <div class="settings-grid">
      <NumberSetting label="RX trace width" unit="mm" id="sensor-rx-width" value={store.config.trace_width_mm} min={0.01} step={0.01} onCommit={(v) => store.set("trace_width_mm", v)} />
      <NumberSetting label="RX trace gap" unit="mm" id="sensor-rx-gap" value={store.config.trace_gap_mm} min={0.01} step={0.01} onCommit={(v) => store.set("trace_gap_mm", v)} />
      <NumberSetting label="Chip lead-in length" unit="mm" id="sensor-chip-lead" value={store.config.chip_lead_in_mm} min={1} step={1} onCommit={(v) => store.set("chip_lead_in_mm", v)} />
      <NumberSetting label="Bulge apex offset" unit="mm" id="sensor-bulge-offset" value={store.config.bulge_apex_offset_mm} step={0.1} onCommit={(v) => store.set("bulge_apex_offset_mm", v)} />
    </div>
    <SensorViaFields {store} />
  </PanelSection>

  <PanelSection title="Transmitter" level={2}>
    {#snippet actions()}
      <Checkbox label="Generate OSC spiral" checked={store.config.tx_enabled} onChange={(on) => store.set("tx_enabled", on)} />
    {/snippet}
    {#if store.config.tx_enabled}
      <div class="settings-grid">
        <NumberSetting label="RX/TX left gap" unit="mm" id="sensor-rx-tx-gap" value={store.config.rx_tx_gap_mm} min={0.1} step={0.05} onCommit={(v) => store.set("rx_tx_gap_mm", v)}
          help="How far the transmitter reaches past the receivers on the lead side. A longer reach keeps the signal without a target low. It must stay below the chip lead-in length." />
        <NumberSetting label="TX strand pitch" unit="mm" id="sensor-tx-pitch" value={store.config.tx_strand_pitch_mm} min={0.1} step={0.05} onCommit={(v) => store.set("tx_strand_pitch_mm", v)} />
        <NumberSetting label="TX corner offset" unit="mm" id="sensor-tx-corner" value={store.config.tx_corner_offset_mm} min={0.1} step={0.1} onCommit={(v) => store.set("tx_corner_offset_mm", v)}
          help="How far the transmitter reaches past the receivers at the far end. Keep it close to the RX/TX left gap." />
        <NumberSetting label="TX trace width" unit="mm" id="sensor-tx-width" value={store.config.tx_trace_width_mm} min={0.01} step={0.01} onCommit={(v) => store.set("tx_trace_width_mm", v)} />
      </div>
      <p class="text-xs text-slate-400">TX trace gap: {(store.config.tx_strand_pitch_mm - store.config.tx_trace_width_mm).toFixed(3)} mm</p>
      <SensorViaFields {store} tx />
    {/if}
  </PanelSection>

</div>

<style>
  .sensor-settings { container-type: inline-size; }
</style>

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
    ...(store.cadGeometry ? [{ value: "imported", label: store.cadGeometry.source_file_name || "Imported DXF" }] : []),
    { value: "generated", label: "Inductive sensor" },
    { value: "load", label: "Import DXF…", action: true },
  ]);
  const bounds = $derived(store.error ? undefined : store.geometry?.board_bounds_mm);
  const txGap = $derived(store.config.tx_strand_pitch_mm - store.config.tx_trace_width_mm);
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
      <p class="text-[11px] leading-relaxed text-slate-400">Imported DXF sets paths and widths. Select Inductive sensor to use the generator.</p>
    {/if}
  </div>

  <PanelSection title="Sensor dimensions" level={2}>
    <div class="settings-grid">
      <NumberSetting label="Travel" unit="mm" id="sensor-travel" value={store.config.travel_mm} min={1} step={1} onCommit={(v) => store.set("travel_mm", v)}
        help="How far the target moves over the sensor." />
      <NumberSetting label="Target length" unit="mm" id="sensor-target-length" value={store.config.target_length_mm} min={1} step={1} onCommit={(v) => store.set("target_length_mm", v)}
        help="Metal target length along travel. Receivers extend by this amount so the target stays covered." />
      <NumberSetting label="X start" unit="mm" id="sensor-x-start" value={store.config.x_start_mm} step={1} onCommit={(v) => store.set("x_start_mm", v)} />
      <NumberSetting label="Amplitude" unit="mm" id="sensor-amplitude" value={store.config.amplitude_mm} min={0.1} step={0.1} onCommit={(v) => store.set("amplitude_mm", v)} />
      <NumberSetting label="Turns per receiver" id="sensor-turns" value={store.config.turns} min={1} max={8} step={1} integer onCommit={(v) => store.set("turns", v)}
        help="Over 2 turns requires a wider trace gap so middle-turn vias clear neighboring traces." />
    </div>
    <div class="mt-3 border-t border-slate-700 pt-3">
      <dl class="sensor-derived-stats grid grid-cols-2 gap-x-3 gap-y-2" aria-label="Derived sensor dimensions">
        <Stat label="Wavelength" help="One sensing period: travel + target length."
          value={`${(store.config.travel_mm + store.config.target_length_mm).toFixed(1)} mm`} />
        <Stat label="Board length" help="Copper length including TX and leads, centerline to centerline. Add edge margin for board outline."
          value={bounds ? `${(bounds[2] - bounds[0]).toFixed(1)} mm` : "—"} />
        <Stat label="Board width" help="Copper width across travel, centerline to centerline. Add edge margin for board outline."
          value={bounds ? `${(bounds[3] - bounds[1]).toFixed(1)} mm` : "—"} />
      </dl>
    </div>
  </PanelSection>

  <PanelSection title="Traces & board" level={2}>
    <div class="settings-grid">
      <NumberSetting label="Minimum trace width" unit="mm" id="sensor-min-trace-width" value={store.config.min_trace_mm} min={0.01} step={0.001} onCommit={(v) => store.set("min_trace_mm", v)}
        help="Fab minimum trace width. Applies to both RX and TX." />
      <NumberSetting label="Minimum trace gap" unit="mm" id="sensor-clearance" value={store.config.min_clearance_mm} min={0.01} step={0.01} onCommit={(v) => store.set("min_clearance_mm", v)}
        help="Minimum edge-to-edge trace gap. TX gap equals strand pitch minus trace width." />
      <NumberSetting label="Via plating" unit="µm" id="sensor-via-plating" value={store.config.via_plating_um} min={5} max={100} step={5} onCommit={(v) => store.set("via_plating_um", v)}
        help="Plating thickness per hole wall. Must fit inside the annular ring." />
      <NumberSetting label="KiCad spline step" unit="mm" id="sensor-arc-step" value={store.config.arc_step_mm} min={0.02} step={0.05} onCommit={(v) => store.set("arc_step_mm", v)}
        help="Step length used to approximate sensor splines as straight KiCad tracks." />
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
      <Checkbox label="Generate TX spiral" help="Includes the oscillator (OSC) transmitter spiral around the receivers." checked={store.config.tx_enabled} onChange={(on) => store.set("tx_enabled", on)} />
    {/snippet}
    {#if store.config.tx_enabled}
      <div class="settings-grid">
        <NumberSetting label="RX/TX left gap" unit="mm" id="sensor-rx-tx-gap" value={store.config.rx_tx_gap_mm} min={0.1} step={0.05} onCommit={(v) => store.set("rx_tx_gap_mm", v)}
          help="TX overhang past RX on the lead side. Longer overhang lowers zero-target offset; must be less than chip lead-in length." />
        <NumberSetting label="TX strand pitch" unit="mm" id="sensor-tx-pitch" value={store.config.tx_strand_pitch_mm} min={0.1} step={0.05} onCommit={(v) => store.set("tx_strand_pitch_mm", v)} />
        <NumberSetting label="TX corner offset" unit="mm" id="sensor-tx-corner" value={store.config.tx_corner_offset_mm} min={0.1} step={0.1} onCommit={(v) => store.set("tx_corner_offset_mm", v)}
          help="TX overhang past RX at the far end. Keep close to RX/TX left gap." />
        <NumberSetting label="TX trace width" unit="mm" id="sensor-tx-width" value={store.config.tx_trace_width_mm} min={0.01} step={0.01} onCommit={(v) => store.set("tx_trace_width_mm", v)} />
      </div>
      <div class="mt-2.5">
        <StatGrid ariaLabel="Transmitter trace gap">
          <Stat label="TX trace gap" value={`${txGap.toFixed(3)} mm`}
            tone={txGap < store.config.min_clearance_mm ? "warning" : "normal"} />
        </StatGrid>
      </div>
      <SensorViaFields {store} tx />
    {/if}
  </PanelSection>

</div>

<style>
  .sensor-settings { container-type: inline-size; }
  @container (min-width: 240px) {
    .sensor-derived-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
</style>

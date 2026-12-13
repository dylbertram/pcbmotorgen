<script lang="ts">
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import SensorParamField from "../pcb/DimensionField.svelte";
  import SensorViaFields from "./SensorViaFields.svelte";

  import RoutingSelect from "../design/routing/RoutingSelect.svelte";

  let { store, onImportCad }: { store: SensorStore; onImportCad: () => void } = $props();
  const sources = $derived([
    ...(store.cadGeometry ? [{ value: "imported", label: store.cadGeometry.source_file_name || "Imported DXF design" }] : []),
    { value: "generated", label: "Inductive sensor" },
    { value: "load", label: "Load design from file…", action: true },
  ]);

</script>

<div class="sensor-settings min-w-0 divide-y divide-slate-700">
  <section class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-xs text-slate-300">
    <label for="sensor-source" class="font-medium">Routing source</label>
    <RoutingSelect id="sensor-source" label="Routing source" items={sources} value={store.cadGeometry ? "imported" : "generated"}
      onChange={value => {
        if (value === "load") onImportCad();
        if (value === "generated") store.cadGeometry = null;
      }} />
    {#if store.cadGeometry}
      <p class="col-span-2 text-slate-400">Imported CAD sets the trace paths and widths. Choose Inductive sensor to return to the generator.</p>
    {/if}
  </section>

  <section aria-labelledby="sensor-dimensions-heading">
    <h2 id="sensor-dimensions-heading" class="mb-3">Sensor dimensions</h2>
    <div class="sensor-fields">
      <SensorParamField label="Wavelength λ (mm)" id="sensor-wavelength" value={store.config.lambda_mm} min={1} step={1} onCommit={(v) => store.set("lambda_mm", v)} />
      <SensorParamField label="X start (mm)" id="sensor-x-start" value={store.config.x_start_mm} step={1} onCommit={(v) => store.set("x_start_mm", v)} />
      <SensorParamField label="Amplitude (mm)" id="sensor-amplitude" value={store.config.amplitude_mm} min={0.1} step={0.1} onCommit={(v) => store.set("amplitude_mm", v)} />
      <SensorParamField label="Turns per receiver" id="sensor-turns" value={store.config.turns} min={1} max={8} step={1} integer onCommit={(v) => store.set("turns", v)} />
    </div>
  </section>

  <section aria-labelledby="sensor-board-heading">
    <h2 id="sensor-board-heading" class="mb-3">Traces &amp; board</h2>
    <div class="sensor-fields">
      <SensorParamField label="Minimum trace width (mm)" id="sensor-min-trace-width" value={store.config.min_trace_mm} min={0.01} step={0.001} onCommit={(v) => store.set("min_trace_mm", v)}
        help="Smallest trace your manufacturer can make. Both RX and TX widths must meet this limit." />
      <SensorParamField label="Minimum trace gap (mm)" id="sensor-clearance" value={store.config.min_clearance_mm} min={0.01} step={0.01} onCommit={(v) => store.set("min_clearance_mm", v)}
        help="Minimum space between trace edges. For TX, subtract trace width from strand pitch." />
      <SensorParamField label="Via plating (µm)" id="sensor-via-plating" value={store.config.via_plating_um} min={5} max={100} step={5} onCommit={(v) => store.set("via_plating_um", v)}
        help="Copper thickness on each side of the finished hole. Plating must fit inside the annular ring." />
      <SensorParamField label="KiCad spline step (mm)" id="sensor-arc-step" value={store.config.arc_step_mm} min={0.02} step={0.05} onCommit={(v) => store.set("arc_step_mm", v)} />
    </div>
  </section>

  <section aria-labelledby="sensor-receiver-heading">
    <h2 id="sensor-receiver-heading" class="mb-3">Receiver</h2>
    <div class="sensor-fields">
      <SensorParamField label="RX trace width (mm)" id="sensor-rx-width" value={store.config.trace_width_mm} min={0.01} step={0.01} onCommit={(v) => store.set("trace_width_mm", v)} />
      <SensorParamField label="RX trace gap (mm)" id="sensor-rx-gap" value={store.config.trace_gap_mm} min={0.01} step={0.01} onCommit={(v) => store.set("trace_gap_mm", v)} />
      <SensorParamField label="Chip lead-in length (mm)" id="sensor-chip-lead" value={store.config.chip_lead_in_mm} min={1} step={1} onCommit={(v) => store.set("chip_lead_in_mm", v)} />
      <SensorParamField label="Bulge apex offset (mm)" id="sensor-bulge-offset" value={store.config.bulge_apex_offset_mm} step={0.1} onCommit={(v) => store.set("bulge_apex_offset_mm", v)} />
    </div>
    <SensorViaFields {store} />
  </section>

  <section aria-labelledby="sensor-tx-heading">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id="sensor-tx-heading">Transmitter</h2>
      <label class="inline-flex items-center gap-2 text-xs text-slate-300">
        <input
          type="checkbox"
          aria-label="Generate OSC spiral"
          checked={store.config.tx_enabled}
          onchange={(event) => store.set("tx_enabled", (event.currentTarget as HTMLInputElement).checked)}
          class="accent-emerald-500"
        />
        Generate OSC spiral
      </label>
    </div>
    {#if store.config.tx_enabled}
      <div class="sensor-fields">
        <SensorParamField label="RX/TX left gap (mm)" id="sensor-rx-tx-gap" value={store.config.rx_tx_gap_mm} min={0.1} step={0.05} onCommit={(v) => store.set("rx_tx_gap_mm", v)} />
        <SensorParamField label="TX strand pitch (mm)" id="sensor-tx-pitch" value={store.config.tx_strand_pitch_mm} min={0.1} step={0.05} onCommit={(v) => store.set("tx_strand_pitch_mm", v)} />
        <SensorParamField label="TX corner offset (mm)" id="sensor-tx-corner" value={store.config.tx_corner_offset_mm} min={0.1} step={0.1} onCommit={(v) => store.set("tx_corner_offset_mm", v)} />
        <SensorParamField label="TX trace width (mm)" id="sensor-tx-width" value={store.config.tx_trace_width_mm} min={0.01} step={0.01} onCommit={(v) => store.set("tx_trace_width_mm", v)} />
      </div>
      <p class="mt-2 text-xs text-slate-300">TX trace gap: {(store.config.tx_strand_pitch_mm - store.config.tx_trace_width_mm).toFixed(3)} mm</p>
      <SensorViaFields {store} tx />
    {/if}
  </section>

</div>

<style>
  .sensor-settings { container-type: inline-size; }
  section { padding-block: 1rem; }
  section:first-child { padding-top: 0; }
  h2 { font-size: 0.875rem; font-weight: 600; color: rgb(var(--slate-100)); }
  .sensor-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
    gap: 0.5rem 1rem;
  }
</style>

<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import ViaSizingGuide from "../../pcb/ViaSizingGuide.svelte";

  let { config, traceWidthMm, onTraceWidthChange }: {
    config: ConfigStore;
    traceWidthMm?: number;
    onTraceWidthChange?: (width: number) => void;
  } = $props();

  const sizingFields = [
    { key: "trace_width_mm", id: "motor-trace-width", label: "Trace width", min: 0.01, help: "Copper width used in the board and DXF. Must be at least the minimum trace width." },
    { key: "min_trace_mm", id: "motor-min-trace-width", label: "Minimum trace width", min: 0.01, help: "Smallest trace your PCB manufacturer can make." },
    { key: "min_space_mm", id: "motor-trace-gap", label: "Minimum trace gap", min: 0.01, help: "Smallest allowed clearance between copper traces." },
  ] as const;
</script>

<PanelSection title="Traces & board">
  <div class="settings-grid">
    {#each sizingFields as field (field.key)}
      <NumberSetting id={field.id} label={field.label} help={field.help} unit="mm" min={field.min} step={0.01}
        value={field.key === "trace_width_mm" ? traceWidthMm ?? config.trace_width_mm : config[field.key]}
        onCommit={(value) => {
          if (field.key === "trace_width_mm" && onTraceWidthChange) onTraceWidthChange(value);
          else config[field.key] = value;
        }} />
    {/each}
  </div>
</PanelSection>
<PanelSection title="Vias">
  <div class="settings-grid">
    <NumberSetting id="motor-via-drill" label="Via hole size" unit="mm" value={config.min_via_drill_mm} min={0.01} step={0.01}
      help="Drilled hole diameter, excluding the copper ring."
      helpLabel="About via hole size" onCommit={(value) => config.min_via_drill_mm = value} />
    <NumberSetting id="motor-via-annular-ring" label="Annular ring width" unit="mm" value={config.min_via_annular_ring_mm} min={0.01} step={0.01}
      helpLabel="About annular ring width" help="Copper width on one side of the hole. Both sides count toward the outer diameter."
      equation={String.raw`D_{\mathrm{via}} = D_{\mathrm{hole}} + 2w_{\mathrm{ring}}`}
      onCommit={(value) => config.min_via_annular_ring_mm = value} />
    <NumberSetting label="Via plating" unit="µm" value={Math.round(config.drive.via_plating_m * 1e6)} min={5} max={100} step={5}
      ariaLabel="Via plating thickness (µm)" helpLabel="About via plating"
      help="Barrel plating thickness. 25 µm is the IPC class 2 minimum average."
      onCommit={(value) => config.drive = { ...config.drive, via_plating_m: value * 1e-6 }} />
  </div>
  <ViaSizingGuide holeMm={config.min_via_drill_mm} ringMm={config.min_via_annular_ring_mm} />
</PanelSection>

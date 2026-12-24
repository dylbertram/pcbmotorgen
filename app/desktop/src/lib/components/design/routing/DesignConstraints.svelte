<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { MotionStore } from "../../../stores/motion.svelte";
  import type { RoutingDimensionsDto } from "../../../types";
  import { stripBoundsDomainMm } from "../../../geometry/moverBounds";
  import type { TraceMeasure } from "../../../preview/previewGeometry";
  import { MAX_ACTIVE_TRACE_WIDTH_MM, MIN_ACTIVE_TRACE_WIDTH_MM } from "../../../constraints/activeTraceWidth";
  import Button from "../../ui/Button.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import Formula from "../../ui/Formula.svelte";
  import electricalPitchSvg from "../../../assets/electrical-pitch.svg";
  import TravelIsoView from "./TravelIsoView.svelte";
  import ConstraintReadouts from "./ConstraintReadouts.svelte";

  let { config, motion, measuredTrace, routingDimensions }: {
    config: ConfigStore;
    motion: MotionStore;
    measuredTrace: TraceMeasure | null;
    routingDimensions: RoutingDimensionsDto | null;
  } = $props();
  const stripBounds = $derived(stripBoundsDomainMm(config, motion));
  const widthNote = $derived.by(() => {
    if (config.active_area_width_override_mm !== null) return "Custom";
    if (config.imported_copper_center_mm !== null) return "Auto: centered on imported copper";
    return config.automatic_trace_width.widened
      ? "Auto: widened for clearance" : "Auto: 1.5× magnet width";
  });
</script>

<PanelSection id="design-constraints-heading" title="Geometry & travel" ariaLabel="Design constraints">
  <div class="settings-grid">
    <NumberSetting id="desired-travel" label="Travel" unit="mm" value={config.desired_travel_mm} min={0.1} max={400} step={0.5}
      ariaLabel="Desired travel (center-to-center)" helpLabel="About desired travel"
      help="Center-to-center travel. Whole braid periods cover mover span plus this distance; because period and strand counts must be coprime, available travel can exceed the target."
      equation={String.raw`L_{\mathrm{board}} \ge L_{\mathrm{mover}} + d`}
      onCommit={(value) => (config.desired_travel_mm = value)} />
    <div>
      <NumberSetting id="active-trace-width" label="Active trace width" unit="mm" value={config.active_area_width_mm}
        min={MIN_ACTIVE_TRACE_WIDTH_MM} max={MAX_ACTIVE_TRACE_WIDTH_MM} step={0.1}
        note={config.active_area_width_override_mm === null ? widthNote : undefined}
        help="Trace width across travel. Auto uses 1.5× magnet width (near-minimum heat for a given force) and widens if traces or vias need clearance. Going wider gives more force per amp, with more resistance and lower efficiency."
        equation={String.raw`W_{\mathrm{trace}} = 1.5\,W_{\mathrm{magnet}}`}
        onCommit={(value) => (config.active_area_width_override_mm = value)} />
      {#if config.active_area_width_override_mm !== null}
        <div class="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>{widthNote}</span>
          <Button variant="link" onclick={() => (config.active_area_width_override_mm = null)}>Reset to auto</Button>
        </div>
      {/if}
    </div>
    <NumberSetting id="electrical-pitch" label="Electrical pitch" unit="mm" value={config.electrical_pitch_mm} min={0.1} max={40} step={0.1}
      ariaLabel="Electrical pitch P_e (mm)" helpLabel="About electrical pitch"
      image={electricalPitchSvg} imageAlt="One electrical cycle spans a north and south pole."
      help="One cycle spans two poles. Magnets longer than half the pitch fail validation. Generated copper follows pitch; imported or edited copper does not."
      equation={String.raw`\tau_p = \frac{P_e}{2}`}
      onCommit={(value) => { config.electrical_pitch_mm = value; }}>
      {#snippet labelExtra()}<Formula tex="P_e" />{/snippet}
    </NumberSetting>
  </div>
  <div class="mt-1">
    <div class="w-full">
      <TravelIsoView {config} {measuredTrace} stripStartMm={stripBounds.startMm} stripEndMm={stripBounds.endMm} />
    </div>
  </div>
  <ConstraintReadouts {config} {measuredTrace} {routingDimensions} />
</PanelSection>

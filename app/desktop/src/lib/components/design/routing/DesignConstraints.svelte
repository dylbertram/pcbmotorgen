<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { MotionStore } from "../../../stores/motion.svelte";
  import type { RoutingDimensionsDto } from "../../../types";
  import type { CadGeometry } from "../../../types/dxf";
  import { stripBoundsDomainMm } from "../../../geometry/moverBounds";
  import type { TraceMeasure } from "../../../preview/previewGeometry";
  import { MAX_ACTIVE_TRACE_WIDTH_MM, MIN_ACTIVE_TRACE_WIDTH_MM } from "../../../constraints/activeTraceWidth";
  import Button from "../../ui/Button.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import Formula from "../../ui/Formula.svelte";
  import electricalPitchSvg from "../../../assets/electrical-pitch.svg";
  import TravelIsoView from "./TravelIsoView.svelte";
  import ConstraintReadouts from "./ConstraintReadouts.svelte";
  import ValidationWarning from "./ValidationWarning.svelte";

  let { config, motion, measuredTrace, routingDimensions, cadGeometry = null }: {
    config: ConfigStore;
    motion: MotionStore;
    measuredTrace: TraceMeasure | null;
    routingDimensions: RoutingDimensionsDto | null;
    cadGeometry?: CadGeometry | null;
  } = $props();
  const stripBounds = $derived(stripBoundsDomainMm(config, motion));
  const widthNote = $derived.by(() => {
    if (config.active_area_width_override_mm !== null) return "Set by you";
    if (config.imported_copper_center_mm !== null) return "Automatic: centered on the imported copper";
    return config.automatic_trace_width.widened
      ? "Automatic: widened to keep clearances" : "Automatic: 1.5 × magnet width";
  });
</script>

<section id="design-constraints-heading" aria-label="Design constraints">
  <div class="settings-grid">
    <NumberSetting id="desired-travel" label="Travel" unit="mm" value={config.desired_travel_mm} min={0.1} max={400} step={0.5}
      ariaLabel="Desired travel (center-to-center)" helpLabel="About desired travel"
      help="Center-to-center travel. The braid adds whole periods until its copper covers the mover span plus this distance. The period count cannot share a factor with the strand count, so the board can allow more travel than you ask for."
      equation={String.raw`L_{\mathrm{board}} \ge L_{\mathrm{mover}} + d`}
      onCommit={(value) => (config.desired_travel_mm = value)} />
    <div>
      <NumberSetting id="active-trace-width" label="Active trace width" unit="mm" value={config.active_area_width_mm}
        min={MIN_ACTIVE_TRACE_WIDTH_MM} max={MAX_ACTIVE_TRACE_WIDTH_MM} step={0.1} note={widthNote}
        help="Width of the traces across travel. Automatic is 1.5 × the magnet width, which makes the least heat for a given force: within 2% of the best efficiency in the nine designs checked. It widens when traces or vias would be too close. In the default design, 2 × gives about 10% more force per amp, but 28% more resistance and 3% less efficiency. Type a value to override it."
        equation={String.raw`W_{\mathrm{trace}} = 1.5\,W_{\mathrm{magnet}}`}
        onCommit={(value) => (config.active_area_width_override_mm = value)} />
      {#if config.active_area_width_override_mm !== null}
        <Button variant="link" onclick={() => (config.active_area_width_override_mm = null)}>Use automatic width</Button>
      {/if}
    </div>
    <NumberSetting id="electrical-pitch" label="Electrical pitch" unit="mm" value={config.electrical_pitch_mm} min={0.1} max={40} step={0.1}
      ariaLabel="Electrical pitch P_e (mm)" helpLabel="About electrical pitch"
      image={electricalPitchSvg} imageAlt="One electrical cycle spans a north and south pole."
      help="A cycle spans two poles. Oversized magnets cause a design error. Generated copper follows pitch; imported copper does not."
      equation={String.raw`\tau_p = \frac{P_e}{2}`}
      onCommit={(value) => { config.electrical_pitch_mm = value; }}>
      {#snippet labelExtra()}<Formula tex="P_e" />{/snippet}
    </NumberSetting>
  </div>
  <div class="mt-2">
    <div class="w-full">
      <TravelIsoView {config} {measuredTrace} stripStartMm={stripBounds.startMm} stripEndMm={stripBounds.endMm} />
    </div>
  </div>
  <ConstraintReadouts {config} {measuredTrace} {routingDimensions} />
</section>
<ValidationWarning {config} {cadGeometry} />

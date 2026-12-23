<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { MotionStore } from "../../../stores/motion.svelte";
  import type { RoutingDimensionsDto } from "../../../types";
  import type { CadGeometry } from "../../../types/dxf";
  import { stripBoundsDomainMm } from "../../../geometry/moverBounds";
  import type { TraceMeasure } from "../../../preview/previewGeometry";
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
</script>

<section id="design-constraints-heading" aria-label="Design constraints">
  <div class="settings-grid">
    <NumberSetting id="desired-travel" label="Travel" unit="mm" value={config.desired_travel_mm} min={0.1} max={400} step={0.5}
      ariaLabel="Desired travel (center-to-center)" helpLabel="About desired travel"
      help="Center-to-center travel. The copper must cover the mover span plus this distance."
      equation={String.raw`L_{\mathrm{active}} = L_{\mathrm{mover}} + d`}
      onCommit={(value) => (config.desired_travel_mm = value)} />
    <NumberSetting id="active-area-width" label="Active area width" unit="mm" value={config.active_area_width_mm} min={1} max={80} step={0.1}
      onCommit={(value) => (config.active_area_width_mm = value)} />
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
  <ConstraintReadouts {config} measuredTraceLengthMm={measuredTrace?.traceLengthMm ?? null} {routingDimensions} />
</section>
<ValidationWarning {config} {cadGeometry} />

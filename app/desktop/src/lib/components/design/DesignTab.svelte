<script lang="ts">
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { BackplaneAnalysis, DriveBackplane, CadGeometry, RoutingDimensionsDto } from "../../types";
  import BackplanePanel from "./stackup/BackplanePanel.svelte";
  import MagnetsPanel from "./magnets/MagnetsPanel.svelte";
  import DrivePanel from "./drive/DrivePanel.svelte";
  import type { MotionStore } from "../../stores/motion.svelte";
  import type { TraceMeasure } from "../../preview/previewGeometry";
  import DesignConstraints from "./routing/DesignConstraints.svelte";
  import RoutingSourcePanel from "./routing/RoutingSourcePanel.svelte";
  import TracesBoardPanel from "./routing/TracesBoardPanel.svelte";
  import RoutingOrientationPanel from "./routing/RoutingOrientationPanel.svelte";
  import ScrollArea from "../ui/ScrollArea.svelte";
  import type { DesignPanelId } from "../../preview/previewPanels";

  let {
    config,
    motion,
    measuredTrace = null,
    routingDimensions = null,
    cadGeometry = null,
    onImportCad,
    onUseGenerated,
    onGeometryChange,
    backplaneAnalysis = null,
    driveBackplane = null,
    onShowBackplaneResults,
    section = "routing",
  }: {
    config: ConfigStore;
    motion: MotionStore;
    measuredTrace?: TraceMeasure | null;
    routingDimensions?: RoutingDimensionsDto | null;
    cadGeometry?: CadGeometry | null;
    onImportCad: () => void;
    onUseGenerated: () => void;
    onGeometryChange?: (geometry: CadGeometry) => void;
    backplaneAnalysis?: BackplaneAnalysis | null;
    driveBackplane?: DriveBackplane | null;
    onShowBackplaneResults?: () => void;
    section?: DesignPanelId;
  } = $props();
</script>

<ScrollArea
  id="design-settings-scroll"
  class="h-full"
  viewportClass="p-3"
  aria-label={`${section} settings`}
>
  <div class="design-settings space-y-3">
    {#if section === "stackup"}

      <BackplanePanel {config} {backplaneAnalysis} {driveBackplane} onShowResults={onShowBackplaneResults} />
    {:else if section === "routing"}

      <section id="topology-board-heading" class="space-y-3" aria-label="Routing">
        <RoutingSourcePanel {config} cadGeometryActive={cadGeometry !== null} cadSourceFileName={cadGeometry?.source_file_name} {onImportCad} {onUseGenerated} />
        {#if cadGeometry}
          <div
            class="text-xs text-slate-300"
            role="group"
            aria-label="Imported CAD pattern"
          >
            <p class="text-sky-300">Imported paths are active. Choose a generator to replace them.</p>
            <dl class="mt-2 grid grid-cols-3 gap-2">
              <div>
                <dt>Copper layers</dt>
                <dd class="font-mono text-xs text-slate-200">{cadGeometry.layer_z_mm.length}</dd>
              </div>
              <div>
                <dt>Trace elements</dt>
                <dd class="font-mono text-xs text-slate-200">
                  {cadGeometry.routing.segments.length + cadGeometry.routing.curves.length + (cadGeometry.routing.splines?.length ?? 0)}
                </dd>
              </div>
              <div>
                <dt>Vias</dt>
                <dd class="font-mono text-xs text-slate-200">{cadGeometry.routing.vias.length}</dd>
              </div>
            </dl>
          </div>
        {/if}
        <RoutingOrientationPanel {config} geometry={cadGeometry} {onGeometryChange} />
        <DesignConstraints {config} {motion} {measuredTrace} {routingDimensions} {cadGeometry} />
        <TracesBoardPanel {config} traceWidthMm={cadGeometry?.trace_width_mm}
          onTraceWidthChange={cadGeometry && onGeometryChange ? (width) => {
            if (cadGeometry) onGeometryChange?.({ ...cadGeometry, trace_width_mm: width });
           } : undefined} />
      </section>

    {:else if section === "magnets"}
      <MagnetsPanel {config} />
    {:else if section === "drive"}
      <DrivePanel {config} />
    {/if}
  </div>
</ScrollArea>

<style>
  .design-settings { container-type: inline-size; }
</style>

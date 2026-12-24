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
  import ValidationWarning from "./routing/ValidationWarning.svelte";
  import Notice from "../ui/Notice.svelte";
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

<div class="flex h-full min-h-0 flex-col">
  {#if section === "routing"}
    <ValidationWarning {config} {cadGeometry} pinned />
  {/if}
  <ScrollArea
    id="design-settings-scroll"
    class="min-h-0 flex-1"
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
            <div role="group" aria-label="Imported CAD pattern">
              <Notice level="info" live={false}>
                <p>{cadGeometry.source_file_name ? "Using imported DXF." : "Using editable copper paths."} Choose a generator above to switch back.</p>
                <dl class="mt-1.5 grid grid-cols-3 gap-2">
                  <div>
                    <dt class="text-[11px] text-slate-400">Copper layers</dt>
                    <dd class="font-mono text-xs tabular-nums text-slate-100">{cadGeometry.layer_z_mm.length}</dd>
                  </div>
                  <div>
                    <dt class="text-[11px] text-slate-400">Trace elements</dt>
                    <dd class="font-mono text-xs tabular-nums text-slate-100">
                      {cadGeometry.routing.segments.length + cadGeometry.routing.curves.length + (cadGeometry.routing.splines?.length ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-[11px] text-slate-400">Vias</dt>
                    <dd class="font-mono text-xs tabular-nums text-slate-100">{cadGeometry.routing.vias.length}</dd>
                  </div>
                </dl>
              </Notice>
            </div>
          {/if}
          <RoutingOrientationPanel {config} geometry={cadGeometry} {onGeometryChange} />
          <DesignConstraints {config} {motion} {measuredTrace} {routingDimensions} />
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
</div>

<style>
  .design-settings { container-type: inline-size; }
</style>

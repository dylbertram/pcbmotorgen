<script lang="ts">
  import LayerRow from "../ui/LayerRow.svelte";
  import { PHASE_COLORS } from "../../preview/previewStyle";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import SelectionAssignmentMenu from "../cad/SelectionAssignmentMenu.svelte";

  let { layer, phases, view, geometry, selection, disabled = false }: {
    layer: number;
    phases: { name: string; label: string; colorIdx: number; visible: boolean; onShow: () => void }[];
    view: CoilPreviewViewState;
    geometry?: CadGeometry | null;
    selection?: CadSelectionTool;
    disabled?: boolean;
  } = $props();
  let unavailable = $derived(disabled || !geometry || !selection?.selected.length);

  function move(phase: (typeof phases)[number]) {
    if (unavailable) return;
    selection?.apply(phase.name, String(layer));
    if (!phase.visible) phase.onShow();
    view.layerVisibility = { ...view.layerVisibility, [layer]: true };
    view.showCoilLayer(phase.name, layer);
  }
</script>

<div role="group" aria-label={`Layer ${layer + 1}`}>
  <LayerRow compact checked={view.isLayerVisible(layer)} onChange={() => view.toggleLayer(layer)} label={`Layer ${layer + 1}`} ariaLabel={`Show layer ${layer}`} swatch="rgb(var(--slate-300))" />
  <div class="ml-5 border-l border-slate-700">
    {#each phases as phase (phase.name)}
      <SelectionAssignmentMenu tool={selection} {geometry} {disabled} destination={{ coil: phase.name, layer }} onMove={() => move(phase)}>
        <LayerRow compact checked={view.isCoilLayerVisible(phase.name, layer)} onChange={() => view.toggleCoilLayer(phase.name, layer)}
          dimmed={!phase.visible || !view.isLayerVisible(layer) || !view.isCoilLayerVisible(phase.name, layer)}
          label={phase.label} ariaLabel={`Show ${phase.name}, layer ${layer + 1}`} swatch={PHASE_COLORS[phase.colorIdx % PHASE_COLORS.length]}
          action={{ label: `Move selection to ${phase.name}, layer ${layer + 1}`, title: `Move selected segments to ${phase.name}, layer ${layer + 1}.`, disabled: unavailable, run: () => move(phase) }} />
      </SelectionAssignmentMenu>
    {/each}
  </div>
</div>

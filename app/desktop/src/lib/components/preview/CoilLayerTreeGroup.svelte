<script lang="ts">
  import LayerRow from "../ui/LayerRow.svelte";
  import { PHASE_COLORS } from "../../preview/previewStyle";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import SelectionAssignmentMenu from "../cad/SelectionAssignmentMenu.svelte";
  import { selectableTraces } from "../../cad/cadSelection";

  let { name, colorIdx, label, visibilityLabel, visible, onToggle, layers, view,
    geometry, selection, disabled = false }: {
    name: string; colorIdx: number; label: string; visibilityLabel: string;
    visible: boolean; onToggle: () => void;
    layers: { idx: number }[]; view: CoilPreviewViewState;
    geometry?: CadGeometry | null; selection?: CadSelectionTool; disabled?: boolean;
  } = $props();
  let unavailable = $derived(disabled || !geometry || !selection?.selected.length);
  function move(layer?: number) {
    if (unavailable) return;
    const destinationLayers = layer === undefined
      ? [...new Set(selectableTraces(geometry!).filter((trace) => selection!.selected.includes(trace.id)).map((trace) => trace.layer))]
      : [layer];
    selection?.apply(name, layer === undefined ? "" : String(layer));
    if (!visible) onToggle();
    for (const destinationLayer of destinationLayers) {
      view.layerVisibility = { ...view.layerVisibility, [destinationLayer]: true };
      view.showCoilLayer(name, destinationLayer);
    }
  }
</script>

<div role="group" aria-label={label}>
  <SelectionAssignmentMenu tool={selection} {geometry} {disabled} destination={{ coil: name }} onMove={() => move()}>
    <LayerRow compact checked={visible} onChange={onToggle} ariaLabel={visibilityLabel} {label} swatch={PHASE_COLORS[colorIdx % PHASE_COLORS.length]}
      action={{ label: `Move selection to ${label}`, title: `Move selected segments to ${label}; keep their copper layers.`, disabled: unavailable, run: () => move() }} />
  </SelectionAssignmentMenu>
  <div class="ml-5 border-l border-slate-700">
    {#each layers as layer (layer.idx)}
      <SelectionAssignmentMenu tool={selection} {geometry} {disabled} destination={{ coil: name, layer: layer.idx }} onMove={() => move(layer.idx)}>
        <LayerRow compact checked={view.isCoilLayerVisible(name, layer.idx)} onChange={() => view.toggleCoilLayer(name, layer.idx)}
          dimmed={!visible || !view.isLayerVisible(layer.idx) || !view.isCoilLayerVisible(name, layer.idx)}
          label={`Layer ${layer.idx + 1}`} ariaLabel={`Show ${name}, layer ${layer.idx + 1}`} branch
          action={{ label: `Move selection to ${name}, layer ${layer.idx + 1}`, title: `Move selected segments to ${name}, layer ${layer.idx + 1}.`, disabled: unavailable, run: () => move(layer.idx) }} />
      </SelectionAssignmentMenu>
    {/each}
  </div>
</div>

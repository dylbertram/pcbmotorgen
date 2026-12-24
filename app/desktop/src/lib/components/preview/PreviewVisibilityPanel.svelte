<script lang="ts">
  import LayerRow from "../ui/LayerRow.svelte";
  import Select from "../ui/Select.svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import CoilLayerTreeGroup from "./CoilLayerTreeGroup.svelte";
  import LayerPhaseTreeGroup from "./LayerPhaseTreeGroup.svelte";
  import PreviewDisplayPanel from "./PreviewDisplayPanel.svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";

  let { view, uniquePhases, uniqueLayers, hasPolePitchData, hasBandWidthData,
    hasPoleRegionData, poleRegionPhases, showMotorControls = true, viewControlsInMenu = false,
    coils = [], isCoilVisible, onToggleCoil, geometry, selection, assignmentDisabled = false }: {
    view: CoilPreviewViewState;
    uniquePhases: { idx: number; name: string; colorIdx: number }[];
    uniqueLayers: { idx: number }[];
    hasPolePitchData: boolean;
    hasBandWidthData: boolean;
    hasPoleRegionData: boolean;
    poleRegionPhases: string[];
    showMotorControls?: boolean;
    viewControlsInMenu?: boolean;
    coils?: { name: string; colorIdx: number }[];
    isCoilVisible?: (name: string) => boolean;
    onToggleCoil?: (name: string) => void;
    geometry?: CadGeometry | null;
    selection?: CadSelectionTool;
    assignmentDisabled?: boolean;
  } = $props();
  const sortId = $props.id();
  function coilLabel(name: string) {
    if (!showMotorControls) {
      if (name === "CL1") return "CL1 · Cosine receiver";
      if (name === "CL2") return "CL2 · Sine receiver";
      if (name === "OSC") return "OSC · Transmitter";
    }
    return `${/^[ABC]$/.test(name) ? 'Phase' : 'Coil'} ${name}`;
  }
  const layerPhases = $derived([
    ...uniquePhases.map(ph => ({
      name: ph.name, label: `Phase ${ph.name}`, colorIdx: ph.colorIdx,
      visible: view.isPhaseVisible(ph.idx), onShow: () => { view.phaseVisibility[ph.idx] = true; },
    })),
    ...(isCoilVisible && onToggleCoil ? coils.map(coil => ({
      name: coil.name, label: coilLabel(coil.name), colorIdx: coil.colorIdx,
      visible: isCoilVisible(coil.name), onShow: () => { if (!isCoilVisible?.(coil.name)) onToggleCoil?.(coil.name); },
    })) : []),
  ]);
</script>

<div class="layer-controls">
  <div class="sort-row">
    <span id={`${sortId}-label`}>Sort by</span>
    <div class="sort-options" role="radiogroup" aria-labelledby={`${sortId}-label`}>
      <label class={view.layerSortMode === "phases" ? "active text-emerald-300" : ""}><input type="radio" name={sortId} value="phases" bind:group={view.layerSortMode} />{showMotorControls ? "Phases" : "Coils"}</label>
      <label class={view.layerSortMode === "layers" ? "active text-emerald-300" : ""}><input type="radio" name={sortId} value="layers" bind:group={view.layerSortMode} />Layers</label>
    </div>
  </div>
  {#if view.layerSortMode === "phases"}
  {#if uniquePhases.length > 0}
    <fieldset aria-label="Phase visibility">
      {#each uniquePhases as ph (ph.idx)}
        <CoilLayerTreeGroup name={ph.name} colorIdx={ph.colorIdx} label={`Phase ${ph.name}`} visibilityLabel={`Show phase ${ph.name}`}
          visible={view.isPhaseVisible(ph.idx)} onToggle={() => view.phaseVisibility[ph.idx] = !view.isPhaseVisible(ph.idx)}
          layers={uniqueLayers} {view} {geometry} {selection} disabled={assignmentDisabled} />
      {/each}
    </fieldset>
  {/if}

  {#if coils.length > 0 && isCoilVisible && onToggleCoil}
    <fieldset aria-label="Coil visibility">
      {#each coils as coil (coil.name)}
        <CoilLayerTreeGroup name={coil.name} colorIdx={coil.colorIdx} label={coilLabel(coil.name)} visibilityLabel={`Coil ${coil.name}`}
          visible={isCoilVisible(coil.name)} onToggle={() => onToggleCoil?.(coil.name)}
          layers={uniqueLayers} {view} {geometry} {selection} disabled={assignmentDisabled} />
      {/each}
    </fieldset>
  {/if}
  {:else}
    <fieldset aria-label="Copper layers">
      {#each uniqueLayers as layer (layer.idx)}
        <LayerPhaseTreeGroup layer={layer.idx} phases={layerPhases} {view} {geometry} {selection} disabled={assignmentDisabled} />
      {/each}
    </fieldset>
  {/if}

  {#if !viewControlsInMenu}
    <PreviewDisplayPanel {view}>
      {#if hasPolePitchData}
        <LayerRow bind:checked={view.showPolePitch} label="Pole pitch" ariaLabel="Show pole-pitch dimension ruler" swatch="#a5b4fc" />
      {/if}
      {#if hasBandWidthData}
        <LayerRow bind:checked={view.showBandWidths} label="Conductor band widths" ariaLabel="Show band-width diagnostics" swatch="#34d399" />
      {/if}
      {#if hasPoleRegionData}
        <LayerRow bind:checked={view.showPoleRegions} label="Pole regions" ariaLabel="Show pole regions" swatch="linear-gradient(90deg, #f87171 50%, #60a5fa 50%)" />
      {/if}
    </PreviewDisplayPanel>
  {/if}

  {#if hasPoleRegionData}
    <fieldset class={!view.showPoleRegions ? "opacity-60" : ""}>
      <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Pole region phase</legend>
      <Select ariaLabel="Pole regions phase" value={view.poleRegionPhase} disabled={!view.showPoleRegions} placeholder="All phases"
        options={poleRegionPhases.map((phase) => ({ value: phase, label: phase }))} onChange={(phase) => (view.poleRegionPhase = phase)} />
    </fieldset>
  {/if}

  {#if showMotorControls && !viewControlsInMenu}
    <fieldset>
      <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Waveform</legend>
      <LayerRow bind:checked={view.showWaveform} label="Phase waveform" ariaLabel="Show phase waveform" title="Show phase holding-force waves above the position bar." />
    </fieldset>
    <fieldset>
      <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Pattern</legend>
      <LayerRow bind:checked={view.oneSection} dimmed={false} label="One electrical period" ariaLabel="Show only one repeating section of the pattern" />
    </fieldset>
  {/if}
</div>

<style>
  .layer-controls { display: grid; gap: 0.75rem; }
  .sort-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; font-size: .75rem; color: rgb(var(--slate-400)); }
  .sort-options { display: inline-flex; padding: .125rem; border: 1px solid rgb(var(--slate-700)); border-radius: .25rem; color: rgb(var(--slate-300)); }
  .sort-options label { position: relative; padding: .3rem .5rem; border-radius: .125rem; cursor: pointer; }
  .sort-options label:hover { background: rgb(var(--slate-800)); }
  .sort-options label.active { background: rgb(var(--slate-800)); }
  .sort-options label:focus-within { outline: 2px solid #34d399; outline-offset: 2px; }
  .sort-options input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  fieldset { min-width: 0; }
</style>

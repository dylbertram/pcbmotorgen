<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import { MousePointer2, Link, X, Undo2 } from "@lucide/svelte";
  import SelectionAssignmentMenu from "./SelectionAssignmentMenu.svelte";
  let { tool, geometry, onActivate = () => {}, disabled = false }: { tool: CadSelectionTool; geometry: CadGeometry; onActivate?: () => void; disabled?: boolean } = $props();
  const modes = [
    { id: "select", label: "Select", icon: MousePointer2, tip: "Click to select. Drag a box anytime. Shift adds. Two fingers or middle mouse pan; three-finger pinch zooms." },
    { id: "chain", label: "Chain", icon: Link, tip: "Chain: click the first and last segments of a connected chain. Vias connect layers." },
  ] as const;
</script>

<div class="selection-toolbar" role="group" aria-label="Segment selection tools">
  <div class="tool-row">
    {#each modes as mode (mode.id)}
      <IconButton size="lg" outlined {disabled} label={mode.label} aria-pressed={tool.mode === mode.id || mode.id === "select" && tool.mode === "pan"} title={mode.tip} onclick={() => { onActivate(); tool.setMode(mode.id); }}><mode.icon size={16} aria-hidden="true" /></IconButton>
    {/each}
    <span class="text-slate-400" aria-live="polite">{tool.selected.length} selected</span>
    <IconButton size="lg" outlined label="Clear" disabled={disabled || !tool.selected.length} onclick={tool.clear} title="Clear selected segments and the chain start."><X size={16} aria-hidden="true" /></IconButton>
    <SelectionAssignmentMenu {tool} {geometry} {disabled} variant="button" triggerClass="flex size-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" />
    {#if tool.canUndo}<IconButton size="lg" outlined label="Undo assignment" title="Undo the last coil or layer assignment." {disabled} onclick={tool.undo}><Undo2 size={16} aria-hidden="true" /></IconButton>{/if}
  </div>
</div>

<style>
  .selection-toolbar { display: flex; flex-direction: column; gap: .5rem; font-size: .75rem; }
  .tool-row { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
</style>

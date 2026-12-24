<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import { MousePointer2, Link, X, Undo2 } from "@lucide/svelte";
  import SelectionAssignmentMenu from "./SelectionAssignmentMenu.svelte";

  let { tool, geometry, onActivate = () => {}, disabled = false }: { tool: CadSelectionTool; geometry: CadGeometry; onActivate?: () => void; disabled?: boolean } = $props();
  const modes = [
    { id: "select", label: "Select", icon: MousePointer2, tip: "Select segments or drag a box (Shift adds). Middle-drag or two fingers pan; three-finger pinch zooms." },
    { id: "chain", label: "Chain", icon: Link, tip: "Select a connected chain by clicking its first and last segments (follows vias)." },
  ] as const;
</script>

<div class="selection-toolbar" role="group" aria-label="Segment selection tools">
  <div class="tool-row">
    {#each modes as mode (mode.id)}
      <IconButton size="lg" outlined {disabled} label={mode.label} aria-pressed={tool.mode === mode.id || mode.id === "select" && tool.mode === "pan"} title={mode.tip} onclick={() => { onActivate(); tool.setMode(mode.id); }}><mode.icon size={16} aria-hidden="true" /></IconButton>
    {/each}
    <span class="h-4 w-px bg-slate-700" aria-hidden="true"></span>
    <span class="text-slate-400 tabular-nums" aria-live="polite">{tool.selected.length} selected</span>
    <IconButton size="lg" outlined label="Clear" disabled={disabled || !tool.selected.length} onclick={tool.clear} title="Clear selection"><X size={16} aria-hidden="true" /></IconButton>
    <SelectionAssignmentMenu {tool} {geometry} {disabled} variant="button" triggerClass="flex size-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" />
    {#if tool.canUndo}<IconButton size="lg" outlined label="Undo assignment" title="Undo last assignment" {disabled} onclick={tool.undo}><Undo2 size={16} aria-hidden="true" /></IconButton>{/if}
  </div>
</div>

<style>
  .selection-toolbar { display: flex; flex-direction: column; gap: .5rem; font-size: .75rem; }
  .tool-row { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
</style>

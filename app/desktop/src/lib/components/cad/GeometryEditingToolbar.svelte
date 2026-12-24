<script lang="ts">
  import Button from "../ui/Button.svelte";
  import IconButton from "../ui/IconButton.svelte";
  import { GitMerge, Undo2 } from "@lucide/svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import type { CoilTerminalTool } from "../../cad/coilTerminalTool.svelte";
  import type { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import CadSelectionToolbar from "./CadSelectionToolbar.svelte";
  import PreviewMeasureToolbar from "../measure/PreviewMeasureToolbar.svelte";
  import type { SpatialMeasure } from "../../measure/spatialMeasure.svelte";
  import type { Snippet } from "svelte";
  import { errorMessage } from "../../utils/errorMessage";

  let { label, geometry, selection, measure, terminalTool, disabled = false,
    onActivateSelection, onSimplify, onUndoSimplify,
    simplifyNotice = "", onPrepareGeometry, borderless = false, spatialMeasure = null, zoomWindow = false, onToggleZoomWindow, statusContent }: {
    label: string;
    geometry: CadGeometry | null;
    selection: CadSelectionTool;
    measure: PreviewMeasure;
    terminalTool?: CoilTerminalTool;
    disabled?: boolean;
    onActivateSelection?: () => void;
    onSimplify?: () => void;
    onUndoSimplify?: () => void;
    simplifyNotice?: string;
    onPrepareGeometry?: () => Promise<boolean>;
    borderless?: boolean;
    spatialMeasure?: SpatialMeasure | null;
    zoomWindow?: boolean;
    onToggleZoomWindow?: () => void;
    statusContent?: Snippet;
  } = $props();
  let preparing = $state(false);
  let error = $state("");
  // Embedded feedback stays inside the backed toolbar, not over the viewport.
  // CAD import reserves a status row so tool hints never shift its drawing.
  let status = $derived(
    error
      || (selection.mode === "chain" || selection.selected.length
        ? selection.notice || (selection.mode === "chain" ? "Choose the first segment." : "Right-click, use Selection actions (…), or pick a destination in Layers.")
        : "")
      || simplifyNotice
      || terminalTool?.notice
      || "",
  );
  function activateSelection() {
    if (zoomWindow) onToggleZoomWindow?.();
    terminalTool?.cancel();
    measure.mode = false;
    onActivateSelection?.();
  }
  async function prepare() {
    preparing = true;
    error = "";
    try {
      if (await onPrepareGeometry?.()) { activateSelection(); selection.setMode("select"); }
    } catch (e) { error = errorMessage(e); }
    finally { preparing = false; }
  }
  /** Undo the most recent geometry edit. Only the tool that owns the live
   *  edit reports `canUndo`, so the last one wins. */
  function undoLastEdit(): boolean {
    if (terminalTool?.canUndo) { terminalTool.undo(); return true; }
    if (selection.canUndo) { selection.undo(); return true; }
    if (onUndoSimplify) { onUndoSimplify(); return true; }
    return false;
  }
  function handleKeydown(event: KeyboardEvent) {
   if (disabled || spatialMeasure || event.defaultPrevented || event.altKey || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    const target = event.target as HTMLElement | null;
    // Native undo owns text fields and selects.
    if (target?.isContentEditable || target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT") return;
    if (!undoLastEdit()) return;
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div role="toolbar" aria-label={label} class="relative flex shrink-0 flex-col">
  <!-- The bottom rule stays after the editing boxes were removed; it is the
       line between the toolbar and the viewer. -->
  <div class="flex flex-wrap items-center gap-2 border-b border-slate-700 {borderless ? 'bg-slate-900 px-3 py-1.5' : 'border-t p-2'}">
  {#if geometry}
    <CadSelectionToolbar tool={selection} {geometry} disabled={disabled || !!spatialMeasure} onActivate={activateSelection} />
    <span class="h-4 w-px bg-slate-700" aria-hidden="true"></span>
  {:else if onPrepareGeometry}
    <Button class="h-8" onclick={prepare} disabled={disabled || preparing || !!spatialMeasure} title={spatialMeasure ? "Switch to Top-down to edit segments" : "Convert to editable segments. Edited geometry no longer updates from Routing settings."}>{preparing ? "Preparing segments…" : "Edit segments"}</Button>
  {/if}
  {#if spatialMeasure}
    <PreviewMeasureToolbar measure={spatialMeasure} {disabled} spatial distanceMm={spatialMeasure.distanceMm} onToggle={() => { if (zoomWindow) onToggleZoomWindow?.(); selection.setMode("pan"); terminalTool?.cancel(); measure.mode = false; spatialMeasure?.toggleMode(); }} />
  {:else}
    <PreviewMeasureToolbar {measure} {disabled} onToggle={() => { if (zoomWindow) onToggleZoomWindow?.(); selection.setMode("pan"); terminalTool?.cancel(); measure.toggleMode(); }} />
  {/if}
  {#if onSimplify}
    <IconButton size="lg" outlined label="Simplify lines" onclick={() => { selection.clear(); selection.setMode("pan"); onSimplify?.(); }} disabled={disabled || terminalTool?.active || !!spatialMeasure} title="Merge touching collinear lines (updates saved and exported geometry)."><GitMerge size={16} aria-hidden="true" /></IconButton>
    {#if onUndoSimplify}<IconButton size="lg" outlined label="Undo simplify" onclick={() => { selection.clear(); onUndoSimplify?.(); }} disabled={disabled || terminalTool?.active || !!spatialMeasure} title="Undo line simplification."><Undo2 size={16} aria-hidden="true" /></IconButton>{/if}
  {/if}
  {#if borderless}
    <span role="status" class="min-w-0 flex-1 self-center truncate text-xs text-slate-400" title={status}>{status}</span>
  {/if}
  {#if statusContent}<div class="ml-auto flex self-center items-center gap-2">{@render statusContent()}</div>{/if}
  </div>
  {#if !borderless}
  <div class="flex h-5 min-w-0 items-center text-xs text-slate-400">
    <span role="status" class="truncate" title={status}>{status}</span>
  </div>
  {/if}
</div>

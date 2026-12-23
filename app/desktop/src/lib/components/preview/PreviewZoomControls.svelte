<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  import { Minus, Plus, RotateCcw } from "@lucide/svelte";
  import ZoomWindowIcon from "./ZoomWindowIcon.svelte";
  /** Presentation-only controls; gesture and camera state stay with the caller. */
  let {
    zoomLabel,
    zoomInDisabled,
    zoomOutDisabled,
    onZoomIn,
    onZoomOut,
    onResetZoom,
    onResetView,
    onToggleZoomWindow,
    zoomWindow = false,
  }: {
    zoomLabel: string;
    zoomInDisabled: boolean;
    zoomOutDisabled: boolean;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onResetZoom: () => void;
    onResetView: () => void;
    onToggleZoomWindow?: () => void;
    zoomWindow?: boolean;
  } = $props();
</script>

<div class="flex items-center justify-end gap-1" role="group" aria-label="Zoom controls">
  <IconButton size="lg" outlined label="Zoom out" disabled={zoomOutDisabled} onclick={onZoomOut}><Minus size={16} aria-hidden="true" /></IconButton>
  <IconButton size="lg" outlined label="Reset zoom" class="px-1.5 font-mono text-xs tabular-nums" onclick={onResetZoom}>{zoomLabel}×</IconButton>
  <IconButton size="lg" outlined label="Zoom in" disabled={zoomInDisabled} onclick={onZoomIn}><Plus size={16} aria-hidden="true" /></IconButton>
  {#if onToggleZoomWindow}
    <IconButton size="lg" outlined label="Zoom window" aria-pressed={zoomWindow}
      title="Zoom window: drag a rectangle or click two opposite corners. Escape cancels." onclick={onToggleZoomWindow}><ZoomWindowIcon /></IconButton>
  {/if}
  <IconButton size="lg" outlined label="Reset view" onclick={onResetView}><RotateCcw size={16} aria-hidden="true" /></IconButton>
</div>

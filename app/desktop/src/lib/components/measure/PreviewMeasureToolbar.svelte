<!--
  Measurement controls share the preview's ruler state. The controller owns
  the click-to-start, click-to-lock, click-to-clear interaction.
-->
<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  import { computeMeasureRuler } from "../../measure/measureRuler";
  import { formatMetresMm } from "../../format";
  import type { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import { Ruler, RotateCcw } from "@lucide/svelte";

  let { measure, onToggle, disabled = false, distanceMm = null, spatial = false }: { measure: Pick<PreviewMeasure, "mode" | "p1" | "p2" | "cursor" | "clear" | "toggleMode">; onToggle?: () => void; disabled?: boolean; distanceMm?: number | null; spatial?: boolean } = $props();
</script>

<div class="flex items-center gap-3 flex-wrap">
  <div class="flex items-center gap-2">
    <IconButton size="lg" outlined label="Toggle measure tool" {disabled} aria-pressed={measure.mode}
      class="aria-pressed:!border-pink-500 aria-pressed:!bg-pink-500/15 aria-pressed:!text-pink-300"
      title="Measure: click two points to measure their distance. Click again to clear."
      onclick={() => onToggle ? onToggle() : measure.toggleMode()}><Ruler size={16} aria-hidden="true" /></IconButton>
    {#if measure.mode}
      <IconButton size="lg" outlined label="Clear measurement" {disabled} title="Clear the current measurement."
        onclick={() => measure.clear()}><RotateCcw size={16} aria-hidden="true" /></IconButton>
    {/if}
  </div>
  {#if measure.mode}
    <span class="text-xs text-slate-400" role="status" aria-live="polite">
      {#if measure.p1}
        {#if measure.p2}
          {formatMetresMm((distanceMm ?? computeMeasureRuler(measure.p1, measure.p2).mm) / 1000)}{spatial ? " spatial" : ""} — click again to clear
        {:else}
          {#if measure.cursor}
            {formatMetresMm((distanceMm ?? computeMeasureRuler(measure.p1, measure.cursor).mm) / 1000)}{spatial ? " spatial" : ""} — click to lock
          {:else}
            click to lock the dimension
          {/if}
        {/if}
      {:else}
        {spatial ? "Click copper, a via or the PCB to set the start point" : "click to set the start point"}
      {/if}
    </span>
  {/if}
</div>

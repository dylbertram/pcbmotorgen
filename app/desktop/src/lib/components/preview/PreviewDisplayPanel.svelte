<script lang="ts">
  import LayerRow from "../ui/LayerRow.svelte";
  /**
   * Display options inside the Layers drawer: how copper is
   * drawn (traces or centerlines) and the overlay markers.
   * The motor viewport keeps the global options in View;
   * import previews retain them here while the document menu is disabled.
   */
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";

  import type { Snippet } from "svelte";

  let { view, children }: {
    view: CoilPreviewViewState;
    /** Further overlay rows. */
    children?: Snippet;
  } = $props();
  const displayGroup = $props.id();
</script>

<div class="grid gap-3">
  <fieldset class="min-w-0">
    <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Traces</legend>
    <div class="trace-options" role="radiogroup" aria-label="Trace rendering">
      <label class={view.traceMode === "traces" ? "active text-emerald-300" : ""}><input type="radio" name={displayGroup} value="traces" bind:group={view.traceMode} />Traces</label>
      <label class={view.traceMode === "centerlines" ? "active text-emerald-300" : ""}><input type="radio" name={displayGroup} value="centerlines" bind:group={view.traceMode} />Centerlines</label>
    </div>
  </fieldset>
  <fieldset class="min-w-0">
    <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Overlays</legend>
    <LayerRow compact bind:checked={view.showTerminals} label="Coil-end markers" ariaLabel="Show terminal arrows" swatch="#34d399" />
    <LayerRow compact bind:checked={view.showVias} label="Vias" ariaLabel="Show vias" swatch="#fbbf24" />
    <LayerRow compact bind:checked={view.showPcb} label="PCB body" ariaLabel="Show PCB body" swatch="#166534" />
    {@render children?.()}
  </fieldset>
</div>

<style>
  .trace-options { display: inline-flex; padding: .125rem; border: 1px solid rgb(var(--slate-700)); border-radius: .25rem; font-size: .75rem; color: rgb(var(--slate-300)); }
  .trace-options label { position: relative; padding: .3rem .5rem; border-radius: .125rem; cursor: pointer; }
  .trace-options label:hover, .trace-options label.active { background: rgb(var(--slate-800)); }
  .trace-options label:focus-within { outline: 2px solid #34d399; outline-offset: 2px; }
  .trace-options input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
</style>

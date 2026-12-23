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

<div class="grid gap-4">
  <fieldset class="min-w-0">
    <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Traces</legend>
    <div class="flex gap-3 text-xs text-slate-200">
      <label class="flex cursor-pointer items-center gap-1.5"><input class="accent-emerald-500" type="radio" name={displayGroup} value="traces" bind:group={view.traceMode} />Traces</label>
      <label class="flex cursor-pointer items-center gap-1.5"><input class="accent-emerald-500" type="radio" name={displayGroup} value="centerlines" bind:group={view.traceMode} />Centerlines</label>
    </div>
  </fieldset>
  <fieldset class="min-w-0">
    <legend class="mb-1.5 w-full text-xs font-semibold text-slate-400">Overlays</legend>
    <LayerRow bind:checked={view.showTerminals} label="Coil-end markers" ariaLabel="Show terminal arrows" swatch="#34d399" />
    <LayerRow bind:checked={view.showVias} label="Vias" ariaLabel="Show vias" swatch="#fbbf24" />
    <LayerRow bind:checked={view.showPcb} label="PCB body preview" ariaLabel="Show PCB body preview" swatch="#166534" />
    {@render children?.()}
  </fieldset>
</div>

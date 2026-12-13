<script lang="ts">
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import { applyViewMenuAction, VIEW_MENU_GROUPS } from "../../menu/viewMenu";
  let { view, fields = true }: { view: CoilPreviewViewState; fields?: boolean } = $props();
</script>

<div role="group" aria-label="Viewport view" class="inline-flex max-w-full flex-wrap justify-start rounded-md border border-slate-700 bg-slate-900/95 p-0.5 text-xs text-slate-300 shadow-sm">
  {#each VIEW_MENU_GROUPS[0] as item (item.id)}
    {@const label = item.id === "view:3d" && !fields ? "3D" : item.label}
    <button type="button" aria-label={label.replace("&", "and")}
      aria-pressed={view.viewMode === item.value} title={label} onclick={() => applyViewMenuAction(view, item.id)}
      class="max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded px-2 py-1.5 sm:px-2.5 hover:bg-slate-800 aria-pressed:bg-slate-800 aria-pressed:font-semibold aria-pressed:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
      {#if item.id === "view:3d"}<span class="hidden sm:inline">{label}</span><span class="sm:hidden">3D</span>{:else}{label}{/if}
    </button>
  {/each}
</div>

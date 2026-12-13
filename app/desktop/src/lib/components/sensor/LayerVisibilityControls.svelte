<script lang="ts">
  let {
    layers,
    isVisible,
    onToggle,
  }: {
    layers: { idx: number; label: string }[];
    isVisible: (layerIdx: number) => boolean;
    onToggle: (layerIdx: number) => void;
  } = $props();
</script>

{#if layers.length > 0}
  <div class="flex items-center gap-2 flex-wrap" role="group" aria-label="Layer visibility">
    {#each layers as layer (layer.idx)}
      <label
        class="flex items-center gap-1 text-xs select-none cursor-pointer"
        class:text-slate-500={!isVisible(layer.idx)}
        class:text-slate-300={isVisible(layer.idx)}
      >
        <input
          type="checkbox"
          checked={isVisible(layer.idx)}
          onchange={() => onToggle(layer.idx)}
          class="accent-emerald-500"
          aria-label={`Show layer ${layer.idx}`}
        />
        <span class="w-4 border-t-2" class:border-dashed={layer.idx === 1} aria-hidden="true"></span>
        <span>{layer.label}</span>
      </label>
    {/each}
  </div>
{/if}

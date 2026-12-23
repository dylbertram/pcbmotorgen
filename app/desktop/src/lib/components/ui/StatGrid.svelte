<script lang="ts">
  import type { Snippet } from "svelte";

  /** Read-only values in even columns: two, or three in a wide panel. */
  let { ariaLabel, children }: { ariaLabel?: string; children: Snippet } = $props();
</script>

<dl class="stat-grid grid grid-cols-2 gap-x-3 gap-y-2" aria-label={ariaLabel}>{@render children()}</dl>

<style>
  @container (min-width: 560px) {
    .stat-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
</style>

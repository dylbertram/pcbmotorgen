<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronRight } from "@lucide/svelte";
  import { FOCUS_RING } from "./styles";

  /** Details that stay out of the way until opened. */
  let { title, open = $bindable(false), class: extra = "", children }: {
    title: string;
    open?: boolean;
    class?: string;
    children: Snippet;
  } = $props();
</script>

<details bind:open class={["group/disclosure min-w-0 text-xs", extra]}>
  <summary class={["flex w-fit cursor-pointer list-none items-center gap-1 rounded text-slate-300 hover:text-slate-100 [&::-webkit-details-marker]:hidden", FOCUS_RING]}>
    <ChevronRight size={14} class="shrink-0 text-slate-400 transition-transform group-open/disclosure:rotate-90" aria-hidden="true" />{title}
  </summary>
  <div class="mt-2 space-y-2">{@render children()}</div>
</details>

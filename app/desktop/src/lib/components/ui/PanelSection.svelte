<script lang="ts">
  import type { Snippet } from "svelte";
  import HelpTag from "./HelpTag.svelte";

  /** A titled group of settings. Every group after the first gets a rule above. */
  let { id, title, ariaLabel, help, actions, level = 3, children }: {
    id?: string;
    title: string;
    ariaLabel?: string;
    help?: string;
    /** Buttons at the right end of the heading. */
    actions?: Snippet;
    level?: 2 | 3 | 4;
    children: Snippet;
  } = $props();
  const headingId = $props.id();
</script>

<section {id} aria-label={ariaLabel} aria-labelledby={ariaLabel ? undefined : headingId}
  class="min-w-0 space-y-2 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-slate-700 [&:not(:first-child)]:pt-3">
  <div class="flex min-h-5 items-center justify-between gap-2">
    <div class="flex min-w-0 items-center">
      <svelte:element this={`h${level}`} id={headingId} class="text-xs font-semibold text-slate-200">{title}</svelte:element>
      {#if help}<HelpTag label={`About ${title}`} tip={help} />{/if}
    </div>
    {@render actions?.()}
  </div>
  {@render children()}
</section>

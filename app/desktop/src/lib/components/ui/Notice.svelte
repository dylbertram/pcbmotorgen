<script lang="ts">
  import type { Snippet } from "svelte";

  /** A message about the current state. Errors interrupt screen readers, other
   * levels wait; pass `live={false}` for fixed text that is not an update. */
  type Level = "error" | "warning" | "info" | "success";
  let { level, live = true, urgent = level === "error", title, ariaLabel, class: extra = "", children }: {
    level: Level;
    live?: boolean;
    /** Interrupts screen readers. Errors do by default. */
    urgent?: boolean;
    title?: string;
    ariaLabel?: string;
    class?: string;
    children: Snippet;
  } = $props();

  const TONES: Record<Level, string> = {
    error: "border-rose-500/50 bg-rose-500/10 text-rose-200",
    warning: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    info: "border-sky-500/40 bg-sky-500/10 text-sky-200",
    success: "border-emerald-500/50 bg-emerald-500/10 text-emerald-200",
  };
</script>

<div aria-label={ariaLabel} role={live ? (urgent ? "alert" : "status") : "note"}
  aria-live={live ? (urgent ? "assertive" : "polite") : undefined}
  class={["min-w-0 space-y-1 rounded-md border px-2.5 py-2 text-xs leading-relaxed", TONES[level], extra]}>
  {#if title}<p class="font-semibold">{title}</p>{/if}
  {@render children()}
</div>

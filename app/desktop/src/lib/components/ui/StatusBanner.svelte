<script lang="ts">
  import type { Snippet } from "svelte";

  type Level = "error" | "warning" | "info" | "success";

  let {
    level,
    children,
  }: {
    level: Level;
    children?: Snippet;
  } = $props();

  const LEVEL_TONES: Record<
    Level,
    { classes: string; role: "alert" | "status"; ariaLive: "assertive" | "polite" }
  > = {
    error: { classes: "border-rose-500/60 bg-rose-500/10 text-rose-200", role: "alert", ariaLive: "assertive" },
    warning: { classes: "border-amber-500/60 bg-amber-500/10 text-amber-200", role: "status", ariaLive: "polite" },
    info: { classes: "border-sky-500/40 bg-sky-500/10 text-sky-200", role: "status", ariaLive: "polite" },
    success: { classes: "border-emerald-500/60 bg-emerald-500/10 text-emerald-200", role: "status", ariaLive: "polite" },
  };

  const tone = $derived(LEVEL_TONES[level]);
</script>

<div class={"rounded-md border px-4 py-2 text-sm " + tone.classes} role={tone.role} aria-live={tone.ariaLive}>
  {@render children?.()}
</div>

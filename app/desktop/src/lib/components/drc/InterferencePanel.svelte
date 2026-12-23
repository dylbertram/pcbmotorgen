<script lang="ts">
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import type { InterferenceViolation } from "../../types";
  import ScrollArea from "../ui/ScrollArea.svelte";

  let {
    violations,
    loading,
    error,
    ready,
    onCheck,
  }: {
    violations: InterferenceViolation[];
    loading: boolean;
    error: string | null;
    ready: boolean;
    onCheck: () => void;
  } = $props();

  let shown = $derived(violations.slice(0, 50));

  function violationKey(violation: InterferenceViolation): string {
    return [
      violation.layer,
      violation.net_a,
      violation.net_b,
      violation.kind,
      violation.gap_mm,
      violation.message,
    ].join("::");
  }
</script>

<div class="space-y-3" aria-labelledby="interference-heading">
  <div class="flex items-center justify-between">
    <h2 id="interference-heading" class="text-xs font-semibold text-slate-300">
      Core interference check (DRC)
    </h2>
    <Button variant="primary"
      onclick={onCheck}
      disabled={loading}
    >
      {loading ? "Checking…" : "Check layout"}
    </Button>
  </div>

  {#if loading}
    <Notice level="info">
      Checking the current layout…
    </Notice>
  {:else if error}
    <Notice level="error" class="whitespace-pre-wrap break-words">
      DRC could not complete: {error}
    </Notice>
  {:else if !ready}
    <Notice level="warning">
      DRC is waiting for a completed check of the current layout.
    </Notice>
  {:else if violations.length === 0}
    <Notice level="success">
      No clearance violations &mdash; current layout is clean.
    </Notice>
  {:else}
    <Notice level="warning" urgent>
      {violations.length} violation{violations.length === 1 ? "" : "s"} detected
      {violations.length > shown.length ? ` · showing first ${shown.length}` : ""}
    </Notice>
    <ScrollArea class="max-h-64" viewportClass="pr-1">
      <ul class="space-y-2 pr-1" aria-label="DRC violations">
        {#each shown as violation (violationKey(violation))}
          <li
            class="rounded-md bg-slate-800/60 border border-amber-500/40 px-3 py-2 text-xs"
            title={violation.message}
          >
            <div class="flex items-center justify-between gap-2 text-amber-200">
              <span class="font-mono">
                L{violation.layer} &middot; {violation.net_a} ↔ {violation.net_b}
              </span>
              <span class="font-mono whitespace-nowrap">{violation.gap_mm.toFixed(2)} mm</span>
            </div>
            <div class="mt-1 text-slate-300">
              <span class="text-[11px] text-amber-400/80">
                {violation.kind}
              </span>
              <span class="text-slate-400"> &middot; {violation.message}</span>
            </div>
          </li>
        {/each}
      </ul>
    </ScrollArea>
  {/if}
</div>

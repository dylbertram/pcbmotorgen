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

  const KIND_LABELS: Record<string, string> = {
    clearance: "Trace clearance",
    via_clearance: "Via clearance",
    io_pad_clearance: "IO pad clearance",
    series_via_clearance: "Series via clearance",
    series_via_pad_clearance: "Series via pad clearance",
    not_checked: "Not checked",
  };

  let shown = $derived(violations.slice(0, 50));

  function formatKind(kind: string): string {
    const known = KIND_LABELS[kind];
    if (known) return known;
    const plain = kind.replaceAll("_", " ").trim();
    return plain ? plain[0].toUpperCase() + plain.slice(1) : kind;
  }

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

<section class="space-y-3" aria-label="Design rule check results">
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0 flex-1">
      {#if loading}
        <Notice level="info">Checking layout…</Notice>
      {:else if error}
        <Notice level="error" class="whitespace-pre-wrap break-words">DRC failed: {error}</Notice>
      {:else if !ready}
        <Notice level="warning">DRC has not completed for this layout. Click Check layout.</Notice>
      {:else if violations.length === 0}
        <Notice level="success">No violations. Layout is clear.</Notice>
      {:else}
        <Notice level="warning" urgent>
          {violations.length} {violations.length === 1 ? "violation" : "violations"}{violations.length > shown.length ? ` · showing first ${shown.length}` : ""}
        </Notice>
      {/if}
    </div>
    <Button
      class="shrink-0"
      variant={!ready || !!error ? "primary" : "secondary"}
      onclick={onCheck}
      disabled={loading}
    >
      {loading ? "Checking…" : "Check layout"}
    </Button>
  </div>

  {#if !loading && !error && ready && violations.length > 0}
    <ScrollArea class="max-h-64" viewportClass="pr-1">
      <ul class="space-y-2 pr-1" aria-label="DRC violations">
        {#each shown as violation (violationKey(violation))}
          <li
            class="rounded-md border border-amber-500/40 bg-slate-800/60 px-3 py-2 text-xs"
            title={violation.message}
          >
            <div class="flex items-center justify-between gap-2 text-amber-200">
              <span class="font-mono">
                L{violation.layer} &middot; {violation.net_a} ↔ {violation.net_b}
              </span>
              <span class="font-mono tabular-nums whitespace-nowrap">{violation.gap_mm.toFixed(2)} mm</span>
            </div>
            <div class="mt-1.5 flex flex-wrap items-baseline gap-1.5 text-slate-300">
              <span class="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-200">
                {formatKind(violation.kind)}
              </span>
              <span class="text-slate-400">{violation.message}</span>
            </div>
          </li>
        {/each}
      </ul>
    </ScrollArea>
  {/if}
</section>

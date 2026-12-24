<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import type { KicadWriteResult } from "../../types";

  let {
    dryRun,
    writing,
    connected,
    writeResult,
    lastWriteDryRun,
    drcLoading = false,
    drcReady,
    drcError,
    overrideDrc,
    zeroItemWrite,
    drcViolationCount,
    drcGateBlocked,
    drcGateMessage,
    onToggleDryRun,
    onDrcOverrideChange,
    onWrite,
  }: {
    dryRun: boolean;
    writing: boolean;
    connected: boolean;
    writeResult: KicadWriteResult | null;
    lastWriteDryRun: boolean;
    drcLoading?: boolean;
    drcReady: boolean;
    drcError: string | null;
    overrideDrc: boolean;
    zeroItemWrite: boolean;
    drcViolationCount: number;
    drcGateBlocked: boolean;
    drcGateMessage: string;
    onToggleDryRun: (checked: boolean) => void;
    onDrcOverrideChange: (checked: boolean) => void;
    onWrite: () => void;
  } = $props();

  const plural = (n: number, singular: string, pluralWord = `${singular}s`) =>
    `${n} ${n === 1 ? singular : pluralWord}`;

  let rejectedCount = $derived(
    writeResult ? Math.max(0, writeResult.items_attempted - writeResult.items_created) : 0,
  );
  let gateSentence = $derived.by(() => {
    const text = drcGateMessage.trim();
    return /[.!?]$/.test(text) ? text : `${text}.`;
  });
</script>

<PanelSection title="Write">
  <div class="space-y-3">
    <!-- Export gate: both dry-run and real writes use this DRC gate. -->
    <div class="space-y-2">
      {#if overrideDrc}
        <Notice level="warning" urgent>
          DRC override active for this layout ({plural(drcViolationCount, "violation")}).
          {#if !drcReady}
            {drcLoading ? "Check has not finished; exporting anyway." : "Check has not completed; exporting anyway."}
          {/if}
        </Notice>
      {:else if drcGateBlocked}
        <Notice level="warning" urgent={!!drcError}>
          {gateSentence}
          {#if drcError}
            Run DRC again or check Override DRC to export.
          {:else if drcLoading}
            Wait for DRC to finish or check Override DRC to export.
          {:else if !drcReady}
            Run DRC or check Override DRC to export.
          {:else}
            Fix violations or check Override DRC to export.
          {/if}
        </Notice>
      {:else}
        <Notice level="success" live={false}>{gateSentence}</Notice>
      {/if}

      {#if drcGateBlocked || overrideDrc}
        <Checkbox checked={overrideDrc} onChange={onDrcOverrideChange} label="Override DRC" />
      {/if}
    </div>

    <div class="flex flex-wrap items-center gap-4">
      <Button
        variant="primary"
        onclick={onWrite}
        disabled={writing || (!dryRun && !connected) || (!overrideDrc && drcGateBlocked)}
      >
        {#if writing}
          {dryRun ? "Checking…" : "Writing…"}
        {:else}
          {dryRun ? "Run dry run" : "Write to board"}
        {/if}
      </Button>

      <Checkbox
        checked={dryRun}
        onChange={onToggleDryRun}
        label="Dry run"
        help="Count items without changing the KiCad board."
      />
    </div>

    {#if writeResult && !zeroItemWrite}
      {#if lastWriteDryRun}
        <Notice level="info">
          Dry run: would write {plural(writeResult.items_attempted, "item")} (no changes made to board).
        </Notice>
      {:else if rejectedCount > 0}
        <Notice level="warning">
          <div class="font-semibold">
            {#if writeResult.items_created > 0}
              Wrote {writeResult.items_created} of {writeResult.items_attempted} items ({rejectedCount} rejected by KiCad).
            {:else}
              {rejectedCount} of {writeResult.items_attempted} items rejected by KiCad.
            {/if}
          </div>
          {#if writeResult.failures.length > 0}
            <ul class="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px] leading-snug">
              {#each writeResult.failures as msg (msg)}
                <li>{msg}</li>
              {/each}
            </ul>
            {#if writeResult.failures.length < rejectedCount}
              <div class="mt-1 text-[11px] text-amber-200">
                Showing first {writeResult.failures.length} of {rejectedCount} failures.
              </div>
            {/if}
          {/if}
        </Notice>
      {:else}
        <Notice level="success">
          Wrote {plural(writeResult.items_created, "item")} to board.
        </Notice>
      {/if}
    {/if}
  </div>
</PanelSection>

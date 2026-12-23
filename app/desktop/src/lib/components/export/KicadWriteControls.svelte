<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import type { KicadWriteResult } from "../../types";

  let {
    dryRun,
    writing,
    connected,
    writeResult,
    drcReady,
    drcError,
    overrideDrc,
    zeroItemWrite,
    toast,
    dryRunPreview,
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
    drcReady: boolean;
    drcError: string | null;
    overrideDrc: boolean;
    zeroItemWrite: boolean;
    toast: string | null;
    dryRunPreview: string | null;
    drcViolationCount: number;
    drcGateBlocked: boolean;
    drcGateMessage: string;
    onToggleDryRun: (checked: boolean) => void;
    onDrcOverrideChange: (checked: boolean) => void;
    onWrite: () => void;
  } = $props();
</script>

<div class="space-y-3">
  <!-- Export gate: both dry-run and real writes use this DRC gate. -->
  <div class="space-y-2">
    <Checkbox checked={overrideDrc} onChange={onDrcOverrideChange} label="Override DRC — acknowledge" />

    {#if overrideDrc}
      <Notice level="warning" urgent>
        DRC override acknowledged for this session. {drcViolationCount} violation{drcViolationCount === 1 ? "" : "s"} are currently reported.
        {#if !drcReady}
          The current-layout check is not complete; export is proceeding by acknowledgement.
        {/if}
      </Notice>
    {:else if drcGateBlocked}
      <Notice level="warning" urgent={!!drcError}>
        Export gate: {drcGateMessage} Dry-run and Write to Board stay disabled until the current layout is clean or the override is acknowledged.
      </Notice>
    {:else}
      <Notice level="success">
        Export gate: {drcGateMessage}
      </Notice>
    {/if}
  </div>

  <!-- Write / dry-run action buttons -->
  <div class="flex flex-wrap items-center gap-2">
    <Button variant="primary"
      onclick={onWrite}
      disabled={writing || (!dryRun && !connected) || (!overrideDrc && drcGateBlocked)}
    >
      {#if writing}
        {dryRun ? "Generating…" : "Writing…"}
      {:else}
        {dryRun ? "Dry Run: Generate Coils" : "Write to Board"}
      {/if}
    </Button>

    <!-- Dry run toggle -->
    <Checkbox class="ml-auto" checked={dryRun} onChange={onToggleDryRun} label="Dry Run" />
  </div>

  <!-- Success toast -->
  {#if toast}
    <Notice level="success">
      {toast}
    </Notice>
  {/if}

  <!-- Dry-run preview (persistent, separate from transient toast) -->
  {#if dryRunPreview}
    <Notice level="info">
      {dryRunPreview}
    </Notice>
  {/if}

  <!-- Last write result summary -->
  {#if writeResult && !zeroItemWrite}
    <div class="text-xs text-slate-400 font-mono">
      Last write: {writeResult.items_created} of {writeResult.items_attempted} item(s)
      {#if writeResult.commit_id}· commit {writeResult.commit_id}{/if}
    </div>
  {/if}

  <!-- Partial-write warning (KiCad rejected some items) -->
  {#if writeResult && writeResult.items_created > 0 && writeResult.items_created < writeResult.items_attempted}
    <Notice level="warning" live={false}>
      <div class="font-semibold">
        Warning: {writeResult.items_attempted - writeResult.items_created} of
        {writeResult.items_attempted} item(s) were rejected by KiCad.
      </div>
      {#if writeResult.failures.length > 0}
        <ul class="mt-1 list-disc pl-5 font-mono text-[11px] leading-snug">
          {#each writeResult.failures as msg (msg)}
            <li>{msg}</li>
          {/each}
        </ul>
        {#if writeResult.failures.length < (writeResult.items_attempted - writeResult.items_created)}
          <div class="mt-1 italic text-amber-300/80">
            (showing first {writeResult.failures.length} of
            {writeResult.items_attempted - writeResult.items_created} failures — open
            dev tools console for the full response.)
          </div>
        {/if}
      {/if}
    </Notice>
  {/if}
</div>
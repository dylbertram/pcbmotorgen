<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import { connectKicad, isTauriAvailable, writeSensorToBoard } from "../../ipc";
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import type { KicadConnection, KicadWriteResult } from "../../types";
  import { errorMessage } from "../../utils/errorMessage";

  let { sensor }: { sensor: SensorStore } = $props();
  let connection = $state<KicadConnection | null>(null);
  let result = $state<KicadWriteResult | null>(null);
  let lastWriteDryRun = $state(false);
  let connecting = $state(false);
  let writing = $state(false);
  let dryRun = $state(false);
  let error = $state<string | null>(null);

  let busy = $derived(connecting || writing);
  let connected = $derived(connection?.connected ?? false);
  let rejectedCount = $derived(
    result ? Math.max(0, result.items_attempted - result.items_created) : 0,
  );
  const plural = (n: number, singular: string, pluralWord = `${singular}s`) =>
    `${n} ${n === 1 ? singular : pluralWord}`;

  async function connect(): Promise<void> {
    connecting = true;
    error = null;
    try {
      connection = await connectKicad();
      if (!connection.connected) {
        error = isTauriAvailable()
          ? "Could not connect to KiCad. Open a board in KiCad 10 and enable its IPC API, then reconnect."
          : "Browser preview cannot connect to KiCad. Use the desktop app to write to a board.";
      }
    } catch (e) {
      connection = null;
      error = errorMessage(e);
    } finally {
      connecting = false;
    }
  }

  async function write(): Promise<void> {
    writing = true;
    result = null;
    error = null;
    const isDryRun = dryRun;
    try {
      const next = await writeSensorToBoard(sensor.toIpc(), isDryRun);
      lastWriteDryRun = isDryRun;
      result = next;
      if (next.items_attempted === 0) {
        error = "No sensor tracks or vias were generated. Check sensor settings.";
      }
    } catch (e) {
      error = errorMessage(e);
    } finally {
      writing = false;
    }
  }
</script>

<section class="space-y-4" aria-label="Sensor KiCad export">
  <PanelSection title="Board connection">
    {#snippet actions()}
      <div class="flex items-center gap-1.5 text-xs">
        <span
          class="inline-block size-2 rounded-full {connected
            ? 'bg-emerald-400'
            : 'bg-rose-500'}"
          aria-hidden="true"
        ></span>
        <span class={connected ? "text-emerald-300" : "text-rose-300"}>
          {connected ? "Connected" : "Disconnected"}
        </span>
      </div>
    {/snippet}

    <div class="flex items-center justify-between gap-3">
      <p class="min-w-0 truncate text-xs text-slate-300">
        {connected ? connection?.board_name : "Not connected"}
      </p>
      <Button class="shrink-0" disabled={busy} onclick={() => void connect()}>
        {connecting ? "Connecting…" : connected ? "Reconnect" : "Connect"}
      </Button>
    </div>
  </PanelSection>

  <PanelSection title="Write">
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-4">
        <Button
          variant="primary"
          disabled={busy || sensor.loading || !!sensor.error || (!connected && !dryRun)}
          onclick={() => void write()}
        >
          {#if writing}
            {dryRun ? "Checking…" : "Writing…"}
          {:else}
            {dryRun ? "Run dry run" : "Write to board"}
          {/if}
        </Button>

        <Checkbox
          bind:checked={dryRun}
          disabled={busy}
          label="Dry run"
          help="Count items without changing the KiCad board."
        />
      </div>

      {#if error}
        <Notice level="error">{error}</Notice>
      {:else if result && result.items_attempted > 0}
        {#if lastWriteDryRun}
          <Notice level="info">
            Dry run: would write {plural(result.items_attempted, "item")} (no changes made to board).
          </Notice>
        {:else if rejectedCount > 0}
          <Notice level="warning">
            <div class="font-semibold">
              {#if result.items_created > 0}
                Wrote {result.items_created} of {result.items_attempted} items ({rejectedCount} rejected by KiCad).
              {:else}
                {rejectedCount} of {result.items_attempted} items rejected by KiCad.
              {/if}
            </div>
            {#if result.failures.length > 0}
              <ul class="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px] leading-snug">
                {#each result.failures as msg (msg)}
                  <li>{msg}</li>
                {/each}
              </ul>
              {#if result.failures.length < rejectedCount}
                <div class="mt-1 text-[11px] text-amber-200">
                  Showing first {result.failures.length} of {rejectedCount} failures.
                </div>
              {/if}
            {/if}
          </Notice>
        {:else}
          <Notice level="success">
            Wrote {plural(result.items_created, "item")} to board.
          </Notice>
        {/if}
      {/if}
    </div>
  </PanelSection>
</section>

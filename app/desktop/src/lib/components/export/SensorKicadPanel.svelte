<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import { connectKicad, writeSensorToBoard } from "../../ipc";
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import type { KicadConnection, KicadWriteResult } from "../../types";
  import { errorMessage } from "../../utils/errorMessage";

  let { sensor }: { sensor: SensorStore } = $props();
  let connection = $state<KicadConnection | null>(null);
  let result = $state<KicadWriteResult | null>(null);
  let busy = $state(false);
  let dryRun = $state(false);
  let error = $state<string | null>(null);

  async function connect(): Promise<void> {
    busy = true;
    error = null;
    try {
      connection = await connectKicad();
      if (!connection.connected) error = "Open a board in KiCad and enable its IPC API, then connect again.";
    } catch (e) { error = errorMessage(e); }
    finally { busy = false; }
  }

  async function write(): Promise<void> {
    busy = true;
    result = null;
    error = null;
    try {
      result = await writeSensorToBoard(sensor.toIpc(), dryRun);
      if (result.items_attempted === 0) error = "The sensor generated no items. Check the sensor settings before writing.";
    } catch (e) { error = errorMessage(e); }
    finally { busy = false; }
  }
</script>

<section class="space-y-4" aria-label="Sensor KiCad export">
  <p class="text-xs text-slate-300">Write the active sensor file's generated tracks and vias. Motor settings are not used.</p>
  <div class="flex items-center justify-between gap-3 rounded-md border border-slate-700 p-3">
    <p class="text-xs text-slate-400">{connection?.connected ? connection.board_name : "No KiCad board connected"}</p>
    <Button disabled={busy} onclick={() => void connect()}>Connect</Button>
  </div>
  <Checkbox bind:checked={dryRun} disabled={busy} label="Dry run without changing the board" />
  <Button variant="primary" disabled={busy || sensor.loading || !!sensor.error || (!connection?.connected && !dryRun)} onclick={() => void write()}>{busy ? "Working…" : dryRun ? "Preview sensor write" : "Write tracks and vias"}</Button>
  {#if error}<Notice level="error">{error}</Notice>{/if}
  {#if result && !error}<p role="status" class="text-xs text-emerald-300">{dryRun ? "Dry run" : "Write complete"}: {result.items_created} of {result.items_attempted} items.</p>{/if}
</section>

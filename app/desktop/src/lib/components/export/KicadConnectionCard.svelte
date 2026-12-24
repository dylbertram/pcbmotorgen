<script lang="ts">
  import Button from "../ui/Button.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import Stat from "../ui/Stat.svelte";
  import StatGrid from "../ui/StatGrid.svelte";
  import type { KicadConnection, BoardDiagnostics } from "../../types";

  let {
    connection,
    connected,
    boardName,
    copperLayers,
    diagnostics,
    connecting,
    refreshingDiag,
    onConnect,
    onRefresh,
  }: {
    connection: KicadConnection | null;
    connected: boolean;
    boardName: string;
    copperLayers: number;
    diagnostics: BoardDiagnostics | null;
    connecting: boolean;
    refreshingDiag: boolean;
    onConnect: () => void;
    onRefresh: () => void;
  } = $props();

  let edgeCuts = $derived(
    diagnostics && diagnostics.board_x_max_mm > 0
      ? `${diagnostics.board_x_min_mm.toFixed(1)}–${diagnostics.board_x_max_mm.toFixed(1)} mm × ${diagnostics.board_y_min_mm.toFixed(1)}–${diagnostics.board_y_max_mm.toFixed(1)} mm`
      : "Unavailable in KiCad 10 IPC",
  );
</script>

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

  <div class="space-y-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <Button onclick={onConnect} disabled={connecting}>
        {connecting ? "Connecting…" : connected ? "Reconnect" : "Connect"}
      </Button>
      <Button onclick={onRefresh} disabled={refreshingDiag}>
        {refreshingDiag ? "Refreshing…" : "Refresh diagnostics"}
      </Button>
    </div>

    {#if diagnostics}
      <div class="rounded-md border border-slate-700 bg-slate-800/40 p-2.5">
        <StatGrid ariaLabel="Board diagnostics">
          <Stat label="Board" value={diagnostics.board_name} />
          <Stat label="Copper layers" value={diagnostics.copper_layer_count} />
          <Stat label="Edge cuts" value={edgeCuts} />
          <Stat label="Net classes" value={diagnostics.available_net_classes.length} />
        </StatGrid>
      </div>
    {:else if connected}
      <div class="rounded-md border border-slate-700 bg-slate-800/40 p-2.5">
        <StatGrid ariaLabel="Connected board">
          <Stat label="Board" value={boardName} />
          <Stat label="Copper layers" value={copperLayers} />
        </StatGrid>
      </div>
    {:else if connection && !connection.connected}
      <p class="text-xs text-slate-400">
        No KiCad board open. Open a board in KiCad 10 and enable its IPC API.
      </p>
    {/if}
  </div>
</PanelSection>

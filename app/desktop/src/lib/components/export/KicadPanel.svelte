<script lang="ts">
  import Notice from "../ui/Notice.svelte";
  import {
    connectKicad,
    isTauriAvailable,
    writeCoilsToBoard,
    getBoardDiagnostics,
    validateWritePreconditions,
    previewCoils,
  } from "../../ipc";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type {
    KicadConnection,
    KicadWriteResult,
    BoardDiagnostics,
    PreconditionWarning,
    CoilPreview,
    InterferenceViolation,
    CadGeometry,
  } from "../../types";
  import { cadMappingProblems } from "../../cad/cadMapping";
  import { errorMessage } from "../../utils/errorMessage";
  import KicadConnectionCard from "./KicadConnectionCard.svelte";
  import KicadPreflightCard from "./KicadPreflightCard.svelte";
  import KicadWriteControls from "./KicadWriteControls.svelte";

  let {
    config,
    drcViolations,
    drcLoading,
    drcError,
    drcReady,
    drcLayoutKey,
    cadGeometry = null,
  }: {
    config: ConfigStore;
    /** Imported copper to write instead of the generated coils. */
    cadGeometry?: CadGeometry | null;
    drcViolations: InterferenceViolation[];
    drcLoading: boolean;
    drcError: string | null;
    drcReady: boolean;
    drcLayoutKey: string;
  } = $props();

  let connection = $state<KicadConnection | null>(null);
  let diagnostics = $state<BoardDiagnostics | null>(null);
  let connecting = $state(false);
  let refreshingDiag = $state(false);
  let validating = $state(false);
  let previewing = $state(false);
  let writing = $state(false);
  let dryRun = $state(false);
  let error = $state<string | null>(null);
  let writeResult = $state<KicadWriteResult | null>(null);
  let lastWriteDryRun = $state(false);
  let validationWarnings = $state<PreconditionWarning[] | null>(null);
  let previewResult = $state<CoilPreview | null>(null);
  let acknowledgedDrcLayoutKey = $state<string | null>(null);

  let mappingProblems = $derived(cadGeometry ? cadMappingProblems(cadGeometry, config.phases, config.min_trace_mm) : []);
  let connected = $derived(connection?.connected ?? false);
  let boardName = $derived(connection?.board_name ?? "Not connected");
  let copperLayers = $derived(connection?.copper_layers ?? 0);
  let drcViolationCount = $derived(drcViolations.length);
  let drcGateBlocked = $derived(!drcReady || drcViolationCount > 0);
  let drcGateMessage = $derived.by(() => {
    if (drcLoading) return "DRC is checking this layout.";
    if (drcError) {
      const detail = drcError.trim();
      return /[.!?]$/.test(detail) ? `DRC failed: ${detail}` : `DRC failed: ${detail}.`;
    }
    if (!drcReady) return "DRC has not completed for this layout.";
    if (drcViolationCount > 0) {
      return `${drcViolationCount} DRC ${drcViolationCount === 1 ? "violation blocks" : "violations block"} export.`;
    }
    return "DRC clear.";
  });

  // Acknowledgement is session-local and tied to the current layout identity,
  // so it cannot silently carry across a different design.
  let overrideDrc = $derived(acknowledgedDrcLayoutKey === drcLayoutKey);

  function handleDrcOverrideChange(checked: boolean): void {
    acknowledgedDrcLayoutKey = checked ? drcLayoutKey : null;
  }

  function handleToggleDryRun(checked: boolean): void {
    dryRun = checked;
  }

  let zeroItemWrite = $derived(
    writeResult !== null &&
      writeResult.items_attempted === 0 &&
      writeResult.items_created === 0,
  );

  async function handleConnect(): Promise<void> {
    connecting = true;
    error = null;
    writeResult = null;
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

  async function handleRefreshDiagnostics(): Promise<void> {
    refreshingDiag = true;
    error = null;
    try {
      diagnostics = await getBoardDiagnostics();
    } catch (e) {
      diagnostics = null;
      error = errorMessage(e);
    } finally {
      refreshingDiag = false;
    }
  }

  async function handleValidate(): Promise<void> {
    validating = true;
    error = null;
    try {
      if (!diagnostics) diagnostics = await getBoardDiagnostics();
      const ipc = config.toIpc();
      validationWarnings = await validateWritePreconditions(ipc, diagnostics, cadGeometry);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      validating = false;
    }
  }

  async function handlePreview(): Promise<void> {
    previewing = true;
    error = null;
    try {
      const ipc = config.toIpc();
      previewResult = await previewCoils(ipc, cadGeometry);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      previewing = false;
    }
  }

  async function handleWrite(): Promise<void> {
    if (mappingProblems.length) {
      error = mappingProblems.join(" ");
      return;
    }
    if (!overrideDrc && drcGateBlocked) {
      error = `${drcGateMessage} Check Override DRC to continue.`;
      return;
    }
    if (!connected && !dryRun) return;
    writing = true;
    error = null;
    writeResult = null;
    const isDryRun = dryRun;
    try {
      const ipc = config.toIpc();
      const result = await writeCoilsToBoard(ipc, isDryRun, cadGeometry);
      lastWriteDryRun = isDryRun;
      writeResult = result;

      if (result.items_attempted === 0 && result.items_created === 0) {
        error =
          "No tracks or vias were generated (0 items). Check that phases, board length, and copper layers are non-zero.";
      }
    } catch (e) {
      error = errorMessage(e);
    } finally {
      writing = false;
    }
  }
</script>

<div class="space-y-4">
  <KicadConnectionCard
    {connected}
    {boardName}
    {copperLayers}
    {diagnostics}
    {connecting}
    {refreshingDiag}
    onConnect={handleConnect}
    onRefresh={handleRefreshDiagnostics}
  />

  <KicadPreflightCard
    {validationWarnings}
    {validating}
    {previewResult}
    {previewing}
    onValidate={handleValidate}
    onPreview={handlePreview}
  />

  <KicadWriteControls
    {dryRun}
    {writing}
    {connected}
    {writeResult}
    {lastWriteDryRun}
    {drcLoading}
    {drcReady}
    {drcError}
    {overrideDrc}
    {zeroItemWrite}
    {drcViolationCount}
    {drcGateBlocked}
    {drcGateMessage}
    onToggleDryRun={handleToggleDryRun}
    onDrcOverrideChange={handleDrcOverrideChange}
    onWrite={handleWrite}
  />

  {#if error}
    <Notice level="error">{error}</Notice>
  {/if}
</div>

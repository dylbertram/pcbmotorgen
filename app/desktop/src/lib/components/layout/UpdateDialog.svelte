<script lang="ts">
  import Button from "../ui/Button.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import type { UpdateState } from "../../menu/updates";

  let { state, onInstall, onRetry, onClose }: {
    state: UpdateState;
    onInstall: () => void;
    onRetry: () => void;
    onClose: () => void;
  } = $props();

  const open = $derived(state.phase !== "idle");
  const busy = $derived(state.phase === "downloading" || state.phase === "installing");
  const closable = $derived(state.phase === "checking");
  const hasFooter = $derived(
    state.phase === "up-to-date"
    || state.phase === "available"
    || state.phase === "installed"
    || state.phase === "failed",
  );
</script>

{#snippet dialogFooter()}
  {#if state.phase === "available"}
    <Button onclick={onClose}>Later</Button>
    <Button variant="primary" onclick={onInstall}>Download and install</Button>
  {:else if state.phase === "failed"}
    <Button onclick={onClose}>Close</Button>
    <Button variant="primary" onclick={onRetry}>Try again</Button>
  {:else if state.phase === "up-to-date" || state.phase === "installed"}
    <Button variant="primary" onclick={onClose}>Close</Button>
  {/if}
{/snippet}

<ModalDialog {open} {onClose} {busy} {closable} size="sm" zIndex={140} title="Software update" footer={hasFooter ? dialogFooter : undefined}>
  {#if state.phase === "checking"}
    <div role="status" class="flex items-center gap-2.5 text-xs text-slate-300">
      <span class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" aria-hidden="true"></span>
      <p>Checking for updates…</p>
    </div>
  {:else if state.phase === "up-to-date"}
    <p role="status" class="text-xs text-slate-200">pcbmotorgen is up to date.</p>
  {:else if state.phase === "available"}
    <div class="space-y-3">
      <p class="text-xs leading-relaxed text-slate-200">
        pcbmotorgen <span class="font-mono font-medium">{state.version}</span> is available. You have <span class="font-mono">{state.currentVersion}</span>.
      </p>
      <Notice level="warning" live={false}>The installer may close the app.</Notice>
    </div>
  {:else if state.phase === "downloading"}
    <div role="status" class="flex items-center gap-2.5 text-xs text-slate-300">
      <span class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" aria-hidden="true"></span>
      <p>Downloading pcbmotorgen {state.version}…</p>
    </div>
  {:else if state.phase === "installing"}
    <div role="status" class="flex items-center gap-2.5 text-xs text-slate-300">
      <span class="inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" aria-hidden="true"></span>
      <p>Installing pcbmotorgen {state.version}…</p>
    </div>
  {:else if state.phase === "installed"}
    <Notice level="success">
      <p>Installed pcbmotorgen {state.version}. Quit and reopen the app to use it.</p>
    </Notice>
  {:else if state.phase === "failed"}
    <Notice level="error">
      <p>Update failed: {state.message}</p>
    </Notice>
  {/if}
</ModalDialog>

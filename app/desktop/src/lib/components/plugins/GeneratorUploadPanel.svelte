<script lang="ts">
  import Field from "../ui/Field.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import {
    openFileDialog,
    registerRoutingPlugin,
  } from "../../ipc";
  import { baseName } from "../../utils/paths";
  import { errorMessage } from "../../utils/errorMessage";
  import PluginAuthoringGuideModal from "./PluginAuthoringGuideModal.svelte";

  let { config, onClose }: { config: ConfigStore; onClose: () => void } = $props();

  let open = $state(true);
  const id = $props.id();
  let path = $state("");
  let name = $state("");
  let status = $state<"idle" | "loading" | "error">("idle");
  let message = $state("");
  let guideOpen = $state(false);

  const KIND_LABEL: Record<"native" | "python", string> = {
    native: "Native plugin (.dylib, .so, .dll)",
    python: "Python script (.py)",
  };

  const pathBasename = $derived(
    path ? baseName(path) || path : "",
  );

  function inferKind(filePath: string): "native" | "python" | null {
    const ext = (filePath.split(".").pop() || "").toLowerCase();
    if (ext === "py") return "python";
    if (ext === "dylib" || ext === "so" || ext === "dll" || ext === "cdylib") {
      return "native";
    }
    return null;
  }

  const inferredKind = $derived(path ? inferKind(path) : null);

  async function browse(): Promise<void> {
    try {
      const picked = await openFileDialog();
      if (picked) {
        path = picked;
        status = "idle";
        message = "";
      }
    } catch (e) {
      status = "error";
      message = errorMessage(e);
    }
  }

  async function handleLoad(): Promise<void> {
    if (!path) {
      status = "error";
      message = "Choose a generator file first.";
      return;
    }
    const kind = inferKind(path);
    if (!kind) {
      status = "error";
      message = "Unsupported file type. Use .py (Python) or .dylib, .so, or .dll (native plugin).";
      return;
    }
    status = "loading";
    message = "";
    try {
      const newId = await registerRoutingPlugin(
        kind,
        path,
        name.trim() || null,
        config.toIpc(),
      );
      await config.loadRoutingPatterns();
      config.routing_pattern = newId;
      await config.loadRoutingParams(newId);
      onClose();
    } catch (e) {
      status = "error";
      message = errorMessage(e);
    }
  }
</script>

<ModalDialog bind:open {onClose} busy={status === "loading"} title="Load new generator">
  <div class="space-y-3">
    <Field label="Generator file" wide note="Python (.py) or native plugin (.dylib, .so, .dll).">
      <div class="flex items-center gap-2">
        <span
          class="min-w-0 flex-1 truncate rounded-md border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 font-mono text-xs {pathBasename ? 'text-slate-200' : 'text-slate-400'}"
          title={path || ""}
        >{pathBasename || "No file selected"}</span>
        <Button class="shrink-0" onclick={browse} disabled={status === "loading"}>Browse…</Button>
      </div>
    </Field>
    {#if inferredKind}
      <p class="text-[11px] text-slate-400">Detected: <span class="font-medium text-slate-200">{KIND_LABEL[inferredKind]}</span></p>
    {/if}
    <Field label="Generator name" for="{id}-name" wide note="Optional. Defaults to the plugin's ID.">
      <TextField id="{id}-name" type="text" mono bind:value={name} placeholder="e.g. my-braid" spellcheck="false" disabled={status === "loading"} />
    </Field>
    {#if status === "error"}
      <Notice level="error" class="whitespace-pre-wrap break-words">{message}</Notice>
    {:else if status === "loading"}
      <p class="animate-pulse text-xs text-slate-400">Validating generator against current layout…</p>
    {/if}
  </div>
  {#snippet footer(close)}
    <Button variant="link" onclick={() => (guideOpen = true)} aria-haspopup="dialog" title="Open the plugin authoring guide" class="mr-auto">How to write a plugin?</Button>
    <Button disabled={status === "loading"} onclick={close}>Cancel</Button>
    <Button variant="primary" onclick={handleLoad} disabled={status === "loading" || !path}>{status === "loading" ? "Loading…" : "Load generator"}</Button>
  {/snippet}
</ModalDialog>

<!-- A sibling dialog lets the guide handle Escape before the upload dialog. -->
{#if guideOpen}
  <PluginAuthoringGuideModal onClose={() => (guideOpen = false)} />
{/if}

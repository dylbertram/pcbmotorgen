<script lang="ts">
  import Button from "../ui/Button.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Segmented from "../ui/Segmented.svelte";
  import { onMount } from "svelte";
  import { listCoilFiles } from "../../ipc";
  import type { DocumentKind } from "../../types";

  let {
    busy,
    directories = [],
    openPaths = [],
    onCreate,
    onOpenFile,
    onClose,
  }: {
    busy: boolean;
    directories?: string[];
    openPaths?: string[];
    onCreate: (kind: DocumentKind, source: "generator" | "import") => void;
    onOpenFile?: (path: string) => void;
    onClose: () => void;
  } = $props();

  interface ListedCoilFile {
    path: string;
    displayPath: string;
    kind: DocumentKind;
  }

  let source = $state<"generator" | "import">("generator");
  let loadingFiles = $state(false);
  let folderFiles = $state.raw<ListedCoilFile[]>([]);

  function formatDisplayPath(path: string, roots: string[]): string {
    const normalized = path.replace(/\\/g, "/");
    for (const root of roots) {
      const prefix = root.replace(/\\/g, "/").replace(/\/+$/, "") + "/";
      if (normalized.startsWith(prefix)) {
        return normalized.slice(prefix.length);
      }
    }
    return normalized.split("/").pop() ?? path;
  }

  onMount(() => {
    if (directories.length === 0) return;
    loadingFiles = true;
    const openSet = new Set(openPaths);
    void Promise.all(directories.map((dir) => listCoilFiles(dir).catch(() => [])))
      .then((lists) => {
        const seen = new Set<string>();
        const items: ListedCoilFile[] = [];
        for (const list of lists) {
          for (const path of list) {
            if (openSet.has(path) || seen.has(path)) continue;
            const kind: DocumentKind | null = /\.pmsensor$/i.test(path)
              ? "sensor"
              : /\.pmmotor$/i.test(path)
                ? "motor"
                : null;
            if (!kind) continue;
            seen.add(path);
            items.push({
              path,
              displayPath: formatDisplayPath(path, directories),
              kind,
            });
          }
        }
        folderFiles = items;
      })
      .finally(() => {
        loadingFiles = false;
      });
  });
</script>

<ModalDialog open {onClose} {busy} title="New coil file">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <span class="text-xs text-slate-400">Start from</span>
    <Segmented label="Start from" value={source} disabled={busy} onChange={(value) => (source = value)}
      options={[{ value: "generator", label: "Generator" }, { value: "import", label: "Import DXF" }]} />
  </div>
  <div class="mt-3 grid gap-3 sm:grid-cols-2">
    <button type="button" disabled={busy} onclick={() => onCreate("motor", source)} class="flex flex-col items-start rounded-lg border border-slate-600 bg-slate-800 p-4 text-left text-sm hover:border-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:opacity-50">
      <span class="flex w-full items-center justify-between gap-2">
        <span class="font-medium">Motor coil</span>
        <span aria-hidden="true" class="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">M</span>
      </span>
      <span class="mt-1 block text-xs text-slate-400">Winding, motion, and simulation</span>
      <span class="mt-auto block pt-3 font-mono text-xs text-emerald-300">.pmmotor</span>
    </button>
    <button type="button" disabled={busy} onclick={() => onCreate("sensor", source)} class="flex flex-col items-start rounded-lg border border-slate-600 bg-slate-800 p-4 text-left text-sm hover:border-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50">
      <span class="flex w-full items-center justify-between gap-2">
        <span class="font-medium">Sensor coil</span>
        <span aria-hidden="true" class="rounded border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300">S</span>
      </span>
      <span class="mt-1 block text-xs text-slate-400">Inductive position sensor</span>
      <span class="mt-auto block pt-3 font-mono text-xs text-sky-300">.pmsensor</span>
    </button>
  </div>
  {#if loadingFiles || folderFiles.length > 0 || directories.length > 0}
    <div class="mt-5 border-t border-slate-700 pt-4">
      <h3 class="text-xs font-semibold text-slate-200">In this folder</h3>
      {#if loadingFiles}
        <p class="mt-2 text-xs text-slate-400">Scanning folder…</p>
      {:else if folderFiles.length === 0}
        <p class="mt-2 text-xs text-slate-400">No other coil files in this folder.</p>
      {:else}
        <ul class="mt-2 max-h-48 divide-y divide-slate-800 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/50" aria-label="Other coil files in folder">
          {#each folderFiles as file (file.path)}
            <li>
              <button
                type="button"
                disabled={busy}
                onclick={() => onOpenFile?.(file.path)}
                class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-slate-800 focus-visible:outline focus-visible:outline-emerald-400 disabled:opacity-50"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span class="font-mono font-semibold {file.kind === 'motor' ? 'text-emerald-300' : 'text-sky-300'}">{file.kind === "motor" ? "M" : "S"}</span>
                  <span class="truncate text-slate-200">{file.displayPath}</span>
                </span>
                <span class="shrink-0 font-mono text-[11px] text-slate-400">.{file.kind === "motor" ? "pmmotor" : "pmsensor"}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  {#snippet footer(close)}<Button disabled={busy} onclick={close}>Cancel</Button>{/snippet}
</ModalDialog>

<script lang="ts">
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import { untrack } from "svelte";
  import { confirm } from "@tauri-apps/plugin-dialog";
  import { isTauriAvailable } from "../../ipc/core";
  import type { ProjectStore } from "../../stores/project.svelte";

  let { projects, creating = false, onClose }: {
    projects: ProjectStore;
    creating?: boolean;
    onClose: () => void;
  } = $props();

  let open = $state(true);
  let newVersion = $state(untrack(() => creating));
  let selectedId = $state(untrack(() => projects.activeVersionId));
  let description = $state(untrack(() => creating ? "" : projects.activeVersion?.description ?? ""));
  let selected = $derived(projects.versions.find((v) => v.id === selectedId) ?? null);
  let orderedVersions = $derived([...projects.versions].sort((a, b) => b.last_edited_at_unix_ms - a.last_edited_at_unix_ms || b.id - a.id));


  function selectVersion(id: number): void {
    selectedId = id;
    newVersion = false;
    description = projects.versions.find((v) => v.id === id)?.description ?? "";
  }

  function startVersion(): void {
    newVersion = true;
    description = "";
  }

  function date(value: number): string {
    return new Date(value).toLocaleString();
  }

  async function saveDescription(): Promise<void> {
    if (selectedId !== null) await projects.describeVersion(selectedId, description.trim());
  }

  async function saveNewVersion(): Promise<void> {
    if (await projects.save(false, true, description.trim())) onClose();
  }

  async function openVersion(): Promise<void> {
    if (selectedId !== null && await projects.openVersion(selectedId)) onClose();
  }

  async function deleteVersion(): Promise<void> {
    if (selectedId === null || projects.busy) return;
    const id = selectedId;
    const message = `Delete version ${id}? This cannot be undone.${id === projects.activeVersionId ? " The most recently edited remaining version will open, and unsaved edits to this version will be lost." : ""}`;
    const accepted = isTauriAvailable()
      ? await confirm(message, { title: "Delete version", kind: "warning", okLabel: "Delete version", cancelLabel: "Keep version" })
      : window.confirm(message);
    if (accepted && await projects.deleteVersion(id)) {
      selectVersion(projects.activeVersionId ?? projects.versions[0].id);
    }
  }

  function focusOnOpen(event: Event): void {
    event.preventDefault();
    const target = newVersion
      ? document.getElementById("version-description")
      : document.querySelector<HTMLElement>('[aria-label="Saved versions"] button[aria-pressed="true"]')
        ?? document.getElementById("version-description");
    target?.focus();
  }
</script>

<ModalDialog bind:open {onClose} busy={projects.busy} closable size="lg" flush zIndex={121} class="h-[min(480px,calc(100dvh-2rem))]"
  onOpenAutoFocus={focusOnOpen}
  title="Project versions" description={`Stored in ${projects.fileName ?? "this project file"}. Opening loads the most recently edited version.`}>
  <div class="grid min-h-0 flex-1 grid-rows-[minmax(120px,0.7fr)_minmax(0,1.3fr)] overflow-hidden sm:grid-cols-[minmax(180px,0.8fr)_minmax(0,1.2fr)] sm:grid-rows-1">
    <aside class="min-h-0 overflow-y-auto overscroll-contain border-b border-slate-700 bg-slate-950/40 p-3 sm:border-b-0 sm:border-r" aria-label="Saved versions">
      <Button onclick={startVersion} disabled={projects.busy} aria-pressed={newVersion} class="mb-3 w-full">New version</Button>
      {#if orderedVersions.length === 0}
        <p class="px-2 py-2.5 text-xs text-slate-400">No versions yet. Save to create version 1.</p>
      {:else}
        <ul class="space-y-1">
          {#each orderedVersions as version (version.id)}
            <li>
              <button type="button" onclick={() => selectVersion(version.id)} disabled={projects.busy} aria-pressed={!newVersion && selectedId === version.id} class="w-full rounded-md px-3 py-2.5 text-left disabled:opacity-50 {!newVersion && selectedId === version.id ? 'bg-slate-800 ring-1 ring-emerald-500/50' : 'hover:bg-slate-800/60'}">
                <span class="flex items-center justify-between gap-2 text-sm font-medium">Version {version.id}{#if projects.activeVersionId === version.id}<span class="text-[11px] font-normal text-emerald-300">Current</span>{/if}</span>
                <span class="mt-1 block truncate text-xs text-slate-400">{version.description || "No description"}</span>
                <span class="mt-1 block text-[11px] text-slate-400">Edited {date(version.last_edited_at_unix_ms)}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </aside>

    <section class="min-h-0 min-w-0 overflow-y-auto overscroll-contain p-5" aria-label="Version details">
      <h3 class="text-sm font-semibold">{newVersion ? "Save new version" : selected ? `Version ${selected.id}` : "Version details"}</h3>
      {#if newVersion}
        <p class="mt-2 text-xs leading-relaxed text-slate-400">Saves the current design and unsaved edits as a new version. Existing versions stay unchanged.</p>
      {:else if selected}
        <dl class="mt-3 space-y-2 text-xs">
          <div class="flex flex-wrap justify-between gap-2"><dt class="text-slate-400">Created</dt><dd><time datetime={new Date(selected.created_at_unix_ms).toISOString()}>{date(selected.created_at_unix_ms)}</time></dd></div>
          <div class="flex flex-wrap justify-between gap-2"><dt class="text-slate-400">Last edited</dt><dd><time datetime={new Date(selected.last_edited_at_unix_ms).toISOString()}>{date(selected.last_edited_at_unix_ms)}</time></dd></div>
        </dl>
      {/if}
      {#if newVersion || selected}
        <label class="mt-5 block text-xs font-medium text-slate-300" for="version-description">Description</label>
        <textarea id="version-description" bind:value={description} disabled={projects.busy} rows="4" placeholder="What changed in this version?" class="mt-2 w-full resize-y rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-50"></textarea>
        {#if !newVersion}
          <div class="mt-3 flex flex-wrap gap-2">
            <Button onclick={saveDescription} disabled={projects.busy || description.trim() === selected?.description}>Save description</Button>
            <Button variant="danger" onclick={deleteVersion} disabled={projects.busy || projects.versions.length <= 1}>Delete version</Button>
          </div>
          {#if projects.versions.length <= 1}<p class="mt-2 text-[11px] text-slate-400">Keep at least one version in the file.</p>{/if}
        {/if}
      {/if}
      {#if projects.error}<Notice level="error" class="mt-4">{projects.error}</Notice>{/if}
    </section>
  </div>
  {#snippet footer()}
    {#if newVersion}
      <Button variant="primary" onclick={saveNewVersion} disabled={projects.busy}>{projects.busy ? "Saving…" : "Save new version"}</Button>
    {:else}
      <Button variant="primary" onclick={openVersion} disabled={!selected || projects.busy || selectedId === projects.activeVersionId}>Open version</Button>
    {/if}
  {/snippet}
</ModalDialog>

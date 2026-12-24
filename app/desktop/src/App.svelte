<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import Button from "./lib/components/ui/Button.svelte";
  import IconButton from "./lib/components/ui/IconButton.svelte";
  import ModalDialog from "./lib/components/ui/ModalDialog.svelte";
  import ProjectNotification from "./lib/components/ui/ProjectNotification.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import DocumentEditor from "./DocumentEditor.svelte";
  import NewFileDialog from "./lib/components/layout/NewFileDialog.svelte";
  import ProjectLocationDialog from "./lib/components/layout/ProjectLocationDialog.svelte";
  import UpdateDialog from "./lib/components/layout/UpdateDialog.svelte";
  import FileTabs from "./lib/components/layout/FileTabs.svelte";
  import EditorSplit from "./lib/components/layout/EditorSplit.svelte";
  import { WorkspaceStore, type UnsavedChoice } from "./lib/stores/workspace.svelte";
  import type { DocumentSession } from "./lib/stores/documentSession.svelte";
  import { EditorGroups, type EditorSide } from "./lib/stores/editorGroups.svelte";
  import type { ProjectStore } from "./lib/stores/project.svelte";
  import { recentFiles } from "./lib/stores/recentFiles.svelte";
  import { isTauriAvailable, revealInFinder } from "./lib/ipc";
  import { bindProjectMenuActions } from "./lib/menu/projectMenu";
  import { UpdateController, type UpdateState } from "./lib/menu/updates";
  import type { DocumentKind } from "./lib/types";
  import PreferencesDialog from "./lib/components/layout/PreferencesDialog.svelte";
  import { ConfigStore } from "./lib/stores/config.svelte";
  import { bindDriverImports, openDriverCalculator } from "./lib/driver/driverCalculatorWindow";
  import { baseName } from "./lib/utils/paths";
  import { errorMessage } from "./lib/utils/errorMessage";

  let unsaved = $state<{ label: string; resolve: (choice: UnsavedChoice) => void } | null>(null);
  const workspace = new WorkspaceStore(recentFiles, label => new Promise(resolve => { unsaved = { label, resolve }; }));
  let updateState = $state<UpdateState>({ phase: "idle" });
  const updater = new UpdateController(workspace, next => { updateState = next; });
  const groups = new EditorGroups();
  let newFileOpen = $state(false);
  let recentLoading = $state(true);
  let editors = $state<Partial<Record<EditorSide, DocumentEditor>>>({});
  const editor = $derived(editors[groups.focusedGroup]);
  let preferencesConfig = $state.raw<ConfigStore | null>(null);
  let renameTarget = $state<ProjectStore | null>(null);
  let drag = $state<{ id: number; side: EditorSide } | null>(null);
  let dropTarget = $state<EditorSide | null>(null);
  let errorHeight = $state(0);
  let workspaceNoticeHeight = $state(0);
  const workspaceNoticeOffset = $derived(workspace.error && errorHeight > 0 ? errorHeight + 8 : 0);
  const documentToastOffset = $derived(
    workspaceNoticeOffset + (workspace.notice && workspaceNoticeHeight > 0 ? workspaceNoticeHeight + 8 : 0),
  );
  let openingCalculator = false;
  const blocked = $derived(!!(newFileOpen || unsaved || renameTarget || preferencesConfig || updateState.phase !== "idle" || workspace.busy));
  const openPaths = $derived(workspace.documents.map(d => d.projects.currentPath).filter((p): p is string => p !== null));

  $effect(() => {
    const documents = workspace.documents, id = workspace.activeId;
    untrack(() => groups.sync(documents, id));
  });
  $effect(() => {
    const id = workspace.activeId, side = groups.focusedGroup;
    if (id !== null) document.getElementById(`file-tab-${side}-${id}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  function focus(side: EditorSide): void {
    if (workspace.pending || blocked) return;
    groups.focusedGroup = side;
    const id = groups.selected(side);
    if (id !== null) workspace.activate(id);
  }
  function select(side: EditorSide, id: number): void {
    groups.select(side, id);
    workspace.activate(id);
  }
  function split(id: number): void {
    if (workspace.pending) return;
    groups.splitRight(id);
    workspace.activate(id);
  }
  async function closeView(side: EditorSide, id: number): Promise<void> {
    if (workspace.pending) return;
    const other = side === "left" ? "right" : "left";
    if (groups.tabs(other).includes(id)) groups.removeView(id, side);
    else if (!(await workspace.close(id))) return;
    groups.sync(workspace.documents, null);
    const next = groups.selected(groups.focusedGroup);
    if (next !== null) workspace.activate(next);
  }
  function dragOver(event: DragEvent, side: EditorSide): void {
    if (!drag || workspace.pending || blocked) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    dropTarget = groups.splitOpen ? side : event.clientX > box.x + box.width * .55 ? "right" : "left";
  }
  function drop(event: DragEvent): void {
    if (!drag || !dropTarget || workspace.pending) return;
    event.preventDefault();
    const { id, side } = drag, target = dropTarget;
    if (!groups.splitOpen && target === "right" && groups.left.length === 1) groups.splitRight(id);
    else groups.move(id, side, target);
    workspace.activate(id);
    drag = null; dropTarget = null;
  }
  function decide(choice: UnsavedChoice): void { const pending = unsaved; unsaved = null; pending?.resolve(choice); }
  async function create(kind: DocumentKind, source: "generator" | "import"): Promise<void> {
    if (!(await workspace.create(kind))) return;
    newFileOpen = false;
    if (source === "import") { await tick(); editor?.handleAction("import"); }
  }
  async function openFromDialog(path: string): Promise<void> { if (await workspace.openPath(path)) newFileOpen = false; }
  async function openTabVersions(source: DocumentSession, side: EditorSide, creating: boolean): Promise<void> {
    if (workspace.pending) return;
    select(side, source.id); await tick(); editor?.openVersions(creating);
  }
  async function revealTabFile(source: DocumentSession): Promise<void> {
    const path = source.projects.currentPath;
    if (!path || workspace.pending) return;
    try { await revealInFinder(path); } catch (e) { workspace.error = errorMessage(e); }
  }
  function action(name: string): void {
    if (workspace.pending) return;
    if (name === "settings" && !workspace.active) preferencesConfig = new ConfigStore();
    else editor?.handleAction(name);
  }
  function saveFile(saveAs = false): void {
    if (workspace.pending) return;
    if (workspace.active) void workspace.active.projects.save(saveAs);
    else void workspace.save(saveAs);
  }
  async function calculator(): Promise<void> {
    if (openingCalculator) return;
    openingCalculator = true;
    try {
      let snapshot = null;
      try { snapshot = await editor?.driverCalculatorSnapshot() ?? null; }
      catch (e) { workspace.notice = `Calculator opened without motor data: ${errorMessage(e)}`; }
      await openDriverCalculator(snapshot);
    }
    catch (e) { workspace.error = errorMessage(e); }
    finally { openingCalculator = false; }
  }
  async function approveQuit(): Promise<void> {
    try { if (await workspace.canClose()) await invoke("quit_app"); }
    catch (e) { workspace.error = errorMessage(e); }
  }
  onMount(() => {
    void recentFiles.load().then(async () => {
      const last = recentFiles.paths[0];
      if (last && !workspace.pending && !workspace.documents.length) await workspace.openPath(last);
    }).catch(() => undefined).finally(() => (recentLoading = false));
    const unbind = bindProjectMenuActions({
      checkUpdates: () => void updater.check(),
      simulate: command => { if (!workspace.pending) { if (command === "driver") void calculator(); else editor?.handleSimulationAction(command); } },
      newFile: () => { if (!workspace.pending) newFileOpen = true; }, newProject: () => { void workspace.newProject(); },
      open: () => { void workspace.open(); }, save: () => saveFile(), saveAs: () => saveFile(true),
      saveWorkspace: () => { void workspace.save(); }, saveWorkspaceAs: () => { void workspace.save(true); }, saveAll: () => { void workspace.saveAll(); },
      closeFile: () => { const id = groups.selected(groups.focusedGroup); if (id !== null) void closeView(groups.focusedGroup, id); },
      saveNewVersion: () => action("versions"), exportDxf: () => action("export"), sendKicad: () => action("kicad"),
      importCad: () => action("import"), settings: () => action("settings"),
      openRecent: path => { void workspace.openPath(path); }, clearRecent: () => { void recentFiles.clear(); },
    });
    const unimports = bindDriverImports(() => editor?.driverCalculatorSnapshot() ?? null);
    const unclose = isTauriAvailable() ? getCurrentWindow().onCloseRequested(async event => { event.preventDefault(); await approveQuit(); }) : Promise.resolve(() => {});
    const unquit = isTauriAvailable() ? listen("app:request-quit", () => { void approveQuit(); }) : Promise.resolve(() => {});
    return () => { void updater.close(); void unbind.then(f => f()); void unimports.then(f => f()); void unclose.then(f => f()); void unquit.then(f => f()); };
  });
</script>

{#snippet group(side: EditorSide)}
  {@const ids = groups.tabs(side)}
  {@const source = workspace.documents.find(d => d.id === groups.selected(side))}
  <section aria-label={side === "left" ? "Left editor group" : "Right editor group"} class="relative flex min-h-0 min-w-0 flex-1 flex-col"
    onpointerdowncapture={() => focus(side)} onfocusincapture={() => focus(side)}
    ondragover={event => dragOver(event, side)} ondrop={drop}
    ondragleave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) dropTarget = null; }}>
    <FileTabs documents={ids.map(id => workspace.documents.find(d => d.id === id)!).filter(Boolean)} selected={groups.selected(side)} {side} focused={groups.focusedGroup === side} busy={workspace.pending}
      onSelect={id => select(side, id)} onClose={id => void closeView(side, id)} onVersions={(source, creating) => void openTabVersions(source, side, creating)}
      onRename={source => { renameTarget = source.projects; }} onReveal={source => void revealTabFile(source)} onNew={() => { focus(side); newFileOpen = true; }} onSplit={split}
      onDrag={(id, side) => { drag = { id, side }; }} onDragEnd={() => { drag = null; dropTarget = null; }} />
    {#if source}
      {#key source.id}
        <div id={`document-${side}-${source.id}`} role="tabpanel" aria-labelledby={`file-tab-${side}-${source.id}`} inert={workspace.busy} aria-busy={workspace.busy} class="flex min-h-0 flex-1 flex-col">
          <DocumentEditor session={source} view={groups.view(source, side)} active={!blocked} focused={groups.focusedGroup === side} inSplit={groups.splitOpen} toastOffset={documentToastOffset} onOpenDriverCalculator={() => void calculator()}
            bind:this={() => editors[side], value => { editors[side] = value; }} />
        </div>
      {/key}
    {/if}
    {#if drag && dropTarget && (dropTarget === side || !groups.splitOpen)}
      <div data-testid="editor-drop-preview" aria-hidden="true" class="pointer-events-none absolute top-10 bottom-0 z-50 rounded border-2 border-sky-400/70 bg-sky-400/20"
        style:left={!groups.splitOpen && dropTarget === "right" ? "50%" : "0"} style:right={!groups.splitOpen && dropTarget === "left" ? "50%" : "0"}></div>
    {/if}
  </section>
{/snippet}

<main class="flex h-dvh min-h-0 flex-col overflow-hidden bg-slate-900 text-slate-100">
  {#if workspace.documents.length}
    <EditorSplit state={groups}>
      {#snippet left()}{@render group("left")}{/snippet}
      {#snippet right()}{@render group("right")}{/snippet}
    </EditorSplit>
  {:else}
    <header class="flex min-h-10 shrink-0 border-b border-slate-700 bg-slate-950/60 pl-[95px]" data-tauri-drag-region><IconButton label="New coil file" onclick={() => newFileOpen = true} class="mx-1.5 self-center"><Plus size={16} aria-hidden="true" /></IconButton></header>
    <section class="mx-auto w-full max-w-2xl flex-1 overflow-y-auto px-6 py-14" aria-label="Project workspace">
      <h1 class="text-2xl font-semibold">{workspace.label}</h1>
      <p class="mt-2 max-w-lg text-sm leading-relaxed text-slate-400">Keep motor and sensor coils in one project, each with its own versions.</p>
      <div class="mt-5 flex gap-2.5">
        <Button variant="primary" disabled={workspace.pending} onclick={() => newFileOpen = true}>New coil file</Button>
        <Button disabled={workspace.pending} onclick={() => void workspace.open()}>Open…</Button>
      </div>
      <h2 class="mt-10 text-sm font-medium text-slate-300">Recent</h2>
      <div class="mt-2.5 overflow-hidden rounded-lg border border-slate-700/70 bg-slate-950/30">
        {#if recentLoading}<p class="px-4 py-5 text-xs text-slate-500">Loading…</p>
        {:else if !recentFiles.paths.length}<p class="px-4 py-5 text-xs text-slate-500">No recent files yet.</p>
        {:else}<ul class="divide-y divide-slate-800">{#each recentFiles.paths as path (path)}{@const badge = /\.pmsensor$/i.test(path) ? { letter: "S", tone: "border-sky-500/40 bg-sky-500/10 text-sky-300" } : /\.pmmotor$/i.test(path) ? { letter: "M", tone: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" } : { letter: "P", tone: "border-slate-600 bg-slate-800 text-slate-300" }}<li><button type="button" disabled={workspace.pending} onclick={() => void workspace.openPath(path)} class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-800/70 focus-visible:outline focus-visible:outline-emerald-400"><span aria-hidden="true" class={["inline-flex size-6 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-semibold", badge.tone]}>{badge.letter}</span><span class="min-w-0 flex-1"><span class="block truncate text-sm text-slate-200">{baseName(path)}</span><span class="mt-0.5 block truncate text-xs text-slate-500">{path}</span></span></button></li>{/each}</ul>{/if}
      </div>
    </section>
  {/if}
  {#if workspace.error}
    <div
      bind:offsetHeight={errorHeight}
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      aria-label="Workspace error"
      class="fixed bottom-14 right-4 z-[145] flex max-h-[calc(100dvh-8rem)] w-fit max-w-[min(28rem,calc(100vw-2rem))] items-start gap-3 overflow-y-auto rounded-lg border border-rose-500/60 bg-slate-900 px-4 py-3 text-sm text-rose-200 shadow-xl"
    >
      <p class="min-w-0 flex-1 break-words">{workspace.error}</p>
      <Button variant="link" onclick={() => (workspace.error = null)} class="shrink-0">Dismiss</Button>
    </div>
  {/if}
  {#if workspace.notice}
    {#key workspace.notice}
      <ProjectNotification message={workspace.notice} bottomOffset={workspaceNoticeOffset} bind:height={workspaceNoticeHeight} onDismiss={() => (workspace.notice = null)} />
    {/key}
  {/if}
  {#if newFileOpen}<NewFileDialog busy={workspace.pending} directories={workspace.directories} {openPaths} onCreate={(kind, source) => void create(kind, source)} onOpenFile={path => void openFromDialog(path)} onClose={() => newFileOpen = false} />{/if}
  {#if renameTarget}<ProjectLocationDialog projects={renameTarget} onClose={() => renameTarget = null} />{/if}
  {#if preferencesConfig}<PreferencesDialog config={preferencesConfig} disabled={workspace.pending} onClose={() => preferencesConfig = null} />{/if}
  <UpdateDialog state={updateState} onInstall={() => void updater.install()} onRetry={() => void updater.check()} onClose={() => void updater.close()} />
  <ModalDialog open={unsaved !== null} onClose={() => decide("cancel")} size="sm" zIndex={150} title="Save changes?" description={unsaved ? `Unsaved changes in ${unsaved.label}.` : undefined}>
    {#snippet footer()}
      <Button variant="danger" class="mr-auto" onclick={() => decide("discard")}>Discard</Button>
      <Button onclick={() => decide("cancel")}>Cancel</Button>
      <Button variant="primary" onclick={() => decide("save")}>Save</Button>
    {/snippet}
  </ModalDialog>
</main>

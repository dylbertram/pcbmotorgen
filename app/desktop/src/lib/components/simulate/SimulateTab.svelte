<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import { Tabs } from "bits-ui";
  import type { PowerRequirementsInput } from "../../move/powerRequirements";
  import { tick } from "svelte";
  import { ChevronDown, ChevronUp } from "@lucide/svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { BackplaneAnalysis, DriveBackplane, ForceSweepResult, CadGeometry } from "../../types";
  import { cadMappingProblems } from "../../cad/cadMapping";
  import { inferMissingCoilEnds } from "../../cad/cadTerminals";
  import MovePowerPanel from "./move/MovePowerPanel.svelte";
  import ForcePanel from "./ForcePanel.svelte";
  import DcCouplingPanel from "./DcCouplingPanel.svelte";
  import BackplaneResults from "./backplane/BackplaneResults.svelte";

  let { config, active, open, availableHeight, sweep,
    error, cadGeometry = null, backplaneAnalysis = null, driveBackplane = null,
    onSelectEnds, onUseInferredEnds, powerInput, autoSimulation = $bindable(true), loading = false, onRun, canRun = true,
    onOpenFieldSettings, onOpenSimulationView, onOpenDriverCheck, designName = "Untitled design", selected = $bindable("move") }: {
    selected?: "move" | "force" | "advanced";
    autoSimulation?: boolean;
    loading?: boolean;
    onRun?: () => void;
    canRun?: boolean;
    config: ConfigStore;
    active: boolean;
    open: boolean;
    availableHeight: number;
    sweep: ForceSweepResult | null;
    error: string | null;
    cadGeometry?: CadGeometry | null;
    backplaneAnalysis?: BackplaneAnalysis | null;
    driveBackplane?: DriveBackplane | null;
    onOpenDriverCheck?: () => void;
    onSelectEnds?: () => void;
    onUseInferredEnds?: () => void;
    powerInput: PowerRequirementsInput;
    onOpenFieldSettings?: () => void;
    onOpenSimulationView?: () => void;
    designName?: string;
  } = $props();

  const results = [
    { id: "move", label: "Move & power" },
    { id: "force", label: "Force" },
    { id: "advanced", label: "Advanced" },
  ];
  let requestedHeight = $state(320);
  let collapsed = $state(false);
  const minHeight = $derived(Math.min(160, Math.max(80, availableHeight * 0.4)));
  const maxHeight = $derived(Math.max(minHeight, availableHeight - 160));
  const panelHeight = $derived(Math.round(Math.min(maxHeight, Math.max(minHeight, requestedHeight))));
  const dockId = $props.id();
  let drag: { pointer: number; y: number; height: number } | null = null;
  const coilEnds = $derived(cadGeometry ? inferMissingCoilEnds(cadGeometry) : null);
  const mappingProblems = $derived(cadGeometry ? cadMappingProblems(cadGeometry, config.phases, config.min_trace_mm) : []);
  let dock = $state<HTMLElement | null>(null);
  const scrollOffsets: Record<string, number> = {};
  let restoringScroll = false;
  function rememberScroll(event: Event) {
    const panel = event.target;
    if (!open || collapsed || restoringScroll || !(panel instanceof HTMLElement) || !panel.clientHeight) return;
    const key = panel.dataset.dockPanel;
    const maximum = panel.scrollHeight - panel.clientHeight;
    // Pending results can temporarily remove the scrollable content. That
    // browser-generated clamp is not a request to forget the user's position.
    if (!key || maximum <= 0 || (maximum < (scrollOffsets[key] ?? 0) && panel.scrollTop >= maximum)) return;
    scrollOffsets[key] = panel.scrollTop;
  }
  $effect(() => {
    const node = dock, visible = open && !collapsed, tab = selected;
    if (!node || !visible) return;
    let cancelled = false;
    let cleanup = () => {};
    restoringScroll = true;
    void tick().then(() => {
      if (cancelled) return;
      const panel = node.querySelector<HTMLElement>(`[data-dock-panel="${tab}"]`);
      restoringScroll = false;
      if (!panel) return;
      const restore = () => {
        // Do not overwrite a fresh user scroll before its queued scroll event
        // has updated the memory. Restore only a lost positive offset at zero.
        if (cancelled || !(scrollOffsets[tab] > 0) || panel.scrollTop !== 0) return;
        restoringScroll = true;
        panel.scrollTop = scrollOffsets[tab];
        restoringScroll = false;
      };
      const observer = new ResizeObserver(restore);
      const observeChildren = () => {
        observer.disconnect();
        observer.observe(panel);
        for (const child of panel.children) observer.observe(child);
        restore();
      };
      const mutations = new MutationObserver(observeChildren);
      mutations.observe(panel, { childList: true });
      observeChildren();
      cleanup = () => { observer.disconnect(); mutations.disconnect(); };
    });
    return () => { cancelled = true; restoringScroll = false; cleanup(); };
  });

  function resize(value: number): void {
    collapsed = false;
    requestedHeight = Math.min(maxHeight, Math.max(minHeight, value));
  }
  function startResize(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, y: event.clientY, height: panelHeight };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  function moveResize(event: PointerEvent): void {
    if (drag?.pointer === event.pointerId) resize(drag.height + drag.y - event.clientY);
  }
  function endResize(event: PointerEvent): void {
    if (drag?.pointer !== event.pointerId) return;
    drag = null;
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  }
  function resizeByKey(event: KeyboardEvent): void {
    const values: Record<string, number> = { ArrowUp: panelHeight + 24, ArrowDown: panelHeight - 24, Home: minHeight, End: maxHeight };
    if (!(event.key in values)) return;
    event.preventDefault();
    resize(values[event.key]);
  }
  export function selectView(value: "move" | "force" | "advanced"): void {
    const changed = collapsed || selected !== value;
    selected = value;
    collapsed = false;
    if (changed) onOpenSimulationView?.();
  }
  let backplaneResults = $state<BackplaneResults | undefined>();
  const advancedActive = $derived(active && open && !collapsed && selected === "advanced");
  /** Opens Advanced at the backplane results, wherever it was scrolled to. */
  export async function showBackplane(): Promise<void> {
    delete scrollOffsets.advanced;
    selectView("advanced");
    await tick();
    backplaneResults?.show();
  }
</script>

<section bind:this={dock} id={dockId} aria-label="Simulation results" hidden={!open} onscrollcapture={rememberScroll}
  class="sim-dock relative min-h-0 shrink-0 border-t border-slate-700 bg-slate-900 {open ? 'flex flex-col' : 'hidden'}"
  style:height={collapsed ? "auto" : `${panelHeight}px`}>
  {#if !collapsed}
  <!-- WAI-ARIA window splitter: a focusable separator is an interactive range widget. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div role="separator" aria-label="Resize simulation panel" aria-orientation="horizontal" aria-controls={dockId}
    aria-valuemin={Math.round(minHeight)} aria-valuemax={Math.round(maxHeight)} aria-valuenow={panelHeight} aria-valuetext={`${panelHeight} pixels high`} tabindex="0"
    class="absolute inset-x-0 top-0 z-10 flex h-2 touch-none select-none items-center justify-center cursor-row-resize hover:bg-slate-800 focus-visible:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
    onpointerdown={startResize} onpointermove={moveResize} onpointerup={endResize} onpointercancel={endResize} onlostpointercapture={() => { drag = null; }} onkeydown={resizeByKey}>
    <span aria-hidden="true" class="pointer-events-none h-0.5 w-10 rounded-full bg-slate-600"></span>
  </div>
  {/if}
  <Tabs.Root value={collapsed ? "" : selected} onValueChange={(value) => { if (value === "move" || value === "force" || value === "advanced") { const changed = collapsed || selected !== value; selected = value; collapsed = false; if (changed) onOpenSimulationView?.(); } }} class="flex min-h-0 flex-1 flex-col">
    <div class={["sim-header shrink-0 border-slate-700", collapsed ? "h-9" : "border-b", !collapsed && selected !== "move" && "with-controls"]}>
      <Tabs.List aria-label="Simulation views" class={["sim-tabs flex min-w-0 items-stretch overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", collapsed ? "h-9" : "h-11"]}>
        {#each results as result (result.id)}
          <Tabs.Trigger value={result.id} onclick={() => { collapsed = false; }} class="relative flex h-full shrink-0 items-center justify-center whitespace-nowrap px-3 text-xs text-slate-400 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-transparent hover:text-slate-100 data-[state=active]:text-emerald-300 data-[state=active]:after:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"><span class="block leading-none">{result.label}</span></Tabs.Trigger>
        {/each}
      </Tabs.List>
      {#if !collapsed && selected !== "move"}
        <div class="sim-controls flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-700 px-3 py-1.5 text-xs text-slate-300" aria-label="Simulation run controls">
          <Button variant="primary" onclick={onRun} disabled={!active || !canRun || loading || !onRun}
           >{loading ? "Running…" : "Run simulations"}</Button>
          <Checkbox bind:checked={autoSimulation} label="Auto-run on edits" />
          <p role="status" class="min-w-0">{!canRun ? "Fix design or coil-end warnings to run." : loading ? "Calculating…" : sweep ? "Up to date." : "Run to calculate thrust."}
            {#if sweep && !powerInput.native}<span class="text-amber-300">Demo: sample forces.</span>{/if}
          </p>
        </div>
      {/if}
      <button type="button" aria-label={collapsed ? "Expand simulation panel" : "Collapse simulation panel"} aria-expanded={!collapsed} aria-controls={`${dockId}-content`} onclick={() => (collapsed = !collapsed)} class={["sim-collapse flex w-11 shrink-0 items-center justify-center text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400", collapsed ? "h-9" : "h-11"]}>
        {#if collapsed}<ChevronUp size={16} aria-hidden="true" />{:else}<ChevronDown size={16} aria-hidden="true" />{/if}
      </button>
    </div>
    <div id={`${dockId}-content`} hidden={collapsed} class="min-h-0 flex-1 flex-col {collapsed ? 'hidden' : 'flex'}">
    <Tabs.Content value="move" data-dock-panel="move" class="min-h-0 flex-1 overflow-auto px-3 py-2.5">
      {@render warnings()}
      <MovePowerPanel input={powerInput} {config} {designName} {onOpenFieldSettings} />
    </Tabs.Content>
    <Tabs.Content value="force" data-dock-panel="force" class="min-h-0 flex-1 overflow-auto px-3 py-2">
      {@render warnings()}
      <ForcePanel {config} {sweep} {onOpenDriverCheck} />
    </Tabs.Content>
    <Tabs.Content value="advanced" data-dock-panel="advanced" class="min-h-0 flex-1 overflow-auto px-3 py-2.5">
      {#if config.backplane}
        <div class="mb-4 border-b border-slate-700 pb-4">
          <BackplaneResults bind:this={backplaneResults} {config} analysis={backplaneAnalysis} drive={driveBackplane} {cadGeometry} active={advancedActive} />
        </div>
      {/if}
      <DcCouplingPanel {config} {cadGeometry} active={advancedActive} />
    </Tabs.Content>
    </div>
  </Tabs.Root>
</section>

{#snippet warnings()}
  {#if cadGeometry}
    {#if coilEnds && coilEnds.unresolved.length}
      <Notice level="error" class="mb-2.5">
        <p class="font-semibold">Coil ends could not be inferred</p>
        <p>Pick the driver and opposite ends for {coilEnds.unresolved.join(", ")}.</p>
        {#if onSelectEnds}<Button onclick={onSelectEnds} class="mt-2">Select coil ends</Button>{/if}
      </Notice>
    {:else if coilEnds && coilEnds.pending.length}
      <Notice level="warning" class="mb-2.5" ariaLabel="Inferred coil ends">
        <p class="font-semibold">Coil ends inferred</p>
        <p>Accept these ends or pick the driver end.</p>
        <div class="mt-2 flex gap-2">
          {#if onUseInferredEnds}<Button onclick={onUseInferredEnds}>Use inferred ends</Button>{/if}
          {#if onSelectEnds}<Button onclick={onSelectEnds}>Review</Button>{/if}
        </div>
      </Notice>
    {:else if mappingProblems.length}
      <Notice level="warning" urgent class="mb-2.5">
        <p>Fix imported geometry before running.</p>
        <ul>{#each mappingProblems as problem (problem)}<li>{problem}</li>{/each}</ul>
      </Notice>
    {/if}
  {/if}
  {#if error}<Notice level="error" class="mb-2.5">Simulation failed: {error}</Notice>{/if}
{/snippet}

<style>
  .sim-dock { container-type: inline-size; }
  .sim-header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: stretch; }
  .sim-header :global(.sim-tabs) { grid-column: 1; grid-row: 1; }
  .sim-collapse { grid-column: 2; grid-row: 1; }
  .sim-controls { grid-column: 1 / -1; grid-row: 2; }
  @container (min-width: 780px) {
    .sim-header.with-controls { grid-template-columns: auto minmax(0, 1fr) auto; }
    .sim-header.with-controls .sim-controls { grid-column: 2; grid-row: 1; justify-content: flex-end; border-top: 0; padding: 0 0.5rem; flex-wrap: nowrap; }
    .sim-header.with-controls .sim-collapse { grid-column: 3; }
  }
</style>

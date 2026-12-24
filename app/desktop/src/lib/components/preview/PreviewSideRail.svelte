<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  /** Overlay panels preserve the drawing size; CAD and motor previews differ in dismissal behavior. */
  import { fly } from "svelte/transition";
  import { onDestroy } from "svelte";
  import { Layers, X, Plug, CircuitBoard, Route, Magnet, Gauge, Waves } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { DESIGN_PANELS, isDesignPanel, isLeftPanel, type DesignPanelId, type PreviewPanelId } from "../../preview/previewPanels";
  import CoilTerminalPanel from "../winding/CoilTerminalPanel.svelte";
  import type { CoilTerminalTool } from "../../cad/coilTerminalTool.svelte";
  import PreviewVisibilityPanel from "./PreviewVisibilityPanel.svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import type { CadGeometry } from "../../types";
  import PreviewDriverSettings from "../simulate/PreviewDriverSettings.svelte";
  import HelpTag from "../ui/HelpTag.svelte";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";

  let { view, layers, coils = [], isCoilVisible, onToggleCoil, label,
    phases = [], showMotorControls = false, hasPolePitchData = false,
    hasBandWidthData = false, hasPoleRegionData = false, poleRegionPhases = [],
    geometry, selection, assignmentDisabled = false, terminalTool, onStartTerminals,
    terminalsDisabled = false, dismissOnOutsideClick = true, viewControlsInMenu = false, config, generated = false,
    onOpenDriverCalculator,
    designSettings, fieldSettings, onOpenFields, designOnly = false, drawingOnly = false, open = $bindable<PreviewPanelId | null>(null), active = true }: {
    fieldSettings?: Snippet | null;
    onOpenFields?: () => void;
    designOnly?: boolean;
    drawingOnly?: boolean;
    active?: boolean;
    designSettings?: Snippet<[DesignPanelId]>;
    open?: PreviewPanelId | null;
    /** Shared motor settings, supplied by the expanded coil preview. */
    config?: ConfigStore;
    generated?: boolean;
    onOpenDriverCalculator?: () => void;
    view: CoilPreviewViewState;
    layers: { idx: number }[];
    coils?: { name: string; colorIdx: number }[];
    isCoilVisible?: (name: string) => boolean;
    onToggleCoil?: (name: string) => void;
    /** Accessible name of the Layers panel. */
    label: string;
    phases?: { idx: number; name: string; colorIdx: number }[];
    showMotorControls?: boolean;
    /** Global display options live in the motor document's native View menu. */
    viewControlsInMenu?: boolean;
    hasPolePitchData?: boolean;
    hasBandWidthData?: boolean;
    hasPoleRegionData?: boolean;
    poleRegionPhases?: string[];
    geometry?: CadGeometry | null;
    selection?: CadSelectionTool;
    assignmentDisabled?: boolean;
    terminalTool?: CoilTerminalTool;
    onStartTerminals?: (coil?: string) => void;
    terminalsDisabled?: boolean;
    /**
     * Close the open panel when a pointer lands outside the rail. The CAD
     * import viewer dismisses this way; the coil preview keeps its panel open
     * so an outside click never surprises the user (kata qfdz).
     */
    dismissOnOutsideClick?: boolean;
  } = $props();

  const RAIL_BUTTON = "border border-transparent aria-expanded:border-emerald-500 aria-expanded:text-emerald-300";
  let railEl: HTMLDivElement | null = $state(null);
  const triggers = $state<Partial<Record<PreviewPanelId, HTMLButtonElement | null>>>({});
  const panelClass = $derived(`absolute bottom-0 top-0 z-30 flex w-60 flex-col overflow-hidden border-slate-700 bg-slate-900 text-slate-200 ${designOnly ? 'left-full max-w-[calc(100vw-8.25rem)] border-r shadow-[12px_0_20px_-8px_rgba(0,0,0,0.4)] [clip-path:inset(0_-32px_0_0)]' : 'right-full max-w-[calc(100vw-6rem)] border-l shadow-xl shadow-black/40'}`);
  const fieldsPanelClass = "absolute bottom-0 right-full top-0 z-30 flex w-64 max-w-[calc(100vw-6rem)] flex-col overflow-hidden border-l border-slate-700 bg-slate-900 text-slate-200 shadow-xl shadow-black/40";
  const designIcons = { stackup: Layers, routing: Route, magnets: Magnet, drive: Gauge };
  const activeDesignPanel = $derived(DESIGN_PANELS.find(({ id }) => id === open));
  onDestroy(() => { if (!drawingOnly) { terminalTool?.cancel(); view.setTerminalPanelOpen(false); } });
  // An outside request (the simulation dock's ends alert) sets
  // `view.terminalPanelOpen`; mirror it into the local panel state.
  $effect(() => {
    if (!drawingOnly && view.terminalPanelOpen && open !== "terminals") open = "terminals";
  });

  function toggle(panel: PreviewPanelId) {
    if (open === "terminals") terminalTool?.cancel();
    open = open === panel ? null : panel;
    view.setTerminalPanelOpen(open === "terminals");
    if (open === "terminals") view.chooseViewMode("top");
    if (open === "fields") onOpenFields?.();
  }
  function close() {
    const panel = open;
    open = null;
    view.setTerminalPanelOpen(false);
    if (panel === "terminals") terminalTool?.cancel();
    if (panel) triggers[panel]?.focus();
  }
  function handleKeydown(event: KeyboardEvent) {
    if (!active || !open || event.key !== "Escape") return;
    if (designOnly ? !isLeftPanel(open) : drawingOnly ? isLeftPanel(open) : isDesignPanel(open)) return;
    const target = event.target as Element | null;
    const modal = target?.closest('[aria-modal="true"]');
    // Portaled dialogs and menus own Escape before the underlying drawer.
    if (modal && !modal.contains(railEl)) return;
    if (target?.closest('[role="menu"], [role="listbox"]') && !railEl?.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  function handlePointerDown(event: PointerEvent) {
    if (!active || !open || open === "terminals" || !dismissOnOutsideClick) return;
    // Menus and popovers opened from the panel are portaled to the body, so they
    // are outside the rail. bits-ui tags those floating layers, and clicks in
    // them must not dismiss the panel.
    const path = event.composedPath();
    if (path.some((node) => node instanceof HTMLElement && node.hasAttribute("data-bits-floating-content-wrapper"))) return;
    if (!railEl?.contains(event.target as Node)) open = null;
  }
</script>

<svelte:window onkeydowncapture={handleKeydown} />
<svelte:document onpointerdown={handlePointerDown} />

<div bind:this={railEl} class="relative h-full w-11">
  <div role="toolbar" aria-label={designOnly ? "Design side tools" : "Preview side tools"} aria-orientation="vertical" class="flex h-full w-full flex-col items-center gap-2 overflow-y-auto {designOnly ? 'border-r' : 'border-l'} border-slate-700 bg-slate-900 py-2">
    {#if designSettings}
      {#each DESIGN_PANELS.filter(panel => showMotorControls || panel.id === "routing") as panel (panel.id)}
      {@const Icon = designIcons[panel.id]}
      <IconButton size="lg" class={RAIL_BUTTON} bind:ref={triggers[panel.id]} label={panel.label} aria-expanded={open === panel.id} onclick={() => toggle(panel.id)} title={panel.label}>
        <Icon size={16} aria-hidden="true" />
      </IconButton>
      {/each}
    {/if}
    {#if !designOnly}<IconButton size="lg" class={RAIL_BUTTON} bind:ref={triggers.layers} label="Layers" aria-expanded={open === "layers"} onclick={() => toggle("layers")} title="Show or hide phases and layers">
      <Layers size={16} aria-hidden="true" />
    </IconButton>
    {/if}
    {#if !designOnly && onOpenFields}
      <IconButton size="lg" class={RAIL_BUTTON} bind:ref={triggers.fields} label="Field and loss settings" aria-expanded={open === "fields"} onclick={() => toggle("fields")} title="Field and loss overlays (switches to 3D)"><Waves size={16} aria-hidden="true" /></IconButton>
    {/if}
    {#if !drawingOnly}
    {#if geometry && terminalTool && onStartTerminals}
      <IconButton size="lg" class={RAIL_BUTTON} bind:ref={triggers.terminals} label="Set coil terminals" aria-expanded={open === "terminals"} disabled={terminalsDisabled} onclick={() => toggle("terminals")} title="Pick each coil's driver end (switches to Top-down)">
        <Plug size={16} aria-hidden="true" />
      </IconButton>
    {/if}
    {#if config}
      <IconButton size="lg" class={RAIL_BUTTON} bind:ref={triggers.driver} label="Driver settings" aria-expanded={open === "driver"} onclick={() => toggle("driver")} title="Driver and external series inductance">
        <CircuitBoard size={16} aria-hidden="true" />
      </IconButton>
    {/if}
    {/if}
  </div>

  {#if activeDesignPanel && designSettings}
    <div role="dialog" aria-label={activeDesignPanel.label} aria-modal="false" class="absolute bottom-0 left-full top-0 z-30 flex w-[min(400px,max(260px,45cqw))] max-w-[calc(100cqw-8.25rem)] flex-col overflow-hidden border-r border-slate-700 bg-slate-900 text-slate-200 shadow-[12px_0_20px_-8px_rgba(0,0,0,0.4)] [clip-path:inset(0_-32px_0_0)]" transition:fly={{ x: -16, duration: 140 }}>
      <header class="flex shrink-0 items-center justify-between border-b border-slate-700 px-3 py-1.5">
        <div class="flex items-center"><h3 class="text-sm font-semibold">{activeDesignPanel.label}</h3>{#if activeDesignPanel.id === "stackup"}<HelpTag label="About the backplane model" tip="Fundamental-field model with saturation and eddy currents. Assumes infinite layers; excludes edge effects, hysteresis, and core losses." />{/if}</div>
        <IconButton label={`Close ${activeDesignPanel.label.toLowerCase()} panel`} onclick={close} class="-mr-1"><X size={16} aria-hidden="true" /></IconButton>
      </header>
      <div class="min-h-0 flex-1">{#key activeDesignPanel.id}{@render designSettings(activeDesignPanel.id)}{/key}</div>
    </div>
  {/if}

  {#if !drawingOnly}
  {#if open === "terminals" && geometry && terminalTool && onStartTerminals}
    <div role="dialog" aria-label="Coil terminals" aria-modal="false" class={`${panelClass} ${showMotorControls ? 'max-lg:bottom-[min(11rem,35%)]' : ''}`} transition:fly={{ x: designOnly ? -16 : 16, duration: 140 }}>
      <header class="flex shrink-0 items-center justify-between border-b border-slate-700 px-3 py-1.5">
        <h3 class="text-sm font-semibold">Coil ends</h3>
        <IconButton label="Close terminals panel" onclick={close} class="-mr-1"><X size={16} aria-hidden="true" /></IconButton>
      </header>
      <div class="min-h-0 overflow-y-auto overscroll-contain p-3">
        <CoilTerminalPanel tool={terminalTool} {geometry} declaredConnection={generated ? config?.generatorConnection : null} connectionLocked={generated && !!config?.generatorEndType}
          connectionParam={generated && !config?.generatorEndType ? config?.routing_param_defs.find((def) => def.key === "connection") : undefined}
          connectionValue={config?.routing_params.connection} onConnectionParamChange={generated && config ? (value) => config?.setRoutingParam("connection", value) : undefined}
          onStart={(coil) => { selection?.setMode("pan"); onStartTerminals(coil); }} disabled={terminalsDisabled} />
      </div>
    </div>
  {/if}

  {#if open === "driver" && config}
    <div role="dialog" aria-label="Preview driver settings" aria-modal="false" class={`${panelClass} ${showMotorControls ? 'max-lg:bottom-14' : ''}`} transition:fly={{ x: designOnly ? -16 : 16, duration: 140 }}>
      <header class="flex shrink-0 items-center justify-between border-b border-slate-700 px-3 py-1.5">
        <h3 class="text-sm font-semibold">Driver</h3>
        <IconButton label="Close driver panel" onclick={close} class="-mr-1"><X size={16} aria-hidden="true" /></IconButton>
      </header>
      <div class="min-h-0 overflow-y-auto overscroll-contain p-3">
        <PreviewDriverSettings {config} {onOpenDriverCalculator} />
      </div>
    </div>
  {/if}

  {/if}
  {#if !designOnly}
  {#if onOpenFields}
    <!-- Keep the controls mounted while the drawer is closed. Closing a drawer
         must not discard an audited field or restart its owned worker. -->
    <div role="dialog" aria-label="Field and loss settings" aria-modal="false" hidden={open !== "fields"} inert={open !== "fields"}
      class={`${fieldsPanelClass} ${open !== 'fields' ? 'hidden' : ''} ${showMotorControls ? 'max-lg:bottom-14' : ''}`}>
      <header class="flex shrink-0 items-center justify-between border-b border-slate-700 px-3 py-1.5">
        <h3 class="text-sm font-semibold">Fields &amp; losses</h3>
        <IconButton label="Close field and loss settings panel" onclick={close} class="-mr-1"><X size={16} aria-hidden="true" /></IconButton>
      </header>
      <div class="min-h-0 overflow-y-auto overscroll-contain">
        {#if fieldSettings}{@render fieldSettings()}{:else}<p role="status" class="p-3 text-xs text-slate-400">Loading field controls…</p>{/if}
      </div>
    </div>
  {/if}
  {#if open === "layers"}
    <div role="dialog" aria-label={label} aria-modal="false" class={`${panelClass} ${showMotorControls ? 'max-lg:bottom-14' : ''}`} transition:fly={{ x: 16, duration: 140 }}>
      <header class="flex shrink-0 items-center justify-between border-b border-slate-700 px-3 py-1.5">
        <h3 class="text-sm font-semibold">Layers</h3>
        <IconButton label="Close layers panel" onclick={close} class="-mr-1">
          <X size={16} aria-hidden="true" />
        </IconButton>
      </header>
      <div class="min-h-0 overflow-y-auto overscroll-contain p-3">
        <PreviewVisibilityPanel {view} uniqueLayers={layers} uniquePhases={phases} {coils} {isCoilVisible} {onToggleCoil}
          {showMotorControls} {viewControlsInMenu} {hasPolePitchData} {hasBandWidthData} {hasPoleRegionData} {poleRegionPhases} {geometry} {selection} {assignmentDisabled} />
      </div>
    </div>
  {/if}

  {/if}
</div>

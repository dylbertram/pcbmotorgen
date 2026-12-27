<!--
  Shared embedded and expanded motor workspace. The frame, toolbar, overlays, terminal
  controls, and Layers popover are shared with CAD import. CoilPreview owns
  the canvas renderer, camera, measure state, and presentation state so the
  inline and expanded previews stay synchronized.

  Custom document and backdrop scroll locks remain authoritative. Bits UI's
  delayed body-style restoration conflicts with these locks, so its built-in
  preventScroll stays disabled. Escape first cancels an active edit command.
-->
<script lang="ts">
  import IconButton from "../ui/IconButton.svelte";
  import Segmented from "../ui/Segmented.svelte";
  import { X } from "@lucide/svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { MotionStore } from "../../stores/motion.svelte";
  import { Dialog, DropdownMenu } from "bits-ui";
  import { onDestroy, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { Snippet } from "svelte";
  import { isLeftPanel, sideDrawerWidth, type DesignPanelId, type PreviewPanelId } from "../../preview/previewPanels";
  import type { CadGeometry } from "../../types";
  import type { WorldTransform } from "../../geometry/viewport";
  import type { CoilTerminalTool } from "../../cad/coilTerminalTool.svelte";
  import CoilTerminalOverlay from "../winding/CoilTerminalOverlay.svelte";
  import PreviewLayerSlider from "./PreviewLayerSlider.svelte";
  import type { PreviewGestures } from "../../preview/previewGestures.svelte";
  import type { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import { lockDialogScroll } from "../../utils/pageScrollLock";
  import PreviewZoomControls from "./PreviewZoomControls.svelte";
  import ViewportViewControls from "./ViewportViewControls.svelte";
  import NativeViewMenuBridge from "./NativeViewMenuBridge.svelte";
  import GeometryEditingToolbar from "../cad/GeometryEditingToolbar.svelte";
  import GeometryEditingOverlay from "../cad/GeometryEditingOverlay.svelte";
  import PreviewFrame from "./PreviewFrame.svelte";
  import PreviewMeasureOverlay from "../measure/PreviewMeasureOverlay.svelte";
  import PreviewSideRail from "./PreviewSideRail.svelte";
  import CoilPreviewIsoView from "./CoilPreviewIsoView.svelte";
  import MoverPositionControls from "./MoverPositionControls.svelte";
  import { PREVIEW_H, PREVIEW_W } from "../../preview/previewStyle";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import HoldingForceChart from "./HoldingForceChart.svelte";
  import PreviewStatus from "./PreviewStatus.svelte";
  import type { VisualizationInput } from "../../types/simulationVisualization";
  import { SpatialMeasure } from "../../measure/spatialMeasure.svelte";
  import ZoomWindowOverlay from "./ZoomWindowOverlay.svelte";
  import type { SensorScene } from "../../sensor/sensorCadPreview";
  import type { AxisCamera } from "../../visualization/viewCube";
  import { ViewCubeBridge } from "../../visualization/viewCubeBridge.svelte";

  let {
    expanded = $bindable(false),
    embedded = false,
    sensor,
    sensorError,
    overlay,
    active = true,
    focused = true,
    simulation = null,
    onOpenDriverCalculator,
    designSettings,
    statusContent,
    sidePanel = $bindable<PreviewPanelId | null>(null),
    height = PREVIEW_H,
    config,
    motion,
    view,
    gestures,
    measure,
    visibleCopperKeys = null,
    onRenderStatus,
    onSimplify,
    onUndoSimplify,
    simplifyNotice = "",
    terminalTool,
    onStartTerminals,
    importedGeometry = null,
    terminalGeometry = null,
    onGeometryChange,
    onStartSegmentEditing,
    worldTransform,
    isTerminalVisible,
    stats,
    uniquePhases,
    uniqueLayers,
    hasPolePitchData,
    hasBandWidthData,
    hasPoleRegionData,
    poleRegionPhases,
    modalFrameRef = $bindable(),
    modalCanvasRef = $bindable(),
    toolbarHeight = $bindable(41),
    viewCubeHeight = $bindable(114),
    viewCubeWidth = $bindable(88),
  }: {
    /** Dialog open state, bound to the parent's `expanded` rune. */
    expanded?: boolean;
    embedded?: boolean;
    sensor?: SensorScene | null;
    sensorError?: string | null;
    overlay?: Snippet;
    active?: boolean;
    focused?: boolean;
    simulation?: VisualizationInput | null;
    onOpenDriverCalculator?: () => void;
    designSettings?: Snippet<[DesignPanelId]>;
    statusContent?: Snippet;
    sidePanel?: PreviewPanelId | null;
    height?: number;
    config: ConfigStore;
    motion: MotionStore;
    view: CoilPreviewViewState;
    gestures: PreviewGestures;
    measure: PreviewMeasure;
    visibleCopperKeys?: Set<string> | null;
    onRenderStatus?: (available:boolean)=>void;
    onSimplify?: () => void;
    onUndoSimplify?: () => void;
    simplifyNotice?: string;
    terminalTool?: CoilTerminalTool;
    onStartTerminals?: (coil?: string) => void;
    importedGeometry?: CadGeometry | null;
    terminalGeometry?: CadGeometry | null;
    onGeometryChange?: (geometry: CadGeometry) => void;
    onStartSegmentEditing?: () => Promise<boolean>;
    worldTransform: WorldTransform;
    isTerminalVisible: (coil: string, layer: number) => boolean;
    /** Header stat line ("N phases · N layers · N coil groups"), precomputed. */
    stats: string;
    uniquePhases: { idx: number; name: string; colorIdx: number }[];
    uniqueLayers: { idx: number }[];
    hasPolePitchData: boolean;
    hasBandWidthData: boolean;
    hasPoleRegionData: boolean;
    poleRegionPhases: string[];
    /** Expanded frame + canvas pair, driven by the parent's draw machinery. */
    modalFrameRef?: HTMLDivElement;
    modalCanvasRef?: HTMLCanvasElement;
    /** Measured top toolbar & view-cube dimensions, used by the top-down default fit. */
    toolbarHeight?: number;
    viewCubeHeight?: number;
    viewCubeWidth?: number;
  } = $props();

  // Keep the virtual width shared with the inline card; height follows the
  // modal's aspect ratio so canvas, overlays and gestures stay aligned.
  const W = PREVIEW_W;
  const H = $derived(height);
  const selection = new CadSelectionTool({ getGeometry: () => importedGeometry, onChange: (geometry) => onGeometryChange?.(geometry) });
  const measure3d = new SpatialMeasure();
  let fieldSettings = $state<Snippet | null>(null);
  function setFieldSettings(next: Snippet | null) { fieldSettings = next; }
  function openFields() {
    if (view.viewMode === "top") view.chooseViewMode("iso");
  }
  $effect(() => { void terminalGeometry; untrack(() => measure3d.clear()); });
  function toggleZoomWindow() {
    measure.mode = false; measure3d.mode = false; terminalTool?.cancel(); selection.setMode("pan");
    view.zoomWindow = !view.zoomWindow;
  }
  function resetView() {
    view.zoomWindow = false;
    if (view.viewMode === "top") gestures.resetView();
    else view.cameraReset++;
  }
  function fitExtents() {
    view.zoomWindow = false;
    if (view.viewMode === "top") gestures.resetView();
    else view.cameraFit++;
  }
  function zoomCamera(factor: number) {
    view.cameraCommand = { id: view.cameraCommand.id + 1, zoom: factor };
  }
  function activateSelection() { terminalTool?.cancel(); measure.mode = false; view.oneSection = false; }
  onDestroy(() => terminalTool?.cancel());

  let backdropRef: HTMLDivElement | null = $state(null);
  let modalPanelRef: HTMLDivElement | null = $state(null);
  let viewDockHeight = $state(0);
  let cameraSnapshot = $state<AxisCamera | null>(null);
  const viewCubeBridge = new ViewCubeBridge();
  let orbitCommand = $state({ id: 0, dTheta: 0, dPhi: 0 });
  function orbitCamera(dTheta: number, dPhi: number) {
    orbitCommand = { id: orbitCommand.id + 1, dTheta, dPhi };
  }
  let terminalPanelOpen = $derived(view.terminalPanelOpen);
  const wideViewport = new MediaQuery("(min-width: 1024px)");
  const positionBarVisible = $derived(wideViewport.current || !sidePanel || terminalPanelOpen);
  const canShowWaveform = $derived(!sensor && positionBarVisible && view.positionBarMode === "position");
  let frameWidth = $state(PREVIEW_W);
  let frameHeight = $state(PREVIEW_H);
  const dockWidth = $derived(sidePanel && !isLeftPanel(sidePanel) ? sideDrawerWidth(sidePanel, frameWidth) : 0);
  const leftDockWidth = $derived(designSettings ? 44 + (isLeftPanel(sidePanel) ? sideDrawerWidth(sidePanel, frameWidth) : 0) : 0);
  const drawingWidth = $derived(frameWidth - leftDockWidth - dockWidth - 44);
  const drawingHeight = $derived(Math.max(0, frameHeight - toolbarHeight));
  const shortCubeRow = $derived(drawingHeight > 0 && drawingHeight < 156);
  const compactCube = $derived(drawingWidth < 340 || (drawingHeight > 0 && drawingHeight < 200));
  const showViewCube = $derived(!sensor || drawingWidth >= 88);
  const positionBarRaised = $derived(!(wideViewport.current && drawingWidth >= 650));
  // In short narrow panes (e.g. 900x600 split view with the bottom dock open),
  // reserve the view cube's right-hand column so the position bar never covers the cube or 3D button.
  const cubeColumnReserve = $derived.by(() => {
    if (!showViewCube || drawingHeight <= 0 || drawingHeight >= (positionBarRaised ? 280 : 230)) return 0;
    const cubeW = viewCubeWidth > 0 ? viewCubeWidth : (shortCubeRow ? 104 : compactCube ? 72 : 88);
    const reserve = cubeW + 16;
    return drawingWidth - 16 - reserve >= 180 ? reserve : 0;
  });
  const narrowShortPositionBar = $derived(cubeColumnReserve > 0 && drawingWidth < 520);

  $effect(() => {
    void toolbarHeight;
    void dockWidth;
    void leftDockWidth;
    void frameWidth;
    void frameHeight;
    void compactCube;
    void shortCubeRow;
    void view.viewMode;
    viewCubeBridge.requestRender();
  });

  $effect(() => {
    if (expanded && !embedded && backdropRef) {
      return lockDialogScroll(backdropRef, modalPanelRef);
    }
  });
</script>

{#if embedded || expanded}
  <NativeViewMenuBridge {view} active={active && focused} {hasPolePitchData} {hasBandWidthData} {hasPoleRegionData} {canShowWaveform} onePeriod={!sensor} onFitExtents={fitExtents} onToggleZoomWindow={toggleZoomWindow} />
{/if}

{#if embedded}
  <section aria-label="Coil design workspace" inert={!active} aria-hidden={!active || undefined} class="flex h-full min-h-0 flex-col overflow-hidden bg-slate-900">
    {@render workspace()}
  </section>
{:else}
<Dialog.Root bind:open={expanded}>
  <Dialog.Portal>
    <Dialog.Overlay
      bind:ref={backdropRef}
      class="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm"
    />
    <Dialog.Content
      bind:ref={modalPanelRef}
      inert={!active}
      aria-hidden={!active || undefined}
      preventScroll={false}
      onEscapeKeydown={(event) => { if (view.zoomWindow) { event.preventDefault(); view.zoomWindow = false; } else if (terminalTool?.active) { event.preventDefault(); terminalTool.cancel(); } else if (selection.selected.length || selection.anchor) { event.preventDefault(); selection.clear(); } }}
      aria-label={sensor ? "Induction sensor preview" : "Coil preview (expanded)"}
      class="fixed inset-x-6 bottom-6 top-12 z-50 flex flex-col overflow-hidden overscroll-contain rounded-lg border border-slate-700 bg-transparent shadow-2xl"
    >
      <!-- Header row -->
      <header class="z-30 flex shrink-0 items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-3 py-2">
        <Dialog.Title level={3} class="text-sm font-semibold text-slate-200">
          {sensor ? "Induction sensor preview" : "Coil preview"}
        </Dialog.Title>
        <div class="flex items-center gap-3 flex-wrap">
          <span class="hidden text-xs text-slate-400 sm:inline">
            {stats}
          </span>
          <Dialog.Close
            class="px-2 py-0.5 text-xs rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-emerald-300 hover:border-emerald-600 transition-colors"
            aria-label="Close coil preview"
            ><X size={16} aria-hidden="true" /></Dialog.Close
          >
        </div>
      </header>

      {@render workspace()}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
{/if}

{#snippet workspace()}

      <!-- Workspace: the drawing fills it and every dock sits flush inside it,
           so the toolbar meets the header and the rail has no top or bottom gap. -->
      <div class="relative min-h-0 flex-1 [container-type:inline-size]">
        <!-- Modal frame div owns the ARIA label (the canvas is the paint
             target; data-* attributes carry the introspection counters,
             mirroring the inline pair). All gestures delegate to the same
             utility instance. -->
        <div class="absolute inset-0">
          <PreviewFrame bind:frame={modalFrameRef} bind:width={frameWidth} bind:height={frameHeight} {gestures} {measure} navigationEnabled={view.viewMode === "top"} interactive={view.viewMode === "top" && (terminalTool?.active ?? false)}
            label={embedded ? "Coil preview" : "Coil preview (expanded)"}>
            <!-- Controls reserve overlay space, never a full-width drawing gap. -->
            {#if !sensorError || sensor?.geometry}
            <div class="absolute bottom-0" style:--coil-overlay-inset={`${view.viewMode === "top" ? 0 : Math.max(viewDockHeight + 12, view.positionBarHeight + (frameWidth < 1024 ? 64 : 12))}px`}
              style:--coil-cube-inset={`${viewCubeHeight + 16}px`}
              style:top={`${view.viewMode === "top" ? 0 : toolbarHeight}px`}
              style:left={`${view.viewMode === "top" ? 0 : leftDockWidth}px`} style:right={`${view.viewMode === "top" ? 0 : dockWidth + 44}px`}>
              <CoilPreviewIsoView geometry={sensor ? sensor.geometry : terminalGeometry ?? importedGeometry}
                pcbThicknessMm={sensor?.thickness ?? config.pcb_thickness_mm} pcbStackup={sensor ? null : config.pcb_stackup_mm}
                copperThicknessMm={sensor ? undefined : { outer: config.drive.outer_copper_oz * .035, inner: config.drive.inner_copper_oz * .035 }}
                netSizesMm={sensor?.sizes}
                viaSizeMm={sensor ? sensor.sizes.values().next().value : {diameter:config.min_via_drill_mm + 2 * config.min_via_annular_ring_mm,drill:config.min_via_drill_mm,plating:config.drive.via_plating_m * 1000}} {view} {visibleCopperKeys} {onRenderStatus}
                onFieldSettings={setFieldSettings} onCameraSnapshot={(snapshot) => { cameraSnapshot = snapshot; }} {orbitCommand} viewCube={viewCubeBridge}
                topCamera={{transform:worldTransform,panX:gestures.panX,panY:gestures.panY,width:W,height:H}} isVisible={isTerminalVisible} showTerminals={view.viewMode !== "top"} {simulation} measure={view.viewMode === "top" ? null : measure3d} />
            </div>
            {/if}
            {#if !overlay}
              <canvas bind:this={modalCanvasRef} data-testid="coil-annotations" class={["pointer-events-none absolute inset-0 block h-full w-full", view.viewMode !== "top" && "hidden"]}></canvas>
            {/if}
            {#if view.viewMode === "top"}
            {#if overlay}
              {@render overlay()}
            {/if}
            {#if importedGeometry}
              <GeometryEditingOverlay geometry={importedGeometry} {selection} {terminalTool} renderTerminals={!terminalGeometry} showTerminals={view.showTerminals} markerLeftInset={leftDockWidth} markerRightInset={dockWidth + 44} transform={worldTransform} panX={gestures.panX} panY={gestures.panY} width={W} height={H} worldScale={1e-3} isVisible={isTerminalVisible} disabled={!onGeometryChange || measure.mode || view.oneSection} />
            {/if}
            {#if terminalGeometry}
              <CoilTerminalOverlay geometry={terminalGeometry} tool={terminalTool} transform={worldTransform} panX={gestures.panX} panY={gestures.panY} width={W} height={H} worldScale={1e-3} isVisible={isTerminalVisible} showMarkers={view.showTerminals} leftInset={leftDockWidth} rightInset={dockWidth + 44} />
            {/if}
             <PreviewMeasureOverlay {measure} transform={worldTransform} panX={gestures.panX} panY={gestures.panY} width={W} height={H} />
             {#if view.zoomWindow}
               <ZoomWindowOverlay onCancel={() => view.zoomWindow = false} onFit={(a, b) => {
                 gestures.zoomWindow({ x: a[0] * W, y: a[1] * H }, { x: b[0] * W, y: b[1] * H },
                   { x: leftDockWidth * W / frameWidth, y: toolbarHeight * W / frameWidth, width: Math.max(1, frameWidth - leftDockWidth - dockWidth - 44) * W / frameWidth, height: Math.max(1, H - toolbarHeight * W / frameWidth - 60) });
                 view.zoomWindow = false;
               }} />
             {/if}
            {/if}
          </PreviewFrame>
        </div>

        <!-- The toolbar spans the workspace top, flush under the header and
             backed so the buttons stay legible over the drawing. -->
        <div class="absolute inset-x-0 top-0 z-20" bind:clientHeight={toolbarHeight}>
          <GeometryEditingToolbar label="Coil preview tools" geometry={onGeometryChange ? importedGeometry : null}
            {statusContent}
            {selection} {measure} {terminalTool} {onSimplify} {onUndoSimplify} {simplifyNotice} borderless
            spatialMeasure={view.viewMode !== "top" ? measure3d : null}
            zoomWindow={view.zoomWindow} onToggleZoomWindow={toggleZoomWindow}
            disabled={!active}
            onActivateSelection={activateSelection} onPrepareGeometry={onStartSegmentEditing} />
          {#if sensorError}
            <div role="alert" class="border-b border-rose-500/40 bg-slate-900 px-3 py-2 text-xs text-rose-300">{sensorError}</div>
          {/if}
        </div>

        <!-- Interactive XYZ view cube floats at top-right inside the drawing, clear of side rails and open drawers. -->
        {#if showViewCube}
        <div class="pointer-events-none absolute z-20 flex justify-end" style:top={`${toolbarHeight + (shortCubeRow ? 4 : 8)}px`}
          style:right={`${Math.min(dockWidth + 52, Math.max(52, frameWidth - (shortCubeRow ? 58 : compactCube ? 72 : 88) - 8))}px`}>
          <div bind:clientWidth={viewCubeWidth} bind:clientHeight={viewCubeHeight}>
            <ViewportViewControls {view} camera={cameraSnapshot} compact={compactCube} layout={shortCubeRow ? "row" : "column"} onOrbit={orbitCamera} viewCube={viewCubeBridge} />
          </div>
        </div>
        {/if}

        {#if designSettings}
          <div class="absolute bottom-0 left-0 z-20 w-11" style:top={`${toolbarHeight}px`}>
            <PreviewSideRail designOnly {designSettings} {onOpenDriverCalculator} bind:open={sidePanel} active={active && focused} {view} config={sensor ? undefined : config}
              {terminalTool} {onStartTerminals} generated={!importedGeometry} terminalsDisabled={!onGeometryChange}
              geometry={terminalGeometry ?? importedGeometry} selection={importedGeometry ? selection : undefined}
              showMotorControls={!sensor} layers={[]} label="Design settings" dismissOnOutsideClick={false} />
          </div>
        {/if}

        <!-- Right rail: hangs from the bottom of the top toolbar down to the
              status bar, so the Layers panel pulls out under it. -->
        <div class="absolute bottom-0 right-0 z-20 w-11" style:top={`${toolbarHeight}px`}>
              <PreviewSideRail viewControlsInMenu drawingOnly={!!designSettings} fieldSettings={sensor ? null : fieldSettings} {onOpenDriverCalculator} onOpenFields={sensor ? undefined : openFields} generated={!importedGeometry} {config} {view} bind:open={sidePanel} active={active && focused} layers={importedGeometry ? importedGeometry.layer_z_mm.map((_, idx) => ({ idx })) : uniqueLayers} phases={importedGeometry || sensor ? [] : uniquePhases}
             {terminalTool} {onStartTerminals} terminalsDisabled={!onGeometryChange}
           geometry={terminalGeometry ?? importedGeometry} selection={importedGeometry ? selection : undefined} assignmentDisabled={view.viewMode !== "top" || !importedGeometry || !onGeometryChange || measure.mode || !!terminalTool?.active || view.oneSection}
          coils={importedGeometry || sensor ? uniquePhases : []}
          isCoilVisible={(name) => view.isPhaseVisible(uniquePhases.find((phase) => phase.name === name)?.idx ?? -1)}
          onToggleCoil={(name) => { const phase = uniquePhases.find((phase) => phase.name === name); if (phase) view.phaseVisibility[phase.idx] = !view.isPhaseVisible(phase.idx); }} showMotorControls={!sensor}
            label="Coil preview layers" {hasPolePitchData} {hasBandWidthData} {hasPoleRegionData} {poleRegionPhases} dismissOnOutsideClick={false} />
        </div>

        <!-- Bare zoom buttons: no background, with the same 12px gap on the
             right as the position box has at the bottom. -->
         <div class="viewport-view-dock absolute bottom-3 z-40 flex max-w-[calc(100%-7rem)] flex-col items-end gap-2" bind:clientHeight={viewDockHeight} style:right={`calc(${dockWidth}px + 3.5rem)`}>
          <div class="viewport-zoom {sensor ? drawingWidth < 215 ? 'hidden' : '' : sidePanel ? 'max-sm:hidden' : ''}" style:--panel-offset={`${dockWidth}px`}>
          <PreviewZoomControls
            zoomLabel={view.viewMode === "top" ? gestures.zoomLabel : String(Math.round(view.spatialZoom * 1000) / 1000)}
            zoomInDisabled={view.viewMode === "top" && gestures.zoomInDisabled}
            zoomOutDisabled={view.viewMode === "top" && gestures.zoomOutDisabled}
            onZoomIn={() => view.viewMode === "top" ? gestures.zoomIn() : zoomCamera(1.25)}
            onZoomOut={() => view.viewMode === "top" ? gestures.zoomOut() : zoomCamera(.8)}
            onResetZoom={() => view.viewMode === "top" ? gestures.zoomReset() : zoomCamera(1 / view.spatialZoom)}
            onResetView={resetView}
            onToggleZoomWindow={toggleZoomWindow}
            zoomWindow={view.zoomWindow}
          />
          </div>
         </div>

        <!-- Position controls share the MotionStore with the inline preview.
             The phase-waveform popover is anchored above this box. -->
        <div bind:clientHeight={view.positionBarHeight}
          class={["position-bar absolute z-20 w-[min(480px,calc(100%-4rem))] flex-col gap-2", narrowShortPositionBar ? "bottom-14" : "bottom-16", drawingWidth >= 650 && "lg:bottom-3", (sensor ? drawingWidth >= 255 : positionBarVisible) ? "flex" : "hidden", { "terminal-position-bar": terminalPanelOpen }]}
          style:left={`${leftDockWidth + 8}px`} style:max-width={`calc(100% - ${leftDockWidth + dockWidth + 60 + cubeColumnReserve}px)`}>
          {#if canShowWaveform && view.showWaveform}
            <div role="dialog" aria-label="Phase waveform" class="relative bg-slate-900/95">
              <IconButton label="Close phase waveform" class="absolute right-1 top-1 z-10" onclick={() => { view.showWaveform = false; }}><X size={16} aria-hidden="true" /></IconButton>
              <HoldingForceChart {config} {motion} />
            </div>
          {/if}
          <div class={["flex flex-wrap items-center rounded-md border border-slate-700 bg-slate-900/95", narrowShortPositionBar ? "gap-x-2 gap-y-1 p-1.5" : "gap-x-2.5 gap-y-1.5 p-2"]}>
            {#if !sensor}
            <Segmented label="Position bar mode" class="shrink-0" value={view.positionBarMode} onChange={(mode) => (view.positionBarMode = mode)}
              options={[{ value: "position", label: "Position", ariaLabel: "Position slider" }, { value: "layers", label: "Layers", ariaLabel: "Layers slider" }]} />
            {/if}
          {#if sensor || view.positionBarMode === "layers"}
              <PreviewLayerSlider {view} layers={importedGeometry ? importedGeometry.layer_z_mm.map((_, idx) => ({ idx })) : uniqueLayers} onSelect={(layer) => { if (layer !== null && terminalTool?.active) terminalTool.chooseLayer(layer); view.phaseVisibility = []; }} />
          {:else}
            <MoverPositionControls {motion} />
          {/if}
          </div>
        </div>
      </div>

      {#if !embedded && !sensor}
      <PreviewStatus {config} {motion} {stats} showSummary={false}>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger class="shrink-0 rounded border border-slate-700 px-2 py-1 text-xs hover:text-emerald-300" aria-label="Display state">Display ▾</DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content preventScroll={false} class="z-[150] rounded border border-slate-700 bg-slate-900 p-1 text-xs text-slate-200" side="top" sideOffset={8}>
            <DropdownMenu.CheckboxItem
              bind:checked={() => canShowWaveform && view.showWaveform, (checked) => { view.showWaveform = checked; }}
              disabled={!canShowWaveform}
              class="cursor-default rounded px-3 py-2 outline-none data-[highlighted]:bg-slate-800 data-[disabled]:opacity-50">{canShowWaveform && view.showWaveform ? "✓ " : ""}Phase waveform</DropdownMenu.CheckboxItem>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>
      </PreviewStatus>
      {/if}

{/snippet}

<style>
  @media (max-width: 1023px) {
    .viewport-view-dock { right: 3.5rem !important; }
    .viewport-zoom { transform: translateX(calc(-1 * var(--panel-offset))); }
    .terminal-position-bar {
      left: 3.25rem !important;
      max-width: calc(100% - 6.5rem) !important;
    }
  }
</style>

<!-- Composes the coil workspace and expanded viewer from shared preview tools. -->
<script lang="ts">
  import { fitClearingChrome } from "../../geometry/viewportInset";
  import IconButton from "../ui/IconButton.svelte";
  import { confirm } from "@tauri-apps/plugin-dialog";
  import { untrack } from "svelte";
  import type { Snippet } from "svelte";
  import { isLeftPanel, sideDrawerWidth, type DesignPanelId, type PreviewPanelId } from "../../preview/previewPanels";
  import type { PreviewCamera } from "../../preview/previewCamera.svelte";
  import { editableCoilGeometry } from "../../ipc/dxf";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { MotionStore } from "../../stores/motion.svelte";
  import type { CadGeometry, CoilPathDto } from "../../types";
  import { CadSimplifyTool } from "../../cad/cadSimplifyTool.svelte";
  import { CoilTerminalTool } from "../../cad/coilTerminalTool.svelte";
  import { withAutomaticCadTerminals } from "../../cad/cadTerminals";
  import { generatedTerminalGeometry } from "../../routing/generatedTerminalGeometry";
  import {
    computePreviewGeometry,
    computePreviewSummary,
    computeMagnets,
    computeUniqueLayers,
    computeUniquePhases,
    computeOverlayFitBounds,
    computeMoverStripBounds,
    type PreviewConfigLike,
  } from "../../preview/previewGeometry";
  import { stripBoundsDomainMm } from "../../geometry/moverBounds";
  import { bandRowInOnePeriod, computeBandWidthRows } from "../../preview/bandWidth";
  import { computeVisibleSegments, computeVisibleArcs } from "../../preview/oneSection";
  import { computePolePitchRuler, firstMagnetCenterX as magnetCenterX } from "../../preview/polePitch";
  import { computePoleRegionZones, computePoleRegionPhases, filterPoleRegionsByPhase, resolvePoleRegionPhaseSelection } from "../../preview/poleRegions";
  import { clientToVirtual, virtualToWorld } from "../../measure/measureRuler";
  import { fitWorldToView, unionBounds, type WorldTransform } from "../../geometry/viewport";
  import { PreviewGestures } from "../../preview/previewGestures.svelte";
  import { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import CoilPreviewLightbox from "./CoilPreviewLightbox.svelte";
  import CoilPreviewIsoView from "./CoilPreviewIsoView.svelte";
  import PreviewFrame from "./PreviewFrame.svelte";
  import { CoilPreviewRenderer } from "./coilPreviewCanvas";
  import { PREVIEW_H, PREVIEW_W } from "../../preview/previewStyle";
  import { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import type { VisualizationInput } from "../../types/simulationVisualization";
  import { previewCopperKeys } from "../../preview/previewCopperKeys";
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import { sensorScene } from "../../sensor/sensorCadPreview";
  import SensorOverlay from "../sensor/SensorOverlay.svelte";
  import { Maximize } from "@lucide/svelte";

  let {
    config,
    sensor,
    coils,
    motion,
    expanded = $bindable(false),
    workspace = false,
    active = true,
    focused = true,
    simulationActive = false,
    onOpenDriverCalculator,
    designSettings,
    statusContent,
    sidePanel = $bindable<PreviewPanelId | null>(null),
    importedGeometry = null,
    onGeometryChange,
    camera,
    view = new CoilPreviewViewState(),
  }: { config: ConfigStore; sensor?: SensorStore; coils: CoilPathDto | null; motion: MotionStore; expanded?: boolean; workspace?: boolean; active?: boolean; focused?: boolean; simulationActive?: boolean; onOpenDriverCalculator?: () => void; designSettings?: Snippet<[DesignPanelId]>; statusContent?: Snippet; sidePanel?: PreviewPanelId | null; importedGeometry?: CadGeometry | null; onGeometryChange?: (geometry: CadGeometry) => void; camera?: PreviewCamera; view?: CoilPreviewViewState } =
    $props();

  const scene = $derived(sensor ? sensorScene(sensor.geometry, sensor.cadGeometry, sensor.config) : null);

  /** Open the field/loss rail without leaving the current viewer mode. */
  export function showFieldSettings(): void {
    terminalTool.cancel();
    view.setTerminalPanelOpen(false);
    sidePanel = "fields";
  }

  const simplifyTool = new CadSimplifyTool({ getGeometry: () => importedGeometry, onChange: (geometry) => onGeometryChange?.(geometry) });
  let canUndoSimplify = $derived(simplifyTool.canUndo);
  let simplifyNotice = $derived(simplifyTool.notice);
  async function startSegmentEditing(): Promise<boolean> {
    if (!onGeometryChange) return false;
    const accepted = await confirm("Switch to editable segments? Edits will stop following Routing settings. Pick a generator in Routing to return to generated copper.", { title: "Edit generated segments", kind: "warning", okLabel: "Edit segments", cancelLabel: "Keep generated" });
    if (!accepted) return false;
    const requested = config.toIpc();
    const requestedKey = JSON.stringify(requested);
    const geometry = await editableCoilGeometry(requested);
    if (requestedKey !== JSON.stringify(config.toIpc()) || importedGeometry) throw new Error("Design changed. Try editing segments again.");
    onGeometryChange(geometry);
    return true;
  }
  function simplifyImportedLines(): void {
    if (onGeometryChange) simplifyTool.simplify();
  }
  function undoSimplify(): void {
    if (onGeometryChange) simplifyTool.undo();
  }

  // Virtual width stays fixed; interactive views adapt height to their frame.
  // Canvas and SVG overlays use the same virtual coordinates.
  const W = PREVIEW_W;
  let viewportWidth = $state(PREVIEW_W);
  let viewportHeight = $state(PREVIEW_H);
  let toolbarHeight = $state(41);
  let viewCubeHeight = $state(114);
  let viewCubeWidth = $state(88);
  const interactive = $derived(workspace || expanded);
  const H = $derived(interactive && viewportWidth > 0 ? W * viewportHeight / viewportWidth : PREVIEW_H);
  const PAD = 30;

  // -------------------------------------------------------------------
  // Shared presentation state (CoilPreviewViewState instance): the
  // schematic toggles + per-phase/per-layer trace visibility for BOTH
  // views. The toggles live in the lightbox UI; the draw effect below
  // reads the same instance, so a flip there repaints the schematic.
  // -------------------------------------------------------------------
  // Older catalogs omit end_type; retain the existing braid parameter contract.
  const generatedConnection = $derived(config.generatorConnection ?? (!config.generatorEndType && config.routing_pattern === "infinity-braid" ? config.routing_params.connection : undefined));
  let terminalGeometry = $derived(importedGeometry ? withAutomaticCadTerminals(importedGeometry) : coils ? generatedTerminalGeometry(coils, config.num_layers, config.pcb_thickness_mm, config.trace_width_mm, generatedConnection) : null);
  const terminalTool = new CoilTerminalTool({
    getGeometry: () => terminalGeometry,
    onChange: (geometry) => onGeometryChange?.(geometry),
    onReveal: (coil, layer) => {
      const phase = coils?.phases.find((p) => p.phase_name === coil);
      if (phase) view.phaseVisibility[phase.phase_idx] = true;
      view.layerVisibility = { ...view.layerVisibility, [layer]: true };
      view.showCoilLayer(coil, layer);
    },
    onFit: () => gestures.resetView(),
  });
  function startTerminalTool(coil?: string): void {
    if (!terminalGeometry || !onGeometryChange) return;
    view.chooseViewMode("top");
    measure.mode = false;
    measure.clear();
    view.oneSection = false;
    if (!workspace) expanded = true;
    terminalTool.begin(coil);
  }
  // An ends request from elsewhere (the simulation dock's alert) opens the
  // expanded viewer with the coil-ends panel ready.
  $effect(() => {
    const request = view.terminalRequest;
    if (!request) return;
    untrack(() => startTerminalTool(view.requestedTerminalCoil));
  });
  // A generated pattern is re-derived on every parameter edit. Re-anchor the
  // open terminal tool so its automatic ends reselect instead of going stale.
  $effect(() => {
    const geometry = terminalGeometry;
    untrack(() => terminalTool.rebind(geometry));
  });
  function isTerminalVisible(coil: string, layer: number): boolean {
    if (scene) return view.isPhaseVisible(scene.coils.find(p => p.name === coil)?.idx ?? -1)
      && view.isLayerVisible(layer) && view.isCoilLayerVisible(coil, layer);
    const phase = coils?.phases.find((p) => p.phase_name === coil);
    return Boolean(phase && view.isPhaseVisible(phase.phase_idx) && view.isLayerVisible(layer) && view.isCoilLayerVisible(coil, layer));
  }

  // -------------------------------------------------------------------
  // Zoom bounds + button steps. The actual zoom state, pan, pinch and
  // scroll-zoom logic live in lib/preview/previewGestures.svelte — this
  // component only supplies the geometry transform + constants and forwards
  // DOM events to the gesture class. Zoom is continuous; buttons step
  // through ZOOM_STEPS while pinches can exceed the last step.
  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = Infinity;
  const ZOOM_STEPS = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10] as const;

  /** One repeating unit of the winding = max(6, 2 × phases) conductors. */
  let oneSectionConductorCount = $derived(Math.max(6, 2 * config.phases));

  // -------------------------------------------------------------------
  // Geometry and view calculations come from previewGeometry and geometry/viewport.
  // `config` (ConfigStore) satisfies PreviewConfigLike structurally (it has
  // magnet_count / magnet_width_mm / magnet_gap_mm plus extras, which is
  // fine for structural typing). Magnet placement also consumes the generated
  // routing_dimensions sidecar when available: each pitch cell's right edge
  // (solid bar + trailing gap) is anchored to the pattern's B-phase leg
  // centres so the poles stay locked to the leg zones. Legacy or missing
  // sidecars use computeMagnets' centered pitch-cell fallback.
  // -------------------------------------------------------------------
  let g = $derived(computePreviewGeometry(coils, config as PreviewConfigLike));

  /** World→virtual transform for a zoom level, using the CURRENT geometry
   *  (backed by geometry/viewport's fitWorldToView; injected into the gesture class).
   *  `overlayFitBounds` unions the schematic fit box with any
   *  `routing_dimensions` overlay geometry (pole-pitch ruler, band-width
   *  rows, pole regions) so the camera never clips an annotation. */
  function worldTransformFor(zoom: number): WorldTransform {
    const drawerWidth = sideDrawerWidth(sidePanel, viewportWidth);
    const leftInset = interactive && designSettings ? 44 + (isLeftPanel(sidePanel) ? drawerWidth : 0) : 0;
    const rightDock = interactive ? 44 + (sidePanel && !isLeftPanel(sidePanel) ? drawerWidth : 0) : 0;
    const inset = interactive ? leftInset + rightDock : 0;
    const drawingCssWidth = Math.max(1, viewportWidth - inset);
    const scaleToVirtual = W / Math.max(viewportWidth, 1);
    const fitWidth = W * Math.max(0.15, 1 - inset / Math.max(viewportWidth, 1));
    const leftOffsetV = W * leftInset / Math.max(viewportWidth, 1);
    const measuredToolbar = toolbarHeight > 0 ? toolbarHeight : 41;
    const cubeCssW = viewCubeWidth > 0 ? viewCubeWidth : (drawingCssWidth < 340 ? 72 : 88);
    const showCube = interactive && (!sensor || drawingCssWidth >= 88);
    const topChrome = {
      toolbarHeight: interactive ? (measuredToolbar + 8) * scaleToVirtual : 0,
      cubeWidth: showCube ? (cubeCssW + 28) * scaleToVirtual : 0,
      cubeHeight: showCube ? (measuredToolbar + 8 + viewCubeHeight + 10) * scaleToVirtual : 0,
    };

    if (sensor) {
      const [x0, y0, x1, y1] = sensor.geometry?.board_bounds_mm ?? [0, 0, 1, 1];
      const bounds = { minX: (x0 - 1) / 1000, minY: (y0 - 1) / 1000, maxX: (x1 + 1) / 1000, maxY: (y1 + 1) / 1000 };
      const sensorPad = Math.min(PAD, fitWidth / 8, H / 8);
      const sensorBarVisible = drawingCssWidth >= 255 && view.positionBarHeight > 0;
      const sensorRaised = viewportWidth < 1024 || drawingCssWidth < 650;
      const sensorBottomCss = sensorBarVisible
        ? view.positionBarHeight + 20 + (sensorRaised ? 52 : 0)
        : drawingCssWidth >= 215 ? 52 : 0;
      const transform = interactive
        ? fitClearingChrome(bounds, fitWidth, H, sensorPad, zoom, {
            ...topChrome,
            bottomHeight: sensorBottomCss * scaleToVirtual,
          })
        : fitWorldToView(bounds, fitWidth, H, sensorPad, zoom);
      return { ...transform, tx: transform.tx + leftOffsetV };
    }
    const fit = (bounds: typeof overlayFitBounds) => {
      if (!interactive) {
        return fitWorldToView(bounds, fitWidth, H, PAD, zoom);
      }
      // Keep pickable endpoints and the default fit clear of both the top-right cube and bottom bar.
      const raised = viewportWidth < 1024 || (!terminalTool.active && drawingCssWidth < 650);
      const card = (view.positionBarHeight + 20 + (raised ? 52 : 0)) * scaleToVirtual;
      const bottomHeight = terminalTool.active || (viewportWidth >= 1024 && view.positionBarHeight > 0) ? card : 0;
      const transform = fitClearingChrome(bounds, fitWidth, H, PAD, zoom, {
        ...topChrome,
        bottomHeight,
        requireBottom: terminalTool.active,
      });
      return { ...transform, tx: transform.tx + leftOffsetV };
    };
    // A command focuses the selected coil, not the unrelated magnet array.
    if (terminalTool.active && terminalTool.coil) {
      const points = terminalTool.candidates.map((p) => p.position);
      if (points.length) {
        const xs = points.map((p) => p.x * 1e-3);
        const ys = points.map((p) => p.y * 1e-3);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const pad = Math.max(maxX - minX, maxY - minY, 0.001) * 0.08;
        return fit({ minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad });
      }
    }
    return fit(overlayFitBounds);
  }

  // All pan/pinch/zoom state, cursor maths, touch/pointer coordination and
  // pointer-capture cleanup live in the gesture utility; this component only
  // reads its reactive view state and binds its handlers.
  const gestures = new PreviewGestures({
    camera: untrack(() => camera),
    get interactionMode() { return interactive ? "cad" : "navigation"; },
    virtualW: W,
    get virtualH() { return H; },
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    zoomSteps: ZOOM_STEPS,
    getWorldTransform: worldTransformFor,
  });

  let worldTransform = $derived(worldTransformFor(gestures.zoom));
  let magnets = $derived(computeMagnets(config, coils?.routing_dimensions));
  // Anchor the strip to the shared bounds used by the iso view and readouts;
  // polarity order and pitch come from the pattern-anchored magnet layout.
  let visibleMagnets = $derived.by(() => {
    if (magnets.length === 0) return magnets;
    const restStartM = Math.min(...magnets.map((m) => m.x));
    const targetStartM = stripBoundsDomainMm(config, motion).startMm / 1000;
    return magnets.map((m) => ({ ...m, x: m.x + targetStartM - restStartM }));
  });
  // Camera-fit extreme: the largest leading-edge shift of either travel end
  // relative to the pattern-anchored rest layout, so reset-view never clips
  // the moved magnets.
  let maxMoverOffsetM = $derived.by(() => {
    const halfSpanM = config.mover_span_mm / 2000;
    const restStartM =
      magnets.length > 0 ? Math.min(...magnets.map((m) => m.x)) : 0;
    const leadAtMin = motion.moverMinMm / 1000 - halfSpanM - restStartM;
    const leadAtMax = motion.moverMaxMm / 1000 - halfSpanM - restStartM;
    return Math.max(0, leadAtMin, leadAtMax);
  });
  let uniquePhases = $derived(scene?.coils ?? computeUniquePhases(coils));
  let uniqueLayers = $derived(scene?.layers ?? computeUniqueLayers(coils));

  // Header stat line, shared verbatim by the inline card and the lightbox.
  let stats = $derived(scene ? `${scene.coils.length} coil${scene.coils.length === 1 ? "" : "s"} · ${scene.layers.length} layer${scene.layers.length === 1 ? "" : "s"}` : computePreviewSummary(coils));

  let visibleSegments = $derived(
    computeVisibleSegments(coils, view.oneSection, oneSectionConductorCount),
  );
  let visibleArcs = $derived(
    computeVisibleArcs(coils, view.oneSection, oneSectionConductorCount),
  );
  const visibleCopperKeys = $derived(view.oneSection ? previewCopperKeys(terminalGeometry,coils,visibleSegments,visibleArcs) : null);
  let webglUnavailable = $state(false);

  // -------------------------------------------------------------------
  // routing_dimensions sidecar overlays: pole-pitch ruler, band-width rows,
  // and pattern-owned pole-region zones.
  // Pure world-space geometry from lib/preview/previewGeometry; resistant to an
  // absent/legacy sidecar (null sidecars → no ruler, no rows). The camera
  // fit always includes them so reset-view never clips an annotation.
  // -------------------------------------------------------------------
  let firstMagnetCentreX = $derived(magnetCenterX(visibleMagnets));
  const visualizationInput = $derived<VisualizationInput | null>(active && simulationActive && firstMagnetCentreX !== null
    ? { config: config.toIpc(), drive: config.drive, cadGeometry: importedGeometry, moverPositionM: firstMagnetCentreX } : null);
  let poleRuler = $derived(
    computePolePitchRuler(
      coils?.routing_dimensions,
      firstMagnetCentreX,
      g.fitBounds.maxY + 0.0008, // just above the magnet strip
    ),
  );
  let bandRows = $derived(
    computeBandWidthRows(coils, coils?.routing_dimensions),
  );

  // Pole-region zones (pattern-owned phase/pole boundaries from the routing
  // sidecar). `view.poleRegionPhase` is the phase-picker selection; "" =
  // "All phases". Draws only the selected phase's zones. Independent of the
  // per-phase trace visibility toggles.
  let poleRegionZones = $derived(
    computePoleRegionZones(coils?.routing_dimensions),
  );
  let hasPoleRegionData = $derived(poleRegionZones.length > 0);
  let poleRegionPhases = $derived(computePoleRegionPhases(poleRegionZones));
  let visiblePoleRegionZones = $derived(
    filterPoleRegionsByPhase(poleRegionZones, view.poleRegionPhase),
  );

  /** Guarded sync so the picker stays valid when a regenerated payload ships
   *  different phase labels: if the selected label is gone, collapse back to
   *  "All phases". Reads + writes `view.poleRegionPhase`; the write only
   *  happens on the invalid branch so the effect terminates (no update
   *  cycle). */
  $effect(() => {
    const resolved = resolvePoleRegionPhaseSelection(
      view.poleRegionPhase,
      poleRegionPhases,
    );
    if (resolved !== view.poleRegionPhase) view.poleRegionPhase = resolved;
  });

  let overlayFitBounds = $derived.by(() => {
    const base = computeOverlayFitBounds(
      computeMoverStripBounds(
        g.fitBounds,
        magnets,
        maxMoverOffsetM,
        g.magnetTop,
        0.003,
      ),
      // Fit diagnostics only in the expanded viewer; the small preview is geometry-only.
      interactive ? poleRuler : null,
      interactive ? bandRows : [],
      interactive ? poleRegionZones : [],
      g.boardRect.y,
      g.boardRect.y + g.boardRect.h,
    );
    return lockedMeasureBounds ? unionBounds(base, lockedMeasureBounds) : base;
  });
  let hasPolePitchData = $derived(poleRuler !== null);
  let hasBandWidthData = $derived(bandRows.length > 0);

  // Filter band rows by visibility and the one-section window before painting.
  let visibleBandRows = $derived(
    view.showBandWidths
      ? bandRows.filter(
          (row) =>
            view.isPhaseVisible(row.phaseIdx) &&
            view.isLayerVisible(row.layer) &&
            view.isCoilLayerVisible(coils?.phases.find((ph) => ph.phase_idx === row.phaseIdx)?.phase_name ?? "", row.layer) &&
            bandRowInOnePeriod(row, view.oneSection, visibleSegments),
        )
      : [],
  );

  // -------------------------------------------------------------------
  // Workspace measure ruler. Two-click dimension tool: click 1 sets the
  // start point, click 2 locks the dimension, click 3 clears it. The
  // reset button (visible while measure mode is on) clears without a
  // click. Taps are distinguished from pan-drags by a movement threshold,
  // so pan/pinch/zoom keep working while measuring. Shared by the full-tab
  // workspace and expanded viewer.
  //
  // ALL measure state + tap bookkeeping (mode, points, live cursor,
  // pointer/touch maps, tap threshold) lives in the utility class
  // lib/measure/previewMeasure.svelte — extracted the same way as the
  // gesture utility. This component only injects the client→world mapping
  // through the CURRENT camera (pure previewGeometry math); the lightbox
  // forwards the modal frame's pointer/touch events to it.
  // -------------------------------------------------------------------
  const measure = new PreviewMeasure({
    screenToWorld: (clientX, clientY) => {
      const frame = activeFrame;
      if (!frame) return null;
      const rect = frame.getBoundingClientRect();
      const v = clientToVirtual(clientX, clientY, rect, W, H);
      return virtualToWorld(
        v.x,
        v.y,
        worldTransform,
        gestures.panX,
        gestures.panY,
      );
    },
  });

  /** Locked-dimension fit bounds (camera-fit input, lightbox only). */
  let lockedMeasureBounds = $derived(
    interactive && measure.mode && measure.lockedBounds
      ? measure.lockedBounds
      : null,
  );

  // -------------------------------------------------------------------
  // Frame + backing-store sizing. A ResizeObserver keeps the canvas backing
  // store in lockstep with the rendered CSS box (dpr-capped at 2×); writing
  // `frameRevision` re-triggers the draw effect below.
  //
  // One ResizeObserver follows the active frame, either the embedded
  // workspace or expanded viewer. Sizing writes happen in its callback;
  // switching views disconnects the old observer before observing the new frame.
  // -------------------------------------------------------------------
  let frameRef: HTMLDivElement | undefined = $state();
  let canvasRef: HTMLCanvasElement | undefined = $state();
  let modalFrameRef: HTMLDivElement | undefined = $state();
  let modalCanvasRef: HTMLCanvasElement | undefined = $state();
  let frameRevision = $state(0);

  // The pair that is currently visible: the inline canvas while collapsed,
  // the modal canvas while expanded. The draw effect paints only this pair.
  let activeFrame = $derived(expanded ? modalFrameRef : frameRef);
  let activeCanvas = $derived(expanded ? modalCanvasRef : canvasRef);

  $effect(() => {
    const frame = activeFrame;
    const canvas = activeCanvas;
    if (!frame) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // All sizing happens inside the RO callbacks only (no state writes in the
    // effect body). observe() guarantees an initial delivery before paint, so
    // the backing store + `frameRevision` (which re-triggers the draw effect) are
    // always set before the first render is presented.
    const observer = new ResizeObserver(() => {
      if (frame.clientWidth <= 0 || frame.clientHeight <= 0) return;
      if (canvas) {
        canvas.width = Math.round(frame.clientWidth * dpr);
        canvas.height = Math.round(frame.clientHeight * dpr);
      }
      frameRevision += 1;
      viewportWidth = frame.clientWidth;
      viewportHeight = frame.clientHeight;
    });
    observer.observe(frame);
    return () => observer.disconnect();
  });

  // -------------------------------------------------------------------
  // Canvas rendering — the paint routines live in ./coilPreviewCanvas.ts.
  // This component owns the dual-instance inline/modal draw pattern: the
  // frame/canvas refs, the ResizeObserver sizing above, and the draw effect
  // below, which builds the per-tick `CoilPreviewDrawInput` snapshot and
  // paints the ACTIVE pair only. One renderer instance per component: its
  // revision counter is shared across the inline and modal canvases.
  // -------------------------------------------------------------------
  const renderer = new CoilPreviewRenderer();

  // Redraw whenever any input to the schematic changes. Draws the ACTIVE
  // canvas only — the inline pair while collapsed, the modal pair while
  // expanded. All reads below happen synchronously so Svelte auto-tracks
  // them (including the ones the renderer consumes through the visibility
  // callbacks). Runs even without coils so the "Awaiting coil generation…"
  // placeholder paints on the empty active canvas.
  $effect(() => {
    const frame = activeFrame;
    const canvas = activeCanvas;
    // Keep resize tracking even while hidden. Otherwise the zero-width guard
    // drops this dependency and a same-size return leaves a cleared canvas.
    void frameRevision;
    if (!active) return;
    if (!frame || !canvas) return;
    if (frame.clientWidth <= 0) return;
    void worldTransform;
    void view.viewMode;
    if (view.viewMode !== "top") return;
    void gestures.panX;
    void gestures.panY;
    void view.oneSection;
    void view.phaseVisibility;
    void view.layerVisibility;
    void view.showVias;
    void view.showPolePitch;
    void view.showBandWidths;
    void view.showPoleRegions;
    void view.poleRegionPhase;
    void visiblePoleRegionZones;
    void visibleSegments;
    void visibleArcs;
    void visibleMagnets;
    void poleRuler;
    void bandRows;
    void overlayFitBounds;
    void g;
    void expanded;
    renderer.draw(frame, canvas, {
      annotationsOnly: !webglUnavailable,
      coils,
      activeAreaLengthMm: coils?.routing_dimensions ? coils.routing_dimensions.active_area_length_m * 1000 : config.active_area_length_mm,
      geometry: g,
      worldTransform,
      panX: gestures.panX,
      panY: gestures.panY,
      visibleMagnets,
      visibleSegments,
      visibleArcs,
      isPhaseVisible: (phaseIdx) => view.isPhaseVisible(phaseIdx),
      isLayerVisible: (layerIdx) => view.isLayerVisible(layerIdx),
      isCoilLayerVisible: (coil, layer) => view.isCoilLayerVisible(coil, layer),
      showVias: view.showVias,
      traceMode: view.traceMode,
      traceWidthMm: config.trace_width_mm,
      viaDrillMm: config.min_via_drill_mm,
      viaAnnularRingMm: config.min_via_annular_ring_mm,
      poleRuler,
      showPolePitch: interactive && view.showPolePitch,
      bandRows: interactive ? visibleBandRows : [],
      poleRegions: interactive && view.showPoleRegions ? visiblePoleRegionZones : [],
      measure: null,
    });
  });

  // -------------------------------------------------------------------
  // Interaction — ALL pan/pinch/scroll-zoom logic, touch↔pointer
  // coordination, pointer-capture cleanup and cursor math lives in
  // lib/preview/previewGestures.svelte. The component merely forwards the
  // DOM events below and reads the gesture instance's reactive state
  // (gestures.zoom / gestures.panX / gestures.panY / gestures.isPanning).
  // -------------------------------------------------------------------

  /** Double-clicking the inline preview opens the expanded lightbox. */
  function onInlineDoubleClick() {
    expanded = true;
  }

</script>

{#if workspace}
  <div class="h-full min-h-0">{#if !expanded}{@render viewer(true)}{/if}</div>
{:else}
<div class="rounded-lg bg-slate-800/40 border border-slate-700 p-4">
  <!-- The inline preview is read-only. Tools live in the expanded viewer. -->
  <div class="flex items-center justify-between mb-2 flex-wrap gap-2">
    <h3 class="text-sm font-semibold text-slate-200">Coil preview</h3>
    <div class="flex items-center gap-2">
      <span class="text-xs text-slate-400">
        {stats}
      </span>
      <IconButton label="Expand coil preview" aria-expanded={expanded} onclick={() => (expanded = true)}><Maximize size={16} aria-hidden="true" /></IconButton>
    </div>
  </div>

  <!-- Frame div owns the ARIA label (the canvas is the paint surface; data-*
       attributes on the canvas carry the introspection counters). All pan/
       pinch/scroll-zoom handling is delegated to the gesture utility. -->
  <PreviewFrame bind:frame={frameRef} {gestures} navigationEnabled={view.viewMode === "top"} label="Coil preview" aspectRatio={W / PREVIEW_H} ondblclick={onInlineDoubleClick}>
    <!-- data-segments / data-vias / data-pole-pitch / data-band-widths /
         data-pole-regions / data-revision are written imperatively by the
         renderer (canvas.dataset in coilPreviewCanvas.ts), NOT bound
         reactively — see the counter comment there. -->
    <CoilPreviewIsoView geometry={terminalGeometry} pcbThicknessMm={config.pcb_thickness_mm} pcbStackup={config.pcb_stackup_mm} copperThicknessMm={{ outer: config.drive.outer_copper_oz * .035, inner: config.drive.inner_copper_oz * .035 }} viaSizeMm={{diameter:config.min_via_drill_mm + 2 * config.min_via_annular_ring_mm,drill:config.min_via_drill_mm,plating:config.drive.via_plating_m * 1000}} {view} {visibleCopperKeys} topCamera={{transform:worldTransform,panX:gestures.panX,panY:gestures.panY,width:W,height:H}} onRenderStatus={available=>webglUnavailable=!available} isVisible={isTerminalVisible} showTerminals={false} simulation={visualizationInput} />
    {#if view.viewMode === "top"}<canvas bind:this={canvasRef} data-testid="coil-annotations" class="pointer-events-none absolute inset-0 block h-full w-full"></canvas>{/if}
  </PreviewFrame>

</div>
{/if}

{#if expanded}{@render viewer(false)}{/if}

{#snippet sensorStatus()}
  {#if sensor?.loading}
    <span role="status" class="text-xs text-slate-400">Generating…</span>
  {:else if sensor?.geometry && !expanded}
    <span class="hidden text-xs text-slate-400 sm:inline">{sensor.cadGeometry ? "Imported CAD · " : ""}{stats}</span>
  {/if}
  {#if !expanded}
    <IconButton label="Expand sensor preview" onclick={() => (expanded = true)}><Maximize size={16} aria-hidden="true" /></IconButton>
  {/if}
{/snippet}

{#snippet sensorOverlay()}
  {#if sensor?.geometry && scene}
    <SensorOverlay geometry={sensor.geometry} {scene} {view} {worldTransform} {gestures} {W} {H}
      fallback={webglUnavailable} visible={isTerminalVisible} />
  {/if}
{/snippet}

{#snippet viewer(inline: boolean)}
    <CoilPreviewLightbox
      embedded={inline}
      sensor={scene}
      overlay={sensor ? sensorOverlay : undefined}
      sensorError={sensor?.error}
      {active}
      simulation={visualizationInput}
       {designSettings}
       statusContent={sensor ? sensorStatus : statusContent}
       {onOpenDriverCalculator}
       {focused}
      bind:sidePanel
      bind:expanded
      height={H}
      {config}
      {motion}
      {view}
      {gestures}
      {measure}
      {visibleCopperKeys}
      onRenderStatus={available=>webglUnavailable=!available}
      onSimplify={importedGeometry && onGeometryChange ? simplifyImportedLines : undefined}
      onUndoSimplify={canUndoSimplify ? undoSimplify : undefined}
      {simplifyNotice}
      terminalTool={terminalGeometry && onGeometryChange ? terminalTool : undefined}
      {terminalGeometry}
      onStartTerminals={startTerminalTool}
      {importedGeometry}
      {onGeometryChange}
      onStartSegmentEditing={onGeometryChange ? startSegmentEditing : undefined}
      {worldTransform}
      isTerminalVisible={isTerminalVisible}
      {stats}
      {uniquePhases}
      {uniqueLayers}
      {hasPolePitchData}
      {hasBandWidthData}
      {hasPoleRegionData}
      {poleRegionPhases}
      bind:modalFrameRef={() => inline ? frameRef : modalFrameRef, (ref) => { if (inline) frameRef = ref; else modalFrameRef = ref; }}
      bind:modalCanvasRef={() => inline ? canvasRef : modalCanvasRef, (ref) => { if (inline) canvasRef = ref; else modalCanvasRef = ref; }}
      bind:toolbarHeight
      bind:viewCubeHeight
      bind:viewCubeWidth
    />
{/snippet}

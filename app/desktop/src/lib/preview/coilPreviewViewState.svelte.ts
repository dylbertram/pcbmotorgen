/** Presentation state shared by preview controls and the editor view. */
import type { VisualizationMode } from "../types/simulationVisualization";
import { DEFAULT_ISO_DIRECTION, type ViewMode } from "../visualization/viewCube";

export class CoilPreviewViewState {
  /** Shared copper renderer with orthographic presets and an orbitable 3D view. */
  viewMode = $state<ViewMode>("top");
  /** Explicit angled 3D preset requested by a cube corner or 3D reset. */
  isoPreset = $state<{ id: number; direction: [number, number, number] }>({
    id: 0,
    direction: [...DEFAULT_ISO_DIRECTION],
  });
  /** When true, transitioning from an ortho face into iso keeps the current angle so cube dragging orbits smoothly. */
  orbitFromCurrent = $state(false);
  /** True once the user picks a view mode manually; stops auto-switching on simulation tab clicks. */
  userChoseViewMode = $state(false);
  /** 3D simulation overlay mode ("fields" by default). */
  overlayMode = $state<VisualizationMode>("fields");
  /** True once the user picks a 3D overlay mode manually; stops re-enabling B fields on simulation tab clicks. */
  userChoseOverlay = $state(false);
  zoomWindow = $state(false);
  /** Shared viewport controls dispatch to the spatial camera when not in Top. */
  cameraCommand = $state({ id: 0, zoom: 1 });
  cameraReset = $state(0);
  cameraFit = $state(0);
  spatialZoom = $state(1);
  /** Copper uses physical widths; centerlines use a thin screen-width stroke. */
  traceMode = $state<"traces" | "centerlines">("traces");
  /** Phase waveform above the mover slider. */
  showWaveform = $state(false);
  // Schematic presentation toggles.
  /** Show only one repeating electrical period of the winding. Start OFF so
   *  the full winding is visible. */
  oneSection = $state(false);
  /** Pole-pitch ruler toggle. Kept even when no sidecar data exists (the
   *  toggle row simply is not rendered then). */
  showPolePitch = $state(true);
  /** Detailed diagnostics are opt-in so they do not obscure the working drawing. */
  showBandWidths = $state(false);
  showPoleRegions = $state(false);
  /** Pole-region phase-picker selection; "" = "All phases". Independent of
   *  the per-phase trace visibility toggles. */
  poleRegionPhase = $state("");
  /** Inter-layer via markers. */
  showVias = $state(true);
  showPcb = $state(false);
  showTerminals = $state(true);
  terminalPanelOpen = $state(false);
  positionBarMode = $state<"position" | "layers">("position");
  /** Measured overlay height, reserved by the endpoint-picking camera fit. */
  positionBarHeight = $state(0);

  /** Record an explicit user view-mode choice so later simulation tabs respect it. */
  chooseViewMode(mode: ViewMode): void {
    this.userChoseViewMode = true;
    this.orbitFromCurrent = false;
    this.viewMode = mode;
  }

  /** Switch to angled 3D from a specific camera direction (e.g. a view-cube corner). */
  chooseIsoView(direction: [number, number, number] = DEFAULT_ISO_DIRECTION): void {
    this.userChoseViewMode = true;
    this.orbitFromCurrent = false;
    this.isoPreset = { id: this.isoPreset.id + 1, direction: [direction[0], direction[1], direction[2]] };
    this.viewMode = "iso";
  }

  /** Enter 3D from the current orthographic orientation when starting a cube drag. */
  startOrbitFromCurrent(): void {
    this.userChoseViewMode = true;
    if (this.viewMode !== "iso") {
      this.orbitFromCurrent = true;
      this.viewMode = "iso";
    }
  }

  /** Record an explicit user 3D overlay choice so later simulation tabs respect it. */
  chooseOverlayMode(mode: VisualizationMode): void {
    this.userChoseOverlay = true;
    this.overlayMode = mode;
  }

  /** Switch to 3D with B fields visible when opening a simulation tab, unless the user already chose a view. */
  enterSimulation3D(): void {
    if (this.userChoseViewMode) return;
    this.viewMode = "iso";
    if (!this.userChoseOverlay && this.overlayMode === "off") {
      this.overlayMode = "fields";
    }
  }

  setTerminalPanelOpen(open: boolean): void {
    if (open && !this.terminalPanelOpen) this.positionBarMode = "layers";
    if (!open && this.terminalPanelOpen) this.positionBarMode = "position";
    this.terminalPanelOpen = open;
  }

  // --- outside requests -----------------------------------------------------
  /** Incremented by an outside prompt (the simulation dock's ends alert) to
   *  open the coil-ends panel in the expanded preview. CoilPreview watches
   *  the counter, so repeated requests always fire. */
  terminalRequest = $state(0);
  requestedTerminalCoil = $state<string | undefined>(undefined);

  requestTerminals(coil?: string): void {
    this.requestedTerminalCoil = coil;
    this.setTerminalPanelOpen(true);
    this.terminalRequest += 1;
  }

  // --- per-phase + per-layer trace visibility -------------------------------
  // `coils.phases` is one entry per (phase, layer) pair, so phase toggles
  // index against `phase_idx`. Out-of-bounds indices default to visible.
  phaseVisibility = $state<boolean[]>([true, true, true, true, true, true]);

  // Layers are overlaid at their true coordinates, so toggling them is the
  // only way to inspect a single copper layer in isolation. Default: all
  // layers visible (empty record → everything on).
  layerVisibility = $state<Record<number, boolean>>({});
  coilLayerVisibility = $state<Record<string, boolean>>({});
  /** Changes only the organization of the Layers drawer, never its filters. */
  layerSortMode = $state<"phases" | "layers">("phases");

  isCoilLayerVisible(coil: string, layer: number): boolean {
    return this.coilLayerVisibility[JSON.stringify([coil, layer])] !== false;
  }

  toggleCoilLayer(coil: string, layer: number): void {
    const key = JSON.stringify([coil, layer]);
    this.coilLayerVisibility = { ...this.coilLayerVisibility, [key]: !this.isCoilLayerVisible(coil, layer) };
  }

  showCoilLayer(coil: string, layer: number): void {
    this.coilLayerVisibility = { ...this.coilLayerVisibility, [JSON.stringify([coil, layer])]: true };
  }

  isPhaseVisible(phaseIdx: number): boolean {
    return this.phaseVisibility[phaseIdx] !== false;
  }

  isLayerVisible(layerIdx: number): boolean {
    return this.layerVisibility[layerIdx] !== false;
  }

  toggleLayer(layerIdx: number): void {
    this.layerVisibility = {
      ...this.layerVisibility,
      [layerIdx]: !this.isLayerVisible(layerIdx),
    };
  }
}

<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { confirm } from "@tauri-apps/plugin-dialog";
  import { importCadDxf, pickCadDxfPath } from "../../ipc";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { ProjectStore } from "../../stores/project.svelte";
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import type { CadGeometry, CadImportResult } from "../../types";
  import { cadCoilNames, cadImportPreviewBounds, joinCadPreviewEndpoints } from "../../cad/cadPreview";
  import { simplifyCadLines } from "../../cad/cadSimplify";
  import { PHASE_COLORS, PREVIEW_H, PREVIEW_W } from "../../preview/previewStyle";
  import { lockDialogScroll } from "../../utils/pageScrollLock";
  import { baseName } from "../../utils/paths";
  import { errorMessage } from "../../utils/errorMessage";
  import { fitWorldToView, type WorldTransform } from "../../geometry/viewport";
  import PreviewZoomControls from "../preview/PreviewZoomControls.svelte";
  import PreviewSideRail from "../preview/PreviewSideRail.svelte";
  import PreviewFrame from "../preview/PreviewFrame.svelte";
  import GeometryEditingToolbar from "./GeometryEditingToolbar.svelte";
  import CadImportAssignments from "./CadImportAssignments.svelte";
  import CadImportCopperPreview from "./CadImportCopperPreview.svelte";
  import GeometryEditingOverlay from "./GeometryEditingOverlay.svelte";
  import PreviewMeasureOverlay from "../measure/PreviewMeasureOverlay.svelte";
  import PreviewLayerSlider from "../preview/PreviewLayerSlider.svelte";
  import { CoilTerminalTool } from "../../cad/coilTerminalTool.svelte";
  import { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import { CadSimplifyTool } from "../../cad/cadSimplifyTool.svelte";
  import { clientToVirtual, virtualToWorld } from "../../measure/measureRuler";
  import { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import {
    PreviewGestures,
  } from "../../preview/previewGestures.svelte";
  import ViaSizingGuide from "../pcb/ViaSizingGuide.svelte";
  import Button from "../ui/Button.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import Field from "../ui/Field.svelte";
  import Notice from "../ui/Notice.svelte";
  import Select from "../ui/Select.svelte";
  import TextField from "../ui/TextField.svelte";
  import { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";

  let {
    config,
    projects,
    sensor,
    initialCoilType = "motor",
    onClose,
    onComplete,
  }: {
    config: ConfigStore;
    projects: ProjectStore;
    sensor: SensorStore;
    initialCoilType?: "motor" | "sensor";
    onClose: () => void;
    onComplete: (coilType: "motor" | "sensor") => void;
  } = $props();

  const coilType = untrack(() => initialCoilType);
  let existingGeometry = $derived(coilType === "sensor" ? sensor.cadGeometry : projects.cadGeometry);
  const DXF_UNITS = [
    { value: "auto", label: "Auto" }, { value: "1", label: "Millimeters" }, { value: "25.4", label: "Inches" },
  ];
  const plural = (n: number, singular: string, pluralWord = `${singular}s`) =>
    `${n} ${n === 1 ? singular : pluralWord}`;
  let unitsToMm = $state("auto");
  // (kata chgg) "auto" reads the DXF $INSUNITS header, falling back to mm; the
  // explicit Millimetres/Inches entries override it.
  let preferDetectedUnits = $derived(unitsToMm === "auto");
  let unitsFallbackMm = $derived(unitsToMm === "auto" ? 1 : Number(unitsToMm));
  let zToleranceDraft = $state("0.05");
  let zToleranceParsed = $derived(parseNumberDraft(zToleranceDraft));
  let zTolerance = $derived(zToleranceParsed ?? 0.05);
  let zToleranceValid = $derived(zToleranceParsed !== null && zToleranceParsed >= 0);
  let traceWidthDraft = $state<string | null>(null);
  // Blank means "keep each DXF's own width"; a typed value overrides it for
  // all imported traces (kata ej6m). The nominal config width is the fallback
  // for files that carry no width metadata.
  let traceWidthText = $derived(traceWidthDraft ?? "");
  let traceWidthParsed = $derived(parseNumberDraft(traceWidthText));
  let traceWidthOverride = $derived(traceWidthText.trim() === "" ? null : traceWidthParsed);
  const defaultWidth = $derived(coilType === "sensor" ? sensor.config.trace_width_mm : config.trace_width_mm);
  const defaultDrill = $derived(coilType === "sensor" ? sensor.config.via_drill_mm : config.min_via_drill_mm);
  const defaultRing = $derived(coilType === "sensor"
    ? Number(((sensor.config.via_size_mm - defaultDrill) / 2).toFixed(12))
    : config.min_via_annular_ring_mm);
  let traceWidth = $derived(traceWidthOverride ?? defaultWidth);
  let traceWidthValid = $derived(traceWidthText.trim() === "" || (traceWidthParsed !== null && traceWidthParsed > 0));
  let viaDrillDraft = $state<string | null>(null);
  let viaDrillText = $derived(viaDrillDraft ?? String(defaultDrill));
  let viaDrillParsed = $derived(parseNumberDraft(viaDrillText));
  let viaDrill = $derived(viaDrillParsed ?? defaultDrill);
  let viaAnnularRingDraft = $state<string | null>(null);
  let viaAnnularRingText = $derived(viaAnnularRingDraft ?? String(defaultRing));
  let viaAnnularRingParsed = $derived(parseNumberDraft(viaAnnularRingText));
  let viaAnnularRing = $derived(viaAnnularRingParsed ?? defaultRing);
  let viaPadRadius = $derived(Math.max(0, viaDrill / 2 + viaAnnularRing));
  let viaDrillRadius = $derived(Math.max(0, viaDrill / 2));
  let viaSizingValid = $derived(
    viaDrillParsed !== null && viaDrillParsed > 0 &&
    viaAnnularRingParsed !== null && viaAnnularRingParsed > 0,
  );
  let selectedLayersOverride = $state<number | null>(null);
  let selectedLayers = $derived(selectedLayersOverride ?? (coilType === "sensor" ? 2 : config.num_layers));
  let selectedPath = $state<string | null>(null);
  let imported = $state.raw<CadImportResult | null>(null);
  let edited = $state(false);
  const selection = new CadSelectionTool({
    getGeometry: () => imported?.geometry ?? null,
    onChange: updateImportedGeometry,
    tolerance: () => zTolerance,
  });
  let importedOptions = $state("");
  let simplifyLines = $state(false);
  let sourceLayerCoils = $state<Record<string, string>>({});
  let hiddenCoils = $state<Record<string, boolean>>({});
  let previewCoils = $derived(imported ? cadCoilNames(imported.geometry) : []);
  function coilColor(net: string): string {
    return PHASE_COLORS[previewCoils.indexOf(net) % PHASE_COLORS.length];
  }
  function coilHidden(net: string): boolean {
    return hiddenCoils[net] === true;
  }
  function traceVisible(coil: string, layer: number): boolean {
    return !coilHidden(coil) && previewView.isLayerVisible(layer) && previewView.isCoilLayerVisible(coil, layer);
  }
  const previewView = new CoilPreviewViewState();
  const previewPad = 24;
  let error = $state<string | null>(null);
  let importFailed = $state(false);
  let busy = $state(false);
  let refreshScheduled = $state(false);
  let previewFrameRef = $state<HTMLDivElement | undefined>(undefined);
  let previewWidth = $state(PREVIEW_W);
  let previewHeight = $state(PREVIEW_H);
  let viewportWidth = $derived(Math.max(1, previewWidth));
  let viewportHeight = $derived(Math.max(1, previewHeight));
  let backdropRef = $state<HTMLDivElement | undefined>(undefined);
  let dialogRef = $state<HTMLDivElement | undefined>(undefined);
  let previewRefreshTimer: ReturnType<typeof setTimeout> | undefined;

  let optionsKey = $derived(
    [unitsToMm, zTolerance, traceWidthText, selectedLayers, config.pcb_thickness_mm, simplifyLines, JSON.stringify(sourceLayerCoils)].join("|"),
  );
  let geometryOptionsValid = $derived(zToleranceValid && traceWidthValid);
  let sourceCoilsValid = $derived(Object.values(sourceLayerCoils).every((coil) => coil.trim() !== ""));
  let importSettingsValid = $derived(geometryOptionsValid && sourceCoilsValid);
  let previewIsCurrent = $derived(
    Boolean(imported && importedOptions === optionsKey && importSettingsValid),
  );
  let previewBounds = $derived(cadImportPreviewBounds(imported?.geometry, traceWidthOverride, viaPadRadius));
  let previewStrokeWidth = $derived(traceWidthOverride ?? imported?.geometry.trace_width_mm ?? defaultWidth);
  let joinedPreview = $derived.by(() =>
    imported
      ? joinCadPreviewEndpoints(imported.geometry, zToleranceValid ? zTolerance : 0)
      : { segments: [], curves: [] },
  );
  function worldTransformFor(zoom: number): WorldTransform {
    return fitWorldToView(previewBounds, previewView.terminalPanelOpen ? Math.max(120, viewportWidth - 240) : viewportWidth, viewportHeight, previewPad, zoom);
  }
  const gestures = new PreviewGestures({
    interactionMode: "cad",
    get virtualW() { return viewportWidth; },
    get virtualH() { return viewportHeight; },
    minZoom: 0.5,
    maxZoom: Infinity,
    zoomSteps: [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10],
    getWorldTransform: worldTransformFor,
  });
  let worldTransform = $derived(worldTransformFor(gestures.zoom));
  let renderedStrokeWidth = $derived(previewView.traceMode === "centerlines" ? 1 / worldTransform.s : previewStrokeWidth);
  const measure = new PreviewMeasure({
    screenToWorld: (x, y) => {
      if (!previewFrameRef) return null;
      const point = clientToVirtual(x, y, previewFrameRef.getBoundingClientRect(), viewportWidth, viewportHeight);
      const world = virtualToWorld(point.x, point.y, worldTransform, gestures.panX, gestures.panY);
      return { x: world.x / 1000, y: world.y / 1000 };
    },
  });
  const terminalTool = new CoilTerminalTool({
    getGeometry: () => imported?.geometry ?? null,
    onChange: updateImportedGeometry,
    onReveal: (coil, layer) => {
      hiddenCoils = { ...hiddenCoils, [coil]: false };
      previewView.layerVisibility = { ...previewView.layerVisibility, [layer]: true };
      previewView.showCoilLayer(coil, layer);
    },
    onFit: gestures.resetView,
  });
  const simplifyTool = new CadSimplifyTool({ getGeometry: () => imported?.geometry ?? null, onChange: updateImportedGeometry });
  function updateImportedGeometry(geometry: CadGeometry): void {
    if (!imported) return;
    imported = { ...imported, geometry };
    edited = true;
  }
  function startTerminals(coil?: string): void {
    selection.setMode("pan");
    measure.mode = false;
    measure.clear();
    terminalTool.begin(coil);
  }
  let previewLayers = $derived(
    imported?.geometry.layer_z_mm.map((_, idx) => ({ idx })) ?? [],
  );

  $effect(() => {
    if (!backdropRef || !dialogRef) return;
    const unlock = lockDialogScroll(backdropRef, dialogRef);
    dialogRef.focus();
    return unlock;
  });

  onDestroy(() => {
    terminalTool.cancel();
    if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
  });

  function parseNumberDraft(value: string): number | null {
    if (value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function schedulePreviewRefresh(): void {
    if (!selectedPath) return;
    if (!importSettingsValid) return;
    if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
    if (edited) { refreshScheduled = false; return; }
    refreshScheduled = true;
    previewRefreshTimer = setTimeout(() => {
      previewRefreshTimer = undefined;
      refreshScheduled = false;
      void refreshPreview();
    }, 350);
  }

  async function readPreview(path: string): Promise<void> {
    const requestedOptions = optionsKey;
    const requestedTraceWidth = traceWidthOverride;
    error = null;
    importFailed = false;
    try {
      const result = await importCadDxf(
        path,
        unitsFallbackMm,
        zTolerance,
        traceWidth,
        selectedLayers,
        config.pcb_thickness_mm,
        sourceLayerCoils,
        preferDetectedUnits,
      );
      if (path === selectedPath && requestedOptions === optionsKey) {
        imported = {
          ...result,
          geometry: {
            ...(simplifyLines ? simplifyCadLines(result.geometry) : result.geometry),
            trace_width_mm: requestedTraceWidth ?? result.geometry.trace_width_mm,
            source_file_name: baseName(path),
          },
        };
        importedOptions = requestedOptions;
        edited = false;
        selection.clear();
        selection.before = null;
        selection.after = null;
        terminalTool.cancel();
        measure.clear();
        simplifyTool.reset();
      } else if (path === selectedPath) {
        schedulePreviewRefresh();
      }
    } catch (e) {
      error = errorMessage(e);
      importFailed = true;
    }
  }

  async function chooseCadFile(): Promise<void> {
    if (busy || !importSettingsValid) return;
    if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
    previewRefreshTimer = undefined;
    refreshScheduled = false;
    busy = true;
    error = null;
    importFailed = false;
    try {
      const path = await pickCadDxfPath();
      if (!path) return;
      selectedPath = path;
      edited = false;
      imported = null;
      importedOptions = "";
      sourceLayerCoils = {};
      hiddenCoils = {};
      selection.clear();
      selection.before = null;
      selection.after = null;
      gestures.resetView();
      terminalTool.cancel();
      measure.mode = false;
      measure.clear();
      previewView.layerVisibility = {};
      await readPreview(path);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  async function refreshPreview(): Promise<void> {
    if (busy || !selectedPath || !importSettingsValid) return;
    if (edited && !await confirm("Reimporting replaces your segment edits. Reimport with the new settings?", { title: "Replace preview edits", okLabel: "Reimport", cancelLabel: "Keep edits", kind: "warning" })) return;
    busy = true;
    try {
      await readPreview(selectedPath);
    } finally {
      busy = false;
    }
  }

  function updateTraceWidth(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    traceWidthDraft = input.value;
    if (traceWidthValid) schedulePreviewRefresh();
  }

  function assignSourceLayer(name: string, coil: string): void {
    sourceLayerCoils = { ...sourceLayerCoils, [name]: coil };
    schedulePreviewRefresh();
  }

  function updateZTolerance(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    zToleranceDraft = input.value;
    if (zToleranceValid) schedulePreviewRefresh();
  }

  function updateViaDrill(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    viaDrillDraft = input.value;
  }

  function updateViaAnnularRing(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    viaAnnularRingDraft = input.value;
  }

  async function useImportedGeometry(): Promise<void> {
    if (!imported || !previewIsCurrent || !viaSizingValid || busy) return;
    if (existingGeometry) {
      const replace = await confirm(
        `Replace the current imported ${coilType === "sensor" ? "sensor" : "motor"} geometry? Save the project first to keep the previous copy.`,
        { title: "Replace custom geometry", kind: "warning", okLabel: "Replace", cancelLabel: "Keep current" },
      );
      if (!replace) return;
    }
    if (coilType === "sensor") {
      sensor.setVia(false, viaDrill, viaAnnularRing);
      sensor.cadGeometry = imported.geometry;
    } else {
      config.num_layers = imported.geometry.layer_z_mm.length;
      config.min_via_drill_mm = viaDrill;
      config.min_via_annular_ring_mm = viaAnnularRing;
      projects.cadGeometry = imported.geometry;
    }
    if (imported.warnings.length > 0) {
      const more = imported.warnings.length > 3 ? ` (+${imported.warnings.length - 3} more)` : "";
      projects.notice = `Imported ${baseName(selectedPath ?? "CAD file")} with ${plural(imported.warnings.length, "warning")}: ${imported.warnings.slice(0, 3).join(" ")}${more}`;
    }
    onComplete(coilType);
  }

  async function useGeneratedGeometry(): Promise<void> {
    const useGenerated = await confirm(
      coilType === "sensor"
        ? "Discard imported geometry and switch back to the generated sensor?"
        : "Discard custom geometry and switch back to generated routing?",
      { title: "Use generated geometry", kind: "warning", okLabel: "Use generated", cancelLabel: "Keep import" },
    );
    if (!useGenerated) return;
    if (coilType === "sensor") sensor.cadGeometry = null;
    else projects.cadGeometry = null;
    onComplete(coilType);
  }
</script>

<div
  bind:this={backdropRef}
  class="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
  role="presentation"
  onclick={(event) => {
    if (event.target === event.currentTarget && !busy) onClose();
  }}
>
  <div
    bind:this={dialogRef}
    class="flex h-[calc(100dvh-2rem)] max-h-[900px] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50 focus:outline-none"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cad-import-title"
    tabindex="-1"
    onkeydown={(event) => {
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      event.stopPropagation();
      if (terminalTool.active) terminalTool.cancel();
      else if (selection.mode !== "pan") { selection.clear(); selection.setMode("pan"); }
      else if (measure.mode) { measure.mode = false; measure.clear(); }
      else onClose();
    }}
  >
    <header class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
      <h2 id="cad-import-title" class="text-sm font-semibold text-slate-100">Import CAD</h2>
      {#if selectedPath}
        <span class="truncate text-xs text-slate-400">{baseName(selectedPath)}</span>
      {/if}
    </header>

    <div class="import-layout min-h-0 flex-1">
      <aside class="import-settings space-y-3 overflow-y-auto overscroll-contain border-r border-slate-700 p-3" aria-label="Import settings">
      <section aria-label="CAD import options">
        <div class="space-y-2">
          <Field label="Coil type" for="cad-coil-type" helpLabel="About coil type"
            help="To import a different coil type, create a new file.">
            <Select id="cad-coil-type" value={coilType} disabled onChange={() => {}}
              options={[{ value: "motor", label: "Motor coil" }, { value: "sensor", label: "Sensor coil" }]} />
          </Field>
          <Field label="DXF units" for="cad-units" helpLabel="About DXF units"
            help="Auto reads DXF $INSUNITS and defaults to millimeters. Geometry is stored in millimeters.">
            <Select id="cad-units" ariaLabel="DXF units" value={unitsToMm} disabled={busy} options={DXF_UNITS}
              onChange={(value) => { unitsToMm = value; schedulePreviewRefresh(); }} />
          </Field>
          <Field label="Z tolerance" for="cad-z-tolerance" helpLabel="About Z tolerance"
            help="Groups nearby Z heights into copper layers and matches via ends. Lower if layers merge.">
            <TextField id="cad-z-tolerance" aria-label="Z tolerance (mm)" inputmode="decimal" unit="mm" mono
              value={zToleranceDraft} oninput={updateZTolerance} invalid={!zToleranceValid} disabled={busy} />
          </Field>
          <Field label="Trace width" for="cad-trace-width" helpLabel="About trace width"
            help="Leave blank to use widths from the DXF, or enter a value to override all traces.">
            <TextField id="cad-trace-width" aria-label="Trace width (mm)" inputmode="decimal" unit="mm" mono placeholder="Auto"
              value={traceWidthText} oninput={updateTraceWidth} invalid={!traceWidthValid} disabled={busy} />
          </Field>
          <Checkbox label="Simplify lines" ariaLabel="Simplify collinear lines on import" checked={simplifyLines} disabled={busy}
            help="Merge touching straight lines in the same coil and layer. Gaps are kept."
            onChange={(on) => { simplifyLines = on; schedulePreviewRefresh(); }} />
          <Disclosure title="Via sizes">
            <Field label="Via hole size" for="cad-via-drill" helpLabel="About via hole size"
              help="Drilled hole diameter, excluding the surrounding copper ring.">
              <TextField id="cad-via-drill" aria-label="Via hole size (mm)" inputmode="decimal" unit="mm" mono
                value={viaDrillText} oninput={updateViaDrill} disabled={busy} />
            </Field>
            <Field label="Annular ring width" for="cad-via-annular-ring" helpLabel="About annular ring width"
              help="Copper width on one side of the hole (a 0.075 mm ring adds 0.15 mm to outer via diameter).">
              <TextField id="cad-via-annular-ring" aria-label="Annular ring width (mm)" inputmode="decimal" unit="mm" mono
                value={viaAnnularRingText} oninput={updateViaAnnularRing} disabled={busy} />
            </Field>
            {#if !viaSizingValid}
              <Notice level="error">Via hole size and annular ring width must be positive.</Notice>
            {/if}
            <ViaSizingGuide holeMm={viaDrill} ringMm={viaAnnularRing} />
          </Disclosure>
        </div>
        {#if !geometryOptionsValid}
          <Notice level="error" class="mt-3">Trace width must be positive and Z tolerance must be 0 or greater.</Notice>
        {/if}
      </section>

      {#if error}
        <Notice level="error">{error}</Notice>
      {/if}

      {#if selectedPath && importFailed && error}
        <Field label="Copper layers" for="cad-retry-layer-count">
          <Select id="cad-retry-layer-count" value={selectedLayers} disabled={busy}
            options={config.layerOptions.map((layer) => ({ value: layer, label: `${layer} layers` }))}
            onChange={(layer) => { selectedLayersOverride = layer; schedulePreviewRefresh(); }} />
        </Field>
      {/if}

      {#if imported}
        <CadImportAssignments geometry={imported.geometry} {sourceLayerCoils} coils={previewCoils}
          {coilType} phases={config.phases} {busy} onAssignSourceLayer={assignSourceLayer} onGeometryChange={updateImportedGeometry} />
      {/if}
      </aside>
      <main class="flex min-h-0 min-w-0 flex-col overflow-hidden p-3">
      {#if imported}
        <section class="flex min-h-0 flex-1 flex-col gap-3" aria-label="CAD import preview">
          <GeometryEditingToolbar label="CAD import tools" geometry={imported.geometry} {selection} {measure} {terminalTool}
            disabled={busy || !previewIsCurrent} onSimplify={simplifyTool.simplify}
            onUndoSimplify={simplifyTool.canUndo ? simplifyTool.undo : undefined} simplifyNotice={simplifyTool.notice} />
          <div class="relative flex min-h-0 flex-1 overflow-hidden rounded-md border border-slate-700 bg-slate-950 pr-11">
          <PreviewFrame bind:frame={previewFrameRef} bind:width={previewWidth} bind:height={previewHeight}
            {gestures} {measure} interactive={terminalTool.active} label="CAD import preview">
            <CadImportCopperPreview geometry={imported.geometry} joined={joinedPreview} view={previewView}
              width={viewportWidth} height={viewportHeight} transform={worldTransform} panX={gestures.panX} panY={gestures.panY}
              {renderedStrokeWidth} {previewStrokeWidth} {viaPadRadius} {viaDrillRadius} {traceVisible} {coilColor} />
            <GeometryEditingOverlay geometry={imported.geometry} {selection} {terminalTool} showTerminals={previewView.showTerminals} markerRightInset={previewView.terminalPanelOpen ? 240 : 0} transform={worldTransform} panX={gestures.panX} panY={gestures.panY} width={viewportWidth} height={viewportHeight} isVisible={traceVisible} disabled={busy || !previewIsCurrent || measure.mode} />
            <PreviewMeasureOverlay {measure} transform={worldTransform} panX={gestures.panX} panY={gestures.panY} width={viewportWidth} height={viewportHeight} metresToWorld={1000} />
          </PreviewFrame>
            <div class="absolute inset-y-0 right-0 z-20 w-11">
            <PreviewSideRail
              label="CAD import layers"
              {terminalTool} onStartTerminals={startTerminals} terminalsDisabled={busy || !previewIsCurrent}
              geometry={imported.geometry} {selection} assignmentDisabled={busy || !previewIsCurrent || measure.mode || terminalTool.active}
              view={previewView}
              layers={previewLayers}
              coils={previewCoils.map((name, colorIdx) => ({ name, colorIdx }))}
              isCoilVisible={(name) => !coilHidden(name)}
              onToggleCoil={(name) => { hiddenCoils = { ...hiddenCoils, [name]: !coilHidden(name) }; }}
            />
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <PreviewLayerSlider view={previewView} layers={previewLayers} onSelect={(layer) => { hiddenCoils = {}; if (layer !== null && terminalTool.active) terminalTool.chooseLayer(layer); }} />
            <div class="ml-auto shrink-0">
            <PreviewZoomControls
              zoomLabel={gestures.zoomLabel}
              zoomInDisabled={gestures.zoomInDisabled}
              zoomOutDisabled={gestures.zoomOutDisabled}
              onZoomIn={gestures.zoomIn}
              onZoomOut={gestures.zoomOut}
              onResetZoom={gestures.zoomReset}
              onResetView={gestures.resetView}
            />
            </div>
          </div>
          {#if !previewIsCurrent}
            <p role="status" class="text-xs text-amber-200">{edited ? "Settings changed. Reimport to apply them (replaces segment edits)." : "Updating preview…"}</p>
          {/if}
          {#if imported.warnings.length > 0}
            <details class="max-h-28 shrink-0 overflow-y-auto rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <summary class="cursor-pointer font-medium">{plural(imported.warnings.length, "import warning")}</summary>
              <ul class="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-amber-200">
                {#each imported.warnings as warning (warning)}<li>{warning}</li>{/each}
              </ul>
            </details>
          {/if}
        </section>
      {:else if !busy && !error}
        <div class="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-slate-700 bg-slate-950/30 px-6 py-10 text-center">
          <p class="text-sm font-medium text-slate-200">Choose a DXF file to preview</p>
          <p class="mt-1 text-xs text-slate-400">Your current design stays unchanged until you import.</p>
          <Button variant="primary" class="mt-4" onclick={chooseCadFile} disabled={busy || !importSettingsValid}>Choose DXF…</Button>
        </div>
      {:else if busy}
        <div class="flex flex-1 items-center justify-center rounded-md border border-slate-700 bg-slate-950/50 px-4 py-5">
          <p class="text-sm text-slate-400">Loading DXF preview…</p>
        </div>
      {/if}
      </main>
    </div>

    {#if imported}
      <div class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-700 px-4 py-2 text-xs tabular-nums text-slate-400">
        {#if imported.source_units_mm != null}
          <span data-testid="cad-detected-units" title="Units read from the DXF $INSUNITS header.">Detected {imported.source_units_mm} mm/unit</span>
          <span aria-hidden="true">·</span>
        {/if}
        <span>
          {plural(imported.geometry.routing.segments.length, "line")}, {plural(imported.geometry.routing.curves.length, "arc")}, {plural(imported.geometry.routing.splines?.length ?? 0, "spline")}, {plural(imported.geometry.routing.vias.length, "via")}
        </span>
        <span aria-hidden="true">·</span>
        <span>{plural(imported.geometry.layer_z_mm.length, "copper layer")}</span>
      </div>
    {/if}
    <footer class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-3">
      <div class="flex flex-wrap gap-2">
        <Button onclick={onClose} disabled={busy}>Cancel</Button>
        {#if existingGeometry}
          <Button onclick={useGeneratedGeometry} disabled={busy}>Use generated geometry</Button>
        {/if}
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        {#if imported && previewIsCurrent && viaSizingValid}
          <Button onclick={chooseCadFile} disabled={busy}>Choose another file…</Button>
          <Button variant="primary" onclick={useImportedGeometry} disabled={busy}>Use this geometry</Button>
        {:else if selectedPath && importFailed && error && !refreshScheduled}
          <Button variant="primary" onclick={refreshPreview} disabled={busy || !importSettingsValid}>{busy ? "Retrying…" : "Retry import"}</Button>
          <Button onclick={chooseCadFile} disabled={busy}>Choose another file…</Button>
        {:else if selectedPath}
          {#if edited}<Button onclick={refreshPreview} disabled={busy || !importSettingsValid}>Reimport</Button>{:else}<span role="status" class="px-3 py-2 text-xs text-slate-400">Updating preview…</span>{/if}
        {:else if error}
          <Button variant="primary" onclick={chooseCadFile} disabled={busy || !importSettingsValid}>Choose DXF…</Button>
        {/if}
      </div>
    </footer>
  </div>
</div>

<style>
  .import-layout { display: grid; grid-template-columns: 17rem minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .import-settings :global(.via-guide) { grid-template-columns: minmax(0, 1fr) 5rem; gap: .5rem; }
  .import-settings :global(.via-inputs label) { flex-direction: column; align-items: flex-start; }
  .import-settings :global(.via-inputs input) { width: 100%; }
  @media (max-width: 640px) {
    .import-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 8rem) minmax(0, 1fr); }
    .import-settings { border-right: 0; border-bottom: 1px solid rgb(var(--slate-700)); }
  }
</style>

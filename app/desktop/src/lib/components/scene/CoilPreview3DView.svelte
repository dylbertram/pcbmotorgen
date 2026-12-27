<script lang="ts">
  import { fieldMaximum } from "../../visualization/simulationFieldGeometry";
  import { fieldSamplingGrid, type FieldDetail } from "../../visualization/fieldSampling";
  import Button from "../ui/Button.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import HelpTag from "../ui/HelpTag.svelte";
  import Notice from "../ui/Notice.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import SelectSetting from "../ui/SelectSetting.svelte";
  import { extent } from "../../utils/extent";
  import { Canvas } from "@threlte/core";
  import { WebGLRenderer } from "three";
  import type { CadGeometry } from "../../types";
  import { buildCoilScene, isViaVisible, viaPads, type NetSize } from "../../visualization/coilScene";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import CoilPreviewScene from "./CoilPreviewScene.svelte";
  import { untrack, onDestroy } from "svelte";
  import type { VisualizationInput, VisualizationRequest } from "../../types/simulationVisualization";
  import { SimulationVisualizationController, type VisualizationView } from "../../simulation/simulationVisualizationController";
  import { sampleSimulationVisualization } from "../../ipc/simulationVisualization";
  import { FIELD_PALETTE, HEAT_PALETTE, mapCopperLoss } from "../../visualization/visualizationGeometry";
  import type { FieldStyle } from "../../visualization/simulationFieldGeometry";
  import type { DcWindingFieldResult } from "../../types/dcCoupling";
  import QualifiedCoilFieldControls from "./QualifiedCoilFieldControls.svelte";
  import { combineVisualizationFields } from "../../visualization/combineVisualizationFields";
  import { placedCopperGeometry } from "../../pcb/copperLayerPlacement";
  import { computePcbBody } from "../../pcb/pcbBody";
  import { errorMessage } from "../../utils/errorMessage";
  import type { SpatialMeasure } from "../../measure/spatialMeasure.svelte";
  import ZoomWindowOverlay from "../preview/ZoomWindowOverlay.svelte";
  import type { PcbStackupMm } from "../../pcb/pcbStackup";
  import type { TopCameraTransform } from "../../visualization/fitCoilCamera";
  import type { AxisCamera } from "../../visualization/viewCube";
  import type { ViewCubeBridge } from "../../visualization/viewCubeBridge.svelte";
  import type { Snippet } from "svelte";

  let { geometry: sourceGeometry, pcbThicknessMm, pcbStackup = null, copperThicknessMm = { outer: .035, inner: .035 }, viaSizeMm = {diameter:.4,drill:.2}, netSizesMm, view, isVisible = () => true, showTerminals = true, simulation = null, measure = null, topCamera = null, visibleCopperKeys = null, onRenderStatus, onFieldSettings, onCameraSnapshot, orbitCommand = { id: 0, dTheta: 0, dPhi: 0 }, viewCube = null }: {
    onFieldSettings?: (settings: Snippet | null) => void;
    onCameraSnapshot?: (camera: AxisCamera | null) => void;
    orbitCommand?: { id: number; dTheta: number; dPhi: number };
    viewCube?: ViewCubeBridge | null;
    geometry: CadGeometry | null;
    pcbThicknessMm: number;
    pcbStackup?: PcbStackupMm | null;
    viaSizeMm?: {diameter:number;drill:number;plating?:number};
    netSizesMm?: Map<string, NetSize>;
    topCamera?: TopCameraTransform | null;
    visibleCopperKeys?: Set<string> | null;
    onRenderStatus?: (available:boolean)=>void;
    copperThicknessMm?: { outer: number; inner: number };
    view: CoilPreviewViewState;
    isVisible?: (coil: string, layer: number) => boolean;
    showTerminals?: boolean;
    simulation?: VisualizationInput | null;
    measure?: SpatialMeasure | null;
  } = $props();

  const placement = $derived.by(() => {
    try { return { geometry: sourceGeometry ? placedCopperGeometry(sourceGeometry, pcbThicknessMm, pcbStackup) : null, error: "" }; }
    catch (error) { return { geometry: null, error: errorMessage(error) }; }
  });
  const geometry = $derived(placement.geometry);
  let scene = $derived(buildCoilScene(geometry, { ...copperThicknessMm, layers: pcbStackup?.copper_mm }, netSizesMm));
  const board = $derived(geometry && scene ? computePcbBody(geometry, scene, pcbThicknessMm, pcbStackup ? 0 : undefined) : null);
  $effect(() => { void geometry; untrack(() => measure?.clear()); });
  let paths = $derived(scene?.paths.filter(p => view.isLayerVisible(p.layer) && isVisible(p.net, p.layer) && (!visibleCopperKeys || visibleCopperKeys.has(p.key))) ?? []);
  let vias = $derived(view.showVias ? scene?.vias.filter(v =>
    isViaVisible(v, layer => view.isLayerVisible(layer), isVisible)) ?? [] : []);
  const pads = $derived(scene && view.showVias
    ? viaPads(scene, paths, viaSizeMm.diameter * scene.scale, (net, layer) => view.isLayerVisible(layer) && isVisible(net, layer))
    : []);
  let terminals = $derived(showTerminals && view.showTerminals ? scene?.terminals.filter(t => view.isLayerVisible(t.layer) && isVisible(t.net, t.layer)) ?? [] : []);
  let windowCommand = $state<{ id: number; a: [number, number]; b: [number, number] }>({ id: 0, a: [0, 0], b: [1, 1] });
  let cameraSnapshot = $state<{ position: number[]; target: number[]; up: number[]; zoom: number } | null>(null);
  let glAvailable = $state<boolean | null>(null);
  let contextLost = $state(false);
  let contextRestoreCount = $state(0);

  // Release the browser WebGL context slot immediately on intentional unmount
  // without firing the fallback UI, while keeping real runtime context-loss handling intact.
  function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
    const renderer = new WebGLRenderer({
      canvas,
      powerPreference: "high-performance",
      antialias: true,
      alpha: true,
    });
    contextLost = false;
    viewCube?.setContextLost(false);
    let disposing = false;
    const handleContextLost = (event: Event) => {
      if (disposing) return;
      event.preventDefault();
      contextLost = true;
      glAvailable = false;
      viewCube?.setContextLost(true);
      onCameraSnapshot?.(null);
      onRenderStatus?.(false);
    };
    const handleContextRestored = () => {
      if (disposing) return;
      contextLost = false;
      glAvailable = true;
      contextRestoreCount += 1;
      viewCube?.setContextLost(false);
      if (cameraSnapshot) onCameraSnapshot?.(cameraSnapshot);
      onRenderStatus?.(true);
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);

    const originalDispose = renderer.dispose.bind(renderer);
    renderer.dispose = () => {
      if (disposing) return;
      disposing = true;
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      originalDispose();
      try {
        const gl = renderer.getContext();
        if (!gl.isContextLost()) {
          gl.getExtension("WEBGL_lose_context")?.loseContext();
        }
      } catch {
        // Ignore if the browser already reclaimed or disabled the context.
      }
    };
    return renderer;
  }
  const mode = $derived(view.overlayMode);
  let density = $state<FieldDetail>("standard");
  let opacity = $state(.8);
  let fieldStyle = $state<FieldStyle>("lines-slice");
  let sliceFraction = $state(.5);
  let sectionView = $state(false);
  let legendsOpen = $state(false);
  let fieldSource = $state("coils");
  let phaseAngle = $state(0);
  let sampleRevision = $state(0);
  let coilField = $state<DcWindingFieldResult | null>(null);
  let showMagnets = $state(true);
  let includeMagnets = $state(false);
  let magnetContribution = $state.raw<VisualizationView>({ phase: "idle", report: null, error: null });
  const magnetController = new SimulationVisualizationController(sampleSimulationVisualization, next => { magnetContribution = next; });
  let visualization = $state.raw<VisualizationView>({ phase: "idle", report: null, error: null });
  const controller = new SimulationVisualizationController(sampleSimulationVisualization, next => { visualization = next; });
  const field = $derived.by(() => {
    if (!simulation || view.viewMode === "top") return null;
    if (mode !== "fields" && mode !== "both") return null;
    if (fieldSource === "coils") return visualization.report?.field ?? null;
    if (fieldSource === "pm") return includeMagnets ? visualization.report?.field ?? null : null;
    if (!coilField) return null;
    if (!includeMagnets) return coilField.field;
    const pm = magnetContribution.report?.field;
    return pm ? combineVisualizationFields(coilField.field, pm) : null;
  });
  // Visible solids are independent of the selected field and its availability.
  const visibleMagnets = $derived(simulation && showMagnets && view.viewMode !== "top" ? Array.from({ length: simulation.config.magnet_count }, (_, i) => ({
    center_m: [simulation.moverPositionM + i * simulation.config.magnet_pitch_m, simulation.config.board_width_m / 2,
      simulation.config.air_gap_m + simulation.config.magnet_height_m / 2] as [number, number, number],
    size_m: [simulation.config.magnet_width_m, simulation.config.magnet_cross_width_m, simulation.config.magnet_height_m] as [number, number, number], positive_z: i % 2 === 0,
  })) : []);
  const heatMapping = $derived.by(() => {
    const heat = simulation ? visualization.report?.heat : null;
    if (!heat || !geometry) return { values: null, power: null, error: null };
    try { return { values: mapCopperLoss(geometry, heat, "linear"), power: mapCopperLoss(geometry, heat), error: null }; }
    catch (error) { return { values: null, power: null, error: String(error) }; }
  });
  const maximumField = $derived(field ? fieldMaximum(field) : 0);
  // The magnets' own field moves with them unchanged, so one result slides
  // along with the mover. Any other source is drawn where it was sampled.
  const fieldShiftM = $derived(field && simulation && field.method === "analytical-pm-only-xyz" && field.magnets.length
    ? simulation.moverPositionM - field.magnets[0].center_m[0] : 0);
  const sliceYmm = $derived.by(() => {
    if (!field) return null;
    const [low, high] = extent(field.samples.map(p => p.position_m[1]));
    return (low + sliceFraction * (high - low)) * 1000;
  });
  const fieldDescription = $derived(fieldStyle === "arrows" ? "3D sample arrows"
    : fieldStyle === "lines-3d" ? "3D field lines (interpolated XYZ)"
    : fieldStyle === "slice" ? "XZ slice (full |B|)"
    : "XZ-projected Bx/Bz lines (color = full |B|)");
  // Passed on its own so the copper is not rebuilt whenever the mapping object is.
  const heatValues = $derived(heatMapping.values);
  const maximumHeat = $derived(heatValues ? Math.max(0, extent(heatValues.values())[1]) : 0);
  const visibleHeat = $derived(heatMapping.power ? [...paths, ...vias].reduce((sum, p) => sum + (heatMapping.power?.get(p.key) ?? 0), 0) : 0);

  // The mover position is left out on purpose: it only matters when moving
  // magnets are combined with coils that stay put.
  const designKey = $derived(simulation ? JSON.stringify([simulation.config, simulation.drive]) : null);
  const importedGeometry = $derived(simulation?.cadGeometry ?? null);
  const sampledPosition = $derived(fieldSource === "coils" && includeMagnets && mode !== "heat" ? simulation?.moverPositionM ?? null : null);
  $effect.pre(() => {
    // Immutable snapshots bind every physical/current/pose input. Opacity and
    // display controls do not resample physics. Edits clear colors now.
    void designKey; void sampledPosition;
    const cad = $state.snapshot(importedGeometry) as VisualizationInput["cadGeometry"];
    const input = untrack(() => simulation ? { ...($state.snapshot({ ...simulation, cadGeometry: null }) as VisualizationInput), cadGeometry: cad } : null);
    const physical = geometry ? $state.snapshot(geometry) : null;
    const selected = mode, detail = density, source = fieldSource, pmEnabled = includeMagnets, angle = phaseAngle;
    void sampleRevision;
    untrack(() => controller.invalidate());
    if (!input || !physical || selected === "off") return;
    if (source === "coils" && selected !== "heat" && !Number.isFinite(angle)) {
      untrack(() => { visualization = { phase: "failed", report: null, error: "Enter a valid electrical angle in degrees." }; });
      return;
    }
    if (source === "qualified" && selected === "fields") return;
    if (source === "pm" && !pmEnabled && selected === "fields") return;
    const positions = [...physical.routing.segments.flatMap(s => [s.start, s.end]), ...physical.routing.curves.flatMap(c => [c.start, c.mid, c.end])];
    if (!positions.length) return;
    const millimetres = (range: [number, number]) => range.map(v => v * .001) as [number, number];
    const field_source = source === "coils" ? pmEnabled ? "coils-and-pm" : "coils" : "pm";
    const request: VisualizationRequest = { request_id: crypto.randomUUID(), mover_position_m: input.moverPositionM,
      ...fieldSamplingGrid({ source: field_source, moverPositionM: input.moverPositionM, pitchM: input.config.magnet_pitch_m,
        magnetCount: input.config.magnet_count, magnetWidthM: input.config.magnet_width_m, magnetTopM: input.config.air_gap_m + input.config.magnet_height_m,
        copper: { x: millimetres(extent(positions.map(p => p.x))), y: millimetres(extent(positions.map(p => p.y))), zMin: Math.min(...physical.layer_z_mm) * .001 }, detail }),
      phase_peak_a: input.config.max_current_a, field_source, phase_angle_deg: source === "coils" && selected !== "heat" ? angle : 0,
      fields: (source === "coils" || (source === "pm" && pmEnabled)) && (selected === "fields" || selected === "both"), heat: selected === "heat" || selected === "both" };
    const timer = setTimeout(() => { void controller.sample(input, request); }, 150);
    return () => { clearTimeout(timer); controller.invalidate(); };
  });
  $effect.pre(() => {
    const input = simulation ? $state.snapshot(simulation) : null;
    const coil = coilField ? $state.snapshot(coilField) : null;
    const enabled = includeMagnets && fieldSource === "qualified" && (mode === "fields" || mode === "both");
    untrack(() => magnetController.invalidate());
    if (!enabled || !input || !coil) return;
    const request: VisualizationRequest = { request_id: crypto.randomUUID(), mover_position_m: input.moverPositionM,
      ...coil.sampling, phase_peak_a: input.config.max_current_a, fields: true, heat: false };
    void magnetController.sample(input, request);
    return () => magnetController.invalidate();
  });
  onDestroy(() => { controller.invalidate(); magnetController.invalidate(); });
  // Clear XZ section lock when user picks a cube corner or orbits from the cube.
  let lastIsoPresetId = 0;
  let lastOrbitId = 0;
  $effect(() => {
    const isoId = view.isoPreset.id;
    const orbId = orbitCommand.id;
    if (isoId !== lastIsoPresetId || orbId !== lastOrbitId) {
      lastIsoPresetId = isoId;
      lastOrbitId = orbId;
      sectionView = false;
    }
  });
  // The right rail renders these controls against this same mounted renderer.
  // Register only the snippet identity, never sampling state or display inputs.
  $effect(() => {
    onFieldSettings?.(fieldSettingsContent);
    return () => onFieldSettings?.(null);
  });
</script>

{#snippet fieldSettingsContent()}
  {#if simulation}
    <div class="overlay-control-fields space-y-3 p-3 text-xs text-slate-300" role="group" aria-label="3D simulation overlays">
      <div class="space-y-2">
        <SelectSetting label="Overlay" ariaLabel="3D simulation overlay" stacked value={mode} onChange={(value) => view.chooseOverlayMode(value)}
          options={[{ value: "off", label: "Off" }, { value: "fields", label: "Magnetic fields" }, { value: "heat", label: "Copper loss" }, { value: "both", label: "Fields & loss" }] as const} />
        <Checkbox label="Show magnets in 3D" bind:checked={showMagnets} />
      </div>
      {#if mode === "fields" || mode === "both"}
        <PanelSection title="Source">
          <SelectSetting label="Calculate B" ariaLabel="Magnetic field source" stacked value={fieldSource} onChange={(value) => { fieldSource = value; if (value === "pm") includeMagnets = true; }}
            options={[{ value: "coils", label: "Coils (routed estimate)" }, { value: "qualified", label: "Coils (audited copper)" }, { value: "pm", label: "Permanent magnets" }] as const} />
          <Checkbox label="Include magnets in B-field" bind:checked={includeMagnets} />
          {#if fieldSource !== "qualified"}
            <SelectSetting label="Detail" ariaLabel="Field sample density" stacked value={density} onChange={(value) => (density = value)}
              options={[{ value: "standard", label: "Standard" }, { value: "fine", label: "Fine (slower)" }] as const} />
            {#if fieldSource === "coils"}
              <NumberSetting label="Electrical angle" unit="°" ariaLabel="Coil field electrical angle" min={-360} max={360} step={15}
                value={phaseAngle} onCommit={(value) => (phaseAngle = value)} onInvalid={() => (phaseAngle = NaN)} />
              <p class="control-hint flex items-start justify-between gap-1">
                <span>Routed estimate at {simulation.config.max_current_a} A peak (not audited FEM).</span>
                <HelpTag label="About routed coil estimate" tip="Sorted phase nets use cos(θ − 360° k/N), input to output. Excludes external leads and return wiring." />
              </p>
            {/if}
            <Button variant="primary" disabled={visualization.phase === "loading"} onclick={() => sampleRevision++}>Sample field</Button>
          {/if}
        </PanelSection>
        <PanelSection title="Display">
          <SelectSetting label="Rendering" ariaLabel="Field rendering style" stacked value={fieldStyle} onChange={(value) => (fieldStyle = value)}
            options={[{ value: "lines-slice", label: "Lines + slice" }, { value: "lines", label: "Projected lines" }, { value: "slice", label: "Magnitude slice" }, { value: "lines-3d", label: "3D field lines" }, { value: "arrows", label: "3D sample arrows" }] as const} />
          <p class="control-hint">Display interpolation only.</p>
          {#if fieldStyle !== "arrows"}
            <label class="range-control"><span>{fieldStyle === "lines-3d" ? "Seed plane Y" : "Slice Y"}</span><output aria-label="Field slice readout">{sliceYmm === null ? `${Math.round(sliceFraction * 100)}%` : `${sliceYmm.toFixed(2)} mm`}</output>
              <input aria-label="Field slice position" aria-valuetext={sliceYmm === null ? `${Math.round(sliceFraction * 100)}%` : `${sliceYmm.toFixed(2)} millimeters, ${Math.round(sliceFraction * 100)}%`} type="range" min="0" max="1" step="0.01" bind:value={sliceFraction} class="accent-emerald-400" />
            </label>
          {/if}
          <label class="range-control"><span>Opacity</span><output>{Math.round(opacity * 100)}%</output><input aria-label="Field overlay opacity" type="range" min="0.15" max="1" step="0.05" bind:value={opacity} class="accent-emerald-400" /></label>
          <Button aria-pressed={sectionView} onclick={() => sectionView = !sectionView}>XZ section view</Button>
        </PanelSection>
        {#if fieldSource === "qualified" && geometry}
          <Disclosure title="Audited DC coil source" open={!coilField}>
            <QualifiedCoilFieldControls input={simulation} {geometry} active={view.viewMode !== "top"} onResult={value => { coilField = value; }} />
          </Disclosure>
        {/if}
      {/if}
    </div>
  {:else}<p class="p-3 text-xs text-slate-400">Generate motor geometry to configure fields and losses.</p>{/if}
{/snippet}

<div class="coil-3d relative h-full w-full bg-slate-900" role="img" aria-label={`Coil preview — ${view.viewMode}`}
  data-testid={`coil-${view.viewMode}`} data-renderer={glAvailable === false ? "canvas2d-fallback" : "shared-three"} data-layers={geometry?.layer_z_mm.filter((_, i) => view.isLayerVisible(i)).length ?? 0}
  data-layer-z-mm={JSON.stringify(geometry?.layer_z_mm ?? [])} data-pcb-thickness-mm={pcbThicknessMm}
  data-trace-width-mm={scene ? scene.width / scene.scale : 0} data-trace-width-px={view.traceMode === "centerlines" ? 1 : (scene?.width ?? 0) * (cameraSnapshot?.zoom ?? 0)} data-via-diameter-mm={viaSizeMm.diameter} data-via-drill-mm={viaSizeMm.drill}
  data-segments={paths.length} data-vias={vias.length} data-via-pads={vias.length ? pads.length : 0} data-terminals={terminals.length} data-trace-mode={view.traceMode} data-pcb-visible={view.showPcb} data-copper-section="rectangular" data-measure-points={measure?.p2 ? 2 : measure?.p1 ? 1 : 0} data-measure-mm={measure?.distanceMm ?? ""} data-camera={cameraSnapshot ? JSON.stringify(cameraSnapshot) : ""}
  data-field-samples={field?.samples.length ?? 0} data-field-shift-mm={(fieldShiftM * 1000).toFixed(3)} data-visible-magnets={visibleMagnets.length} data-include-magnets={includeMagnets} data-field-source={fieldSource} data-field-style={fieldStyle} data-field-slice={sliceFraction} data-heat-unit="W/m" data-legends-open={legendsOpen} data-heat-paths={heatMapping.values?.size ?? 0} data-visualization-state={visualization.phase}>
  {#if scene}
    <svelte:boundary onerror={() => { glAvailable=false; onCameraSnapshot?.(null); onRenderStatus?.(false); }}>
      <Canvas renderMode="on-demand" {createRenderer}>
         <CoilPreviewScene {scene} {paths} {vias} {pads} viaSize={{diameter:viaSizeMm.diameter*scene.scale,drill:viaSizeMm.drill*scene.scale,plating:(viaSizeMm.plating ?? .025)*scene.scale}} {terminals} reset={view.cameraReset} fit={view.cameraFit} command={view.cameraCommand} {windowCommand} {orbitCommand} isoPreset={view.isoPreset} orbitFromCurrent={view.orbitFromCurrent} onOrbitStarted={() => { view.orbitFromCurrent = false; }} {board} {measure} {topCamera} viewMode={view.viewMode} {contextLost} {contextRestoreCount} onCamera={snapshot => {cameraSnapshot = snapshot; if(view.viewMode !== "top") view.spatialZoom=snapshot.zoom/snapshot.fitZoom; if (!contextLost) { onCameraSnapshot?.(snapshot); glAvailable=true; onRenderStatus?.(true); }}} showPcb={view.showPcb} traceMode={view.traceMode}
           {field} {fieldShiftM} heat={heatValues} {opacity} {fieldStyle} {sliceFraction} {sectionView} magnets={visibleMagnets} {viewCube} />
      </Canvas>
      {#snippet failed()}
        <div class="pointer-events-none absolute bottom-2 left-2 right-2 text-xs text-slate-400" role="status">
          {view.viewMode === "top" ? "WebGL unavailable. Using the 2D fallback." : "3D rendering unavailable. Switch to Top-down."}
        </div>
      {/snippet}
    </svelte:boundary>
    {#if view.zoomWindow && view.viewMode !== "top"}
      <ZoomWindowOverlay onCancel={() => view.zoomWindow = false} onFit={(a, b) => { windowCommand = { id: windowCommand.id + 1, a, b }; view.zoomWindow = false; }} />
    {/if}
    {#if view.viewMode !== "top"}
    {#if simulation}
      {#if mode !== "off"}
        <div class="overlay-legends pointer-events-none absolute left-2 right-3 flex flex-wrap gap-2 overflow-y-auto text-[11px]" aria-label="Simulation overlay legend">
          {#if visualization.phase === "loading"}<Notice level="info" class="max-w-sm bg-slate-900/95">Sampling design…</Notice>{/if}
          {#if visualization.error}<Notice level="warning" class="max-w-sm bg-slate-900/95">{visualization.error}</Notice>{/if}
          {#if magnetContribution.phase === "loading"}<Notice level="info" class="max-w-sm bg-slate-900/95">Sampling magnet field…</Notice>{/if}
          {#if magnetContribution.error}<Notice level="warning" class="max-w-sm bg-slate-900/95">Combined field unavailable: {magnetContribution.error}</Notice>{/if}
          {#if fieldSource === "pm" && !includeMagnets}<Notice level="info" class="max-w-sm bg-slate-900/95">No active field source. Enable "Include magnets in B-field" or pick a coil source.</Notice>{/if}
          {#if fieldSource === "qualified" && (mode === "fields" || mode === "both") && !coilField}<Notice level="info" class="max-w-sm bg-slate-900/95">Audited fields require a matching qualified source. Select one in Fields &amp; losses, or use Coils (routed estimate).</Notice>{/if}
          {#if visualization.report?.heat_unavailable_reason || heatMapping.error}
            <Notice level="warning" class="max-w-md bg-slate-900/95">Copper loss unavailable: {heatMapping.error ?? visualization.report?.heat_unavailable_reason}</Notice>
          {/if}
          <div class="compact-overlay-toggle pointer-events-auto w-full rounded border border-slate-700 bg-slate-900/95 p-1 text-slate-300">
            <p>{mode === "heat" ? "Loss (W/m), not temperature" : `${fieldSource !== "pm" ? includeMagnets ? "Coils + PM, free-space sum" : fieldSource === "coils" ? "Routed coil estimate" : "Audited DC coil-current" : "PM-only"} field · |B| in T${mode === "both" ? " · Loss (W/m)" : ""}`}</p>
            <button type="button" aria-expanded={legendsOpen} onclick={() => legendsOpen = !legendsOpen}>Legend &amp; limits</button>
          </div>
          <div class="overlay-legends-body pointer-events-auto flex flex-wrap gap-2">
          {#if field}
            <div class="max-w-64 space-y-1 rounded border border-slate-700 bg-slate-900/95 p-2 text-slate-300" aria-label="Magnetic field legend">
              <p>{fieldSource !== "pm" ? includeMagnets ? "Coils + magnets, free-space sum" : "Coil-current" : "PM"} field |B| (T)</p><div class="h-1.5 rounded" style:background={`linear-gradient(to right, ${FIELD_PALETTE.join(",")})`}></div>
              <p class="flex justify-between font-mono tabular-nums"><span>0 T</span><span>{maximumField.toPrecision(3)} T</span></p>
              <p>{fieldDescription}</p>
              {#if fieldSource === "coils"}
                <p>Routed estimate, {simulation.config.max_current_a} A peak, {phaseAngle}° electrical.</p>
                <Disclosure title="Routed-current model limits">
                  <ul class="list-disc space-y-0.5 pl-4">
                    <li>Biot-Savart on active traces, arc chords, and vias (core radius = ½ trace width).</li>
                    <li>Excludes external leads, terminal buses, and return wiring.</li>
                    <li>No magnetic-material response, audited FEM accuracy, or holding-force claim.</li>
                    <li>{includeMagnets ? "Analytical PM vectors added in free space." : "No magnet contribution."}</li>
                  </ul>
                </Disclosure>
              {:else if fieldSource === "qualified"}
                {#if includeMagnets}<p>Free-space vector sum at identical XYZ points (no material reaction or coupled FEM).</p>{/if}
                <p>{coilField?.loop_current_a} A audited DC loop with declared return. {Object.entries(coilField?.phase_currents_a ?? {}).map(([net, amps]) => `${net}: ${amps} A`).join(", ")}</p>
                <Disclosure title="Finite-copper coil-field limits">
                  <ul class="list-disc space-y-0.5 pl-4">
                    <li>Direct exterior integration of the exact audited finite-copper DC loop ({includeMagnets ? "analytical PM added in free space" : "no magnet contribution"}).</li>
                    <li>No material reaction, independent AC phase drive, wire substitute, or newly qualified refinement.</li>
                    <li>XZ lines project Bx/Bz (purely normal fields omit lines); colors use full |B|; 3D lines follow XYZ; seed density ≠ flux density.</li>
                    <li>Loss uses a separate cycle-average model; hiding magnets does not change values.</li>
                  </ul>
                </Disclosure>
              {:else}
                <Disclosure title="PM-only model limits">
                  <ul class="list-disc space-y-0.5 pl-4">
                    <li>Analytical permanent magnets only. No winding or nonlinear material response.</li>
                    <li>XZ lines project Bx/Bz (purely normal fields omit lines); colors use full |B|; 3D lines follow XYZ and stop at magnets or boundary.</li>
                    <li>Seed density ≠ flux density; display interpolation adds no physical resolution.</li>
                  </ul>
                </Disclosure>
              {/if}
            </div>
          {/if}
          {#if heatMapping.values && visualization.report?.heat}
            <div class="max-w-72 space-y-1 rounded border border-slate-700 bg-slate-900/95 p-2 text-slate-300" aria-label="Copper loss legend">
              <p>Copper loss (W/m)</p><div class="h-1.5 rounded" style:background={`linear-gradient(to right, ${HEAT_PALETTE.join(",")})`}></div>
              <p class="flex justify-between font-mono tabular-nums"><span>0 W/m</span><span>{maximumHeat.toPrecision(3)} W/m</span></p>
              <p class="tabular-nums">Total {visualization.report.heat.total_loss_w.toPrecision(4)} W · Visible {visibleHeat.toPrecision(4)} W</p>
              <p class="tabular-nums">Cycle-average I²R · {visualization.report.heat.phase_peak_a} A peak / {visualization.report.heat.phase_rms_a.toPrecision(3)} A RMS per phase.</p>
              <Disclosure title="Loss estimate, not a temperature map">
                <ul class="list-disc space-y-0.5 pl-4">
                  <li>Branch W/m (arc chords and vias) at {visualization.report.heat.winding_temperature_c} °C; bends omit current crowding.</li>
                  <li>Grey copper has no mapped branch result.</li>
                  <li>Does not predict temperature, hot spots, 3D contact/finite-volume current, or housing heating.</li>
                </ul>
              </Disclosure>
            </div>
          {/if}
          </div>
        </div>
      {/if}
    {/if}
    <div class="layer-depths pointer-events-none absolute right-12 top-2 text-right font-mono text-[11px] text-slate-400" class:simulation-depths={simulation !== null}>
      {#each geometry?.layer_z_mm ?? [] as z, idx (idx)}
        {#if view.isLayerVisible(idx)}<div>L{idx + 1} · {z.toFixed(2)} mm</div>{/if}
      {/each}
    </div>
    {/if}
  {:else}
    <div class="flex h-full items-center justify-center p-4 text-sm text-slate-500" role="status">{placement.error || "Waiting for valid coils…"}</div>
  {/if}
</div>

<style>
  .coil-3d { container-type: size; }
  .overlay-legends { bottom: calc(0.5rem + var(--coil-overlay-inset, 0px)); max-height: 40cqh; right: auto; max-width: min(26rem, calc(100% - 1rem)); }
  .layer-depths { right: 6.75rem; }
  .control-hint { color: rgb(var(--slate-400)); font-size: 0.6875rem; line-height: 1.45; }
  .range-control { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.25rem 0.5rem; }
  .range-control input { grid-column: 1 / -1; width: 100%; min-width: 0; height: 1.25rem; }
  .range-control output { font-variant-numeric: tabular-nums; color: rgb(var(--slate-200)); }
  .simulation-depths { display: none; }
  .compact-overlay-toggle { display: none; line-height: 1.4; }
  .compact-overlay-toggle button { padding: .25rem; font-size: inherit; line-height: 1.2; }
  @container (max-width: 520px) {
    .overlay-legends { top: var(--coil-cube-inset, 8rem); bottom: auto; left: .5rem; right: .5rem; max-width: none; max-height: 45cqh; }
    .coil-3d[data-legends-open="true"] .overlay-legends { left: .5rem; top: calc(var(--coil-cube-inset, 8rem) + 2rem); z-index: 30; }
    .compact-overlay-toggle { display: block; }
    .compact-overlay-toggle p { display: none; }
    .compact-overlay-toggle button { width: 100%; min-height: 2rem; }
    .overlay-legends-body { display: none; }
    .coil-3d[data-legends-open="true"] .overlay-legends-body { display: flex; }
    .layer-depths { display: none; }
  }
  button { padding: 0.25rem 0.5rem; border-radius: 0.25rem; font-size: 0.75rem; }
  button:focus-visible { outline: 2px solid #10b981; }
</style>

<script lang="ts">
  import { fieldMaximum } from "../../visualization/simulationFieldGeometry";
  import { fieldSamplingGrid, type FieldDetail } from "../../visualization/fieldSampling";
  import Button from "../ui/Button.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import NumberSetting from "../ui/NumberSetting.svelte";
  import SelectSetting from "../ui/SelectSetting.svelte";
  import { extent } from "../../utils/extent";
  import { Canvas } from "@threlte/core";
  import type { CadGeometry } from "../../types";
  import { buildCoilScene, isViaVisible, viaPads, type NetSize } from "../../visualization/coilScene";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import CoilPreviewScene from "./CoilPreviewScene.svelte";
  import { untrack, onDestroy } from "svelte";
  import type { VisualizationInput, VisualizationMode, VisualizationRequest } from "../../types/simulationVisualization";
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
  import ViewportAxes from "./ViewportAxes.svelte";
  import type { Snippet } from "svelte";

  let { geometry: sourceGeometry, pcbThicknessMm, pcbStackup = null, copperThicknessMm = { outer: .035, inner: .035 }, viaSizeMm = {diameter:.4,drill:.2}, netSizesMm, view, isVisible = () => true, showTerminals = true, simulation = null, measure = null, topCamera = null, visibleCopperKeys = null, onRenderStatus, onFieldSettings, axisRightInset = 0 }: {
    onFieldSettings?: (settings: Snippet | null) => void;
    geometry: CadGeometry | null;
    pcbThicknessMm: number;
    pcbStackup?: PcbStackupMm | null;
    viaSizeMm?: {diameter:number;drill:number;plating?:number};
    netSizesMm?: Map<string, NetSize>;
    topCamera?: TopCameraTransform | null;
    visibleCopperKeys?: Set<string> | null;
    onRenderStatus?: (available:boolean)=>void;
    axisRightInset?: number;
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
  let mode = $state<VisualizationMode>("fields");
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
  const fieldDescription = $derived(fieldStyle === "arrows" ? "Native XYZ sample arrows"
    : fieldStyle === "lines-3d" ? "3D trajectories through interpolated XYZ samples"
    : fieldStyle === "slice" ? "XZ slice colored by full |B|"
    : "XZ-projected Bx/Bz lines; color shows full |B|");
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
      untrack(() => { visualization = { phase: "failed", report: null, error: "Enter a finite electrical angle in degrees." }; });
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
  $effect(() => {
    if (!view.fieldOverlayRequest) return;
    untrack(() => {
      if (mode === "off") mode = "fields";
    });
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
    <div class="overlay-control-fields text-xs text-slate-300" role="group" aria-label="3D simulation overlays">
      <SelectSetting label="Overlay" ariaLabel="3D simulation overlay" stacked value={mode} onChange={(value) => (mode = value)}
        options={[{ value: "off", label: "Off" }, { value: "fields", label: "Magnetic fields" }, { value: "heat", label: "Copper heat / loss" }, { value: "both", label: "Fields and heat" }] as const} />
      <Checkbox label="Show magnets in 3D" bind:checked={showMagnets} />
      {#if mode === "fields" || mode === "both"}
        <fieldset class="control-section"><legend>Source</legend>
          <SelectSetting label="Calculate B" ariaLabel="Magnetic field source" stacked value={fieldSource} onChange={(value) => { fieldSource = value; if (value === "pm") includeMagnets = true; }}
        options={[{ value: "coils", label: "Coil currents, routed estimate" }, { value: "qualified", label: "Coil currents, audited copper" }, { value: "pm", label: "Permanent magnets only" }] as const} />
          <Checkbox label="Include magnets in B-field" bind:checked={includeMagnets} />
          {#if fieldSource !== "qualified"}
            <SelectSetting label="Detail" ariaLabel="Field sample density" stacked value={density} onChange={(value) => (density = value)}
        options={[{ value: "standard", label: "Standard" }, { value: "fine", label: "Fine, slower" }] as const} />
            {#if fieldSource === "coils"}
              <NumberSetting label="Electrical angle" unit="°" ariaLabel="Coil field electrical angle" min={-360} max={360} step={15}
                value={phaseAngle} onCommit={(value) => (phaseAngle = value)} onInvalid={() => (phaseAngle = NaN)} />
              <p class="control-hint">Active copper at {simulation.config.max_current_a} A phase peak. Sorted phase nets use cos(θ − 360° k/N), input to output. External leads and return wiring omitted. Estimate, not audited FEM.</p>
            {/if}
            <Button variant="primary" disabled={visualization.phase === "loading"} onclick={() => sampleRevision++}>Sample active geometry</Button>
          {/if}
        </fieldset>
        <fieldset class="control-section"><legend>Display</legend>
          <SelectSetting label="Rendering" ariaLabel="Field rendering style" stacked value={fieldStyle} onChange={(value) => (fieldStyle = value)}
        options={[{ value: "lines-slice", label: "Projected lines + slice" }, { value: "lines", label: "Projected lines" }, { value: "slice", label: "Magnitude slice" }, { value: "lines-3d", label: "3D field lines" }, { value: "arrows", label: "3D sample arrows" }] as const} />
          <p class="control-hint">{fieldDescription}. Display interpolation only.</p>
          {#if fieldStyle !== "arrows"}
            <label class="range-control"><span>{fieldStyle === "lines-3d" ? "Seed plane Y" : "Slice Y"}</span><output aria-label="Field slice readout">{sliceYmm === null ? `${Math.round(sliceFraction * 100)}%` : `${sliceYmm.toFixed(2)} mm`}</output>
              <input aria-label="Field slice position" aria-valuetext={sliceYmm === null ? `${Math.round(sliceFraction * 100)}%` : `${sliceYmm.toFixed(2)} millimeters, ${Math.round(sliceFraction * 100)}%`} type="range" min="0" max="1" step="0.01" bind:value={sliceFraction} class="accent-emerald-400" />
            </label>
          {/if}
          <label class="range-control"><span>Opacity</span><output>{Math.round(opacity * 100)}%</output><input aria-label="Field overlay opacity" type="range" min="0.15" max="1" step="0.05" bind:value={opacity} class="accent-emerald-400" /></label>
          <Button aria-pressed={sectionView} onclick={() => sectionView = !sectionView}>XZ field section</Button>
        </fieldset>
        {#if fieldSource === "qualified" && geometry}
          <Disclosure title="Qualified coil source and DC drive" open={!coilField}>
            <QualifiedCoilFieldControls input={simulation} {geometry} active={view.viewMode !== "top"} onResult={value => { coilField = value; }} />
          </Disclosure>
        {/if}
      {/if}
    </div>
  {:else}<p class="p-3 text-xs text-slate-400">Open this panel in Simulate to configure fields and losses.</p>{/if}
{/snippet}

<div class="coil-3d relative h-full w-full bg-slate-900" role="img" aria-label={`Coil preview — ${view.viewMode}`}
  data-testid={`coil-${view.viewMode}`} data-renderer={glAvailable === false ? "canvas2d-fallback" : "shared-three"} data-layers={geometry?.layer_z_mm.filter((_, i) => view.isLayerVisible(i)).length ?? 0}
  data-layer-z-mm={JSON.stringify(geometry?.layer_z_mm ?? [])} data-pcb-thickness-mm={pcbThicknessMm}
  data-trace-width-mm={scene ? scene.width / scene.scale : 0} data-trace-width-px={view.traceMode === "centerlines" ? 1 : (scene?.width ?? 0) * (cameraSnapshot?.zoom ?? 0)} data-via-diameter-mm={viaSizeMm.diameter} data-via-drill-mm={viaSizeMm.drill}
  data-segments={paths.length} data-vias={vias.length} data-via-pads={vias.length ? pads.length : 0} data-terminals={terminals.length} data-trace-mode={view.traceMode} data-pcb-visible={view.showPcb} data-copper-section="rectangular" data-measure-points={measure?.p2 ? 2 : measure?.p1 ? 1 : 0} data-measure-mm={measure?.distanceMm ?? ""} data-camera={cameraSnapshot ? JSON.stringify(cameraSnapshot) : ""}
  data-field-samples={field?.samples.length ?? 0} data-field-shift-mm={(fieldShiftM * 1000).toFixed(3)} data-visible-magnets={visibleMagnets.length} data-include-magnets={includeMagnets} data-field-source={fieldSource} data-field-style={fieldStyle} data-field-slice={sliceFraction} data-heat-unit="W/m" data-legends-open={legendsOpen} data-heat-paths={heatMapping.values?.size ?? 0} data-visualization-state={visualization.phase}>
  {#if scene}
    <svelte:boundary onerror={() => { glAvailable=false; onRenderStatus?.(false); }}>
      <Canvas renderMode="on-demand">
         <CoilPreviewScene {scene} {paths} {vias} {pads} viaSize={{diameter:viaSizeMm.diameter*scene.scale,drill:viaSizeMm.drill*scene.scale,plating:(viaSizeMm.plating ?? .025)*scene.scale}} {terminals} reset={view.cameraReset} fit={view.cameraFit} command={view.cameraCommand} {windowCommand} {board} {measure} {topCamera} viewMode={view.viewMode} onCamera={snapshot => {cameraSnapshot = snapshot; if(view.viewMode !== "top") view.spatialZoom=snapshot.zoom/snapshot.fitZoom; glAvailable=true; onRenderStatus?.(true);}} showPcb={view.showPcb} traceMode={view.traceMode}
           {field} {fieldShiftM} heat={heatValues} {opacity} {fieldStyle} {sliceFraction} {sectionView} magnets={visibleMagnets} />
      </Canvas>
      {#snippet failed()}
        <div class="pointer-events-none absolute bottom-2 left-2 right-2 text-xs text-slate-400" role="status">
          {view.viewMode === "top" ? "WebGL unavailable. Using the 2D fallback." : "3D rendering is unavailable. Switch to Top-down to view this geometry."}
        </div>
      {/snippet}
    </svelte:boundary>
    <div class="axis-indicator pointer-events-none absolute z-10" style:right={`calc(.75rem + ${axisRightInset}px)`}>
      <ViewportAxes view={view.viewMode} camera={glAvailable === false ? null : cameraSnapshot} />
    </div>
    {#if view.zoomWindow && view.viewMode !== "top"}
      <ZoomWindowOverlay onCancel={() => view.zoomWindow = false} onFit={(a, b) => { windowCommand = { id: windowCommand.id + 1, a, b }; view.zoomWindow = false; }} />
    {/if}
    {#if view.viewMode !== "top"}
    {#if simulation}
      {#if mode !== "off"}
        <div class="overlay-legends pointer-events-none absolute bottom-8 left-2 right-3 flex flex-wrap gap-2 overflow-y-auto text-[11px]" aria-label="Simulation overlay legend">
          {#if visualization.phase === "loading"}<p role="status" class="rounded bg-slate-900/95 p-2 text-slate-300">Sampling the active design. Previous visualization cleared.</p>{/if}
          {#if visualization.error}<p role="status" class="rounded bg-slate-900/95 p-2 text-amber-200">{visualization.error}</p>{/if}
          {#if magnetContribution.phase === "loading"}<p role="status" class="rounded bg-slate-900/95 p-2 text-slate-300">Sampling magnet contribution on the coil observation grid. Combined field cleared.</p>{/if}
          {#if magnetContribution.error}<p role="status" class="rounded bg-slate-900/95 p-2 text-amber-200">Combined field unavailable: {magnetContribution.error}</p>{/if}
          {#if fieldSource === "pm" && !includeMagnets}<p role="status" class="rounded bg-slate-900/95 p-2 text-slate-300">Magnets excluded from calculation. No active field source.</p>{/if}
          {#if fieldSource === "qualified" && (mode === "fields" || mode === "both") && !coilField}<p role="status" class="rounded bg-slate-900/95 p-2 text-slate-300">Audited finite-copper fields require an exact qualified source and its declared return. For other designs choose "Coil currents, routed estimate" in field settings.</p>{/if}
          {#if visualization.report?.heat_unavailable_reason || heatMapping.error}
            <p role="status" class="max-w-md rounded bg-slate-900/95 p-2 text-amber-200">Heat/loss unavailable: {heatMapping.error ?? visualization.report?.heat_unavailable_reason}</p>
          {/if}
          <div class="compact-overlay-toggle pointer-events-auto w-full rounded border border-slate-700 bg-slate-900/95 p-1 text-slate-300">
            <p>{mode === "heat" ? "Loss W/m, not temperature" : `${fieldSource !== "pm" ? includeMagnets ? "Coils + PM, free-space sum" : fieldSource === "coils" ? "Routed coil estimate" : "Audited DC coil-current" : "PM-only"} field · |B| in T${mode === "both" ? " · Loss W/m" : ""}`}</p>
            <button type="button" aria-expanded={legendsOpen} onclick={() => legendsOpen = !legendsOpen}>Legends and model limits</button>
          </div>
          <div class="overlay-legends-body pointer-events-auto flex flex-wrap gap-2">
          {#if field}
            <div class="max-w-64 space-y-1 rounded border border-slate-700 bg-slate-900/95 p-2 text-slate-300" aria-label="Magnetic field legend">
              <p>{fieldSource !== "pm" ? includeMagnets ? "Coils + magnets, free-space sum" : "Coil-current" : "PM"} field magnitude |B| · T</p><div class="h-1.5 rounded" style:background={`linear-gradient(to right, ${FIELD_PALETTE.join(",")})`}></div>
              <p class="flex justify-between font-mono"><span>0 T</span><span>{maximumField.toPrecision(3)} T</span></p>
              <p>{fieldDescription}</p>
              {#if fieldSource === "coils"}
                <p>Routed-current estimate, {simulation.config.max_current_a} A phase peak, {phaseAngle}° electrical.</p>
                <details><summary class="cursor-pointer">Routed-current model limits</summary><p>Biot-Savart contribution from active routed traces, arc chords and vias, using signed resistor-graph branch currents. Softened filament core radius is half the actual trace width. External leads, terminal buses and return wiring are omitted, so this is not the complete drive-loop field. No magnetic-material response, audited FEM accuracy or holding-force prediction. {includeMagnets ? "Analytical PM vectors added in free space." : "No magnet contribution."}</p></details>
              {:else if fieldSource === "qualified"}
                {#if includeMagnets}<p>Vector superposition of native coil and PM samples at identical XYZ points. No magnetic-material reaction or coupled FEM solution.</p>{/if}
                <p>{coilField?.loop_current_a} A audited DC loop, including declared finite return. {Object.entries(coilField?.phase_currents_a ?? {}).map(([net, amps]) => `${net}: ${amps} A`).join(", ")}</p>
                <details><summary class="cursor-pointer">Finite-copper coil-field limits</summary><p>Direct exterior integration of the exact audited finite-copper current basis. {includeMagnets ? "Analytical PM field added in free space." : "No magnet contribution."} No material reaction, independent AC phase drive, wire substitute or newly qualified field-refinement claim. Projected lines follow Bx/Bz on the selected XZ plane; a purely normal field has no in-plane line. Colors use full |B|. Explicit 3D lines follow XYZ. Seed density is not flux density. Heat uses a separate cycle-average phase-current model. Magnet visibility does not change calculated values.</p></details>
              {:else}
                <details><summary class="cursor-pointer">PM-only model limits</summary><p>Analytical permanent magnets only. No winding or nonlinear material response. Projected lines follow Bx/Bz on the selected XZ plane; a purely normal field has no in-plane line. Colors use full |B|. Explicit 3D lines follow XYZ. Lines stop at magnets or the sampled boundary. Seed density is not flux density. Interpolation is a display approximation, not added physical resolution.</p></details>
              {/if}
            </div>
          {/if}
          {#if heatMapping.values && visualization.report?.heat}
            <div class="max-w-72 space-y-1 rounded border border-slate-700 bg-slate-900/95 p-2 text-slate-300" aria-label="Copper loss legend">
              <p>Copper loss per length · W/m</p><div class="h-1.5 rounded" style:background={`linear-gradient(to right, ${HEAT_PALETTE.join(",")})`}></div>
              <p class="flex justify-between font-mono"><span>0 W/m</span><span>{maximumHeat.toPrecision(3)} W/m</span></p>
              <p>Total {visualization.report.heat.total_loss_w.toPrecision(4)} W · Visible {visibleHeat.toPrecision(4)} W</p>
              <p>Cycle-average branch I²R · {visualization.report.heat.phase_peak_a} A peak / {visualization.report.heat.phase_rms_a.toPrecision(3)} A RMS per winding phase.</p>
              <details><summary class="cursor-pointer">Loss estimate, not a temperature map</summary><p>Colors use branch watts divided by native conductor length, including arc chords and via intervals. Bends do not resolve current crowding. Resistance at {visualization.report.heat.winding_temperature_c} °C. Grey copper has no mapped branch result. No predicted temperature or hot spots. Contact/finite-volume current and housing heating are not qualified here.</p></details>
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
    <div class="flex h-full items-center justify-center p-4 text-sm text-slate-500" role="status">{placement.error || "Awaiting coil generation…"}</div>
  {/if}
</div>

<style>
  .coil-3d { container-type: size; }
  .axis-indicator { top: var(--coil-axis-top, .5rem); }
  .overlay-legends { bottom: calc(2rem + var(--coil-overlay-inset, 0px)); max-height: 40cqh; right: auto; max-width: min(26rem, calc(100% - 1rem)); }
  .layer-depths { right: 6.25rem; }
  .overlay-control-fields { display: grid; gap: 0.625rem; padding: 0.75rem; }
  .control-section { display: grid; min-width: 0; gap: 0.5rem; border-top: 1px solid rgb(var(--slate-700)); }
  .control-section legend { padding-right: 0.5rem; margin-bottom: 0.5rem; font-weight: 600; color: rgb(var(--slate-200)); }
  .control-hint { color: rgb(var(--slate-400)); font-size: 0.6875rem; line-height: 1.5; }
  .range-control { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.25rem 0.5rem; }
  .range-control input { grid-column: 1 / -1; width: 100%; min-width: 0; height: 1.25rem; }
  .range-control output { font-variant-numeric: tabular-nums; color: rgb(var(--slate-200)); }
  .simulation-depths { display: none; }
  .compact-overlay-toggle { display: none; line-height: 1.4; }
  .compact-overlay-toggle button { padding: .25rem; font-size: inherit; line-height: 1.2; }
  @container (max-width: 520px) {
    .overlay-legends { top: max(calc(var(--coil-axis-top, .5rem) + 5.5rem), var(--coil-preset-inset, 0px)); bottom: auto; left: .5rem; right: .5rem; max-width: none; max-height: 45cqh; }
    .coil-3d[data-legends-open="true"] .overlay-legends { left: .5rem; top: max(calc(var(--coil-axis-top, .5rem) + 8.5rem), calc(var(--coil-preset-inset, 0px) + 3rem)); z-index: 30; }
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

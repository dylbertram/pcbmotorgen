<script lang="ts">
  import type { CadGeometry } from "../../types";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import type { VisualizationInput } from "../../types/simulationVisualization";
  import type { SpatialMeasure } from "../../measure/spatialMeasure.svelte";
  import type { PcbStackupMm } from "../../pcb/pcbStackup";
  import type { TopCameraTransform } from "../../visualization/fitCoilCamera";
  import type { NetSize } from "../../visualization/coilScene";
  import type { AxisCamera } from "../../visualization/viewCube";
  import type { ViewCubeBridge } from "../../visualization/viewCubeBridge.svelte";
  import type { Snippet } from "svelte";

  let { geometry, pcbThicknessMm, pcbStackup = null, copperThicknessMm = { outer: .035, inner: .035 }, viaSizeMm = {diameter:.4,drill:.2}, netSizesMm, view, isVisible = () => true, showTerminals = true, simulation = null, measure = null, topCamera = null, visibleCopperKeys = null, onRenderStatus, onFieldSettings, onCameraSnapshot, orbitCommand = { id: 0, dTheta: 0, dPhi: 0 }, viewCube = null }: {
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

  // Load the shared renderer separately from the document-management bundle.
  const viewer = import("../scene/CoilPreview3DView.svelte").catch(error => {
    onCameraSnapshot?.(null);
    onRenderStatus?.(false);
    throw error;
  });
</script>

{#await viewer}
  <div class="flex h-full items-center justify-center text-sm text-slate-400" role="status">Loading viewer…</div>
{:then { default: Viewer }}
  <Viewer {geometry} {pcbThicknessMm} {pcbStackup} {copperThicknessMm} {viaSizeMm} {netSizesMm} {view} {topCamera} {visibleCopperKeys} {onRenderStatus} {onFieldSettings} {onCameraSnapshot} {orbitCommand} {viewCube} {isVisible} {showTerminals} {simulation} {measure} />
{:catch}
  <div class="pointer-events-none absolute bottom-2 left-2 right-2 text-xs text-slate-400" role="status">3D viewer failed to load. Top-down uses the 2D fallback.</div>
{/await}

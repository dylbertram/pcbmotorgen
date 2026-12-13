<script lang="ts">
  import type { SensorStore } from "../../sensor/sensor.svelte";
  import { fitWorldToView, type WorldTransform } from "../../geometry/viewport";
  import { PreviewGestures } from "../../preview/previewGestures.svelte";
  import type { PreviewCamera } from "../../preview/previewCamera.svelte";
  import { untrack } from "svelte";
  import { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import { PREVIEW_W, PREVIEW_H } from "../../preview/previewStyle";
  import PreviewZoomControls from "../preview/PreviewZoomControls.svelte";
  import LayerVisibilityControls from "./LayerVisibilityControls.svelte";
  import { arcSvgPath, splineSvgPath } from "../../geometry/curvePaths";
  import { Dialog } from "bits-ui";
  import { lockDialogScroll } from "../../utils/pageScrollLock";

  let { store, camera, previewView = new CoilPreviewViewState() }: { store: SensorStore; camera?: PreviewCamera; previewView?: CoilPreviewViewState } = $props();

  let geometry = $derived(store.geometry);
  let expanded = $state(false);
  let backdropRef = $state<HTMLDivElement | null>(null);

  $effect(() => {
    if (!expanded || !backdropRef) return;
    return lockDialogScroll(backdropRef);
  });
  let previewLayers = $derived(Array.from({ length: store.cadGeometry?.layer_z_mm.length ?? 2 }, (_, idx) => ({
    idx, label: store.cadGeometry ? `Layer ${idx}` : idx === 0 ? "F.Cu" : "B.Cu",
  })));
  let previewBounds = $derived.by(() => {
    if (!geometry) return { minX: -12, minY: -9, maxX: 132, maxY: 9 };
    const [minX, minY, maxX, maxY] = geometry.board_bounds_mm;
    const pad = Math.max(1, Math.max(maxX - minX, maxY - minY) * 0.025);
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  });

  function worldTransformFor(zoom: number): WorldTransform {
    return fitWorldToView(previewBounds, PREVIEW_W, PREVIEW_H, 24, zoom);
  }
  const gestures = new PreviewGestures({
    camera: untrack(() => camera),
    virtualW: PREVIEW_W,
    virtualH: PREVIEW_H,
    minZoom: 0.5,
    maxZoom: Infinity,
    zoomSteps: [0.5, 1, 1.5, 2, 3, 4, 6, 8, 10],
    getWorldTransform: worldTransformFor,
  });
  let worldTransform = $derived(worldTransformFor(gestures.zoom));

  function attachWheel(frame: HTMLDivElement) {
    frame.addEventListener("wheel", gestures.handleWheel, { passive: false });
    return () => frame.removeEventListener("wheel", gestures.handleWheel);
  }

  function colorFor(net: string): string {
    if (net === "CL1") return "var(--cosine)";
    if (net === "CL2") return "var(--sine)";
    return "var(--osc)";
  }
</script>

<section
  class="overflow-hidden rounded-lg border border-slate-700 bg-slate-800/40"
  aria-labelledby="sensor-preview-title"
>
  <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 px-3 py-2">
    <div class="min-w-0 flex-1 basis-40">
      <h2 id="sensor-preview-title" class="text-sm font-semibold text-slate-100">
        Induction sensor preview
      </h2>
      {#if store.cadGeometry}<p class="text-xs text-slate-400">Imported sensor CAD</p>{/if}
    </div>
    <div class="flex shrink-0 items-center gap-3">
    {#if store.loading}
      <span class="text-[11px] text-amber-300" role="status">Generating…</span>
    {:else if geometry}
      <span class="whitespace-nowrap font-mono text-[11px] text-slate-400">
        {geometry.nets.reduce((n, net) => n + net.segments.length + (net.curves?.length ?? 0) + (net.splines?.length ?? 0), 0)} traces
      </span>
    {/if}
    <button
      type="button"
      aria-label="Expand sensor preview"
      aria-expanded={expanded}
      onclick={() => (expanded = true)}
      class="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300 hover:border-emerald-600 hover:text-emerald-300"
    >⤢</button>
    </div>
  </div>

  {#if store.error}
    <div class="m-3 rounded-md border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-xs text-rose-200" role="alert">
      {store.error}
    </div>
  {/if}

  {#snippet previewContent()}
  <div
    {@attach attachWheel}
    class="relative w-full touch-none select-none overflow-hidden bg-slate-950/70 {gestures.isPanning ? 'cursor-grabbing' : 'cursor-grab'}"
    role="img"
    aria-label={store.cadGeometry ? "Imported sensor coil traces" : "Generated two-layer induction position sensor traces"}
    style={`aspect-ratio: ${PREVIEW_W} / ${PREVIEW_H}`}
    onpointerdown={gestures.handlePointerDown}
    onpointermove={gestures.handlePointerMove}
    onpointerup={gestures.handlePointerEnd}
    onpointercancel={gestures.handlePointerEnd}
    onlostpointercapture={gestures.handleLostPointerCapture}
    ontouchstart={gestures.handleTouchStart}
    ontouchmove={gestures.handleTouchMove}
    ontouchend={gestures.handleTouchEnd}
    ontouchcancel={gestures.handleTouchEnd}
    ondblclick={() => (expanded = true)}
  >
  <svg
    class="block h-full w-full"
    viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    <title>Induction position sensor copper layout</title>
    {#if geometry}
      <g transform={`matrix(${worldTransform.s} 0 0 ${-worldTransform.s} ${worldTransform.tx + gestures.panX} ${worldTransform.ty + gestures.panY})`}>
      {#each geometry.nets as net (net.name)}
        <g fill="none" stroke={colorFor(net.name)} stroke-width={net.trace_width_mm} stroke-linecap="round" stroke-linejoin="round">
          {#each net.segments as segment, index (`${net.name}-${index}`)}
            {#if previewView.isLayerVisible(segment.layer)}
            <line
              x1={segment.start.x}
              y1={segment.start.y}
              x2={segment.end.x}
              y2={segment.end.y}
              opacity={segment.layer === 0 ? 0.95 : 0.58}
              stroke-dasharray={segment.layer === 1 ? "0.8 0.55" : undefined}
            />
            {/if}
          {/each}
          {#each net.curves ?? [] as curve, index (`${net.name}-arc-${index}`)}
            {#if previewView.isLayerVisible(curve.layer)}
              <path d={arcSvgPath(curve)} opacity={curve.layer === 0 ? 0.95 : 0.58} stroke-dasharray={curve.layer === 1 ? "0.8 0.55" : undefined} />
            {/if}
          {/each}
          {#each net.splines ?? [] as spline, index (`${net.name}-spline-${index}`)}
            {#if previewView.isLayerVisible(spline.layer)}
              <path d={splineSvgPath(spline)} opacity={spline.layer === 0 ? 0.95 : 0.58} stroke-dasharray={spline.layer === 1 ? "0.8 0.55" : undefined} />
            {/if}
          {/each}
        </g>
      {/each}
      {#if previewLayers.some(layer => previewView.isLayerVisible(layer.idx))}
      {#each geometry.nets as net (net.name)}
        {#each net.vias as via, index (`${net.name}-via-${index}`)}
          {@const drill = net.via_drill_mm ?? store.config.via_drill_mm}
          {@const plating = (net.via_plating_um ?? store.config.via_plating_um) / 1000}
          <circle
            cx={via.position.x}
            cy={via.position.y}
            r={net.via_size_mm / 2}
            fill="#fbbf24"
          />
          <circle cx={via.position.x} cy={via.position.y} r={drill / 2 + plating} fill="#b45309" />
          <circle
            cx={via.position.x}
            cy={via.position.y}
            r={drill / 2}
            fill="#020617"
          />
        {/each}
      {/each}
      {#each geometry.terminal_markers as [net, terminal], index (`terminal-${index}`)}
        <circle
          cx={terminal.x}
          cy={terminal.y}
          r="0.38"
          fill="#0f172a"
          stroke={colorFor(net)}
          stroke-width="0.16"
        />
      {/each}
      {/if}
      </g>
    {:else if !store.error}
      <text x={PREVIEW_W / 2} y={PREVIEW_H / 2} text-anchor="middle" fill="#94a3b8" font-size="14">
        {store.loading ? "Generating sensor geometry…" : "Sensor geometry unavailable"}
      </text>
    {/if}
  </svg>
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 px-3 py-2">
    <LayerVisibilityControls
      layers={previewLayers}
      isVisible={(layer) => previewView.isLayerVisible(layer)}
      onToggle={(layer) => previewView.toggleLayer(layer)}
    />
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
  {/snippet}

  {@render previewContent()}

  <Dialog.Root bind:open={expanded}>
    <Dialog.Portal>
      <Dialog.Overlay bind:ref={backdropRef} class="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm" />
      <Dialog.Content
        preventScroll={false}
        aria-label="Sensor preview expanded"
        class="fixed inset-4 z-50 flex flex-col gap-3 overflow-y-auto overscroll-contain rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-2xl"
      >
        <div class="flex items-center justify-between gap-3">
          <Dialog.Title level={3} class="text-sm font-semibold text-slate-200">Induction sensor preview</Dialog.Title>
          <Dialog.Close aria-label="Close sensor preview" class="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300">×</Dialog.Close>
        </div>
        {@render previewContent()}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>

  {#if geometry && !store.cadGeometry}
  <div class="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-700 px-3 py-2 text-xs text-slate-300">
    {#each [{ name: "CL1", label: "Cosine receiver" }, { name: "CL2", label: "Sine receiver" }, { name: "OSC", label: "Transmitter" }] as item (item.name)}
      {#if geometry?.nets.some((net) => net.name === item.name)}
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full" style:background-color={colorFor(item.name)}></span>
          {item.label}
        </span>
      {/if}
    {/each}
  </div>
  {/if}
</section>

<style>
  section, [role="img"] { --cosine: #fbbf24; --sine: #22d3ee; --osc: #fb7185; }
  :global([data-theme="light"]) :is(section, [role="img"]) {
    --cosine: #b45309;
    --sine: #0369a1;
    --osc: #be123c;
  }
</style>

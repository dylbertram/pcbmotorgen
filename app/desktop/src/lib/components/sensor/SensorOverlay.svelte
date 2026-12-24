<script lang="ts">
  import type { SensorGeometry } from "../../types";
  import type { SensorScene } from "../../sensor/sensorCadPreview";
  import type { WorldTransform } from "../../geometry/viewport";
  import type { PreviewGestures } from "../../preview/previewGestures.svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import { PHASE_COLORS } from "../../preview/previewStyle";
  import { arcSvgPath, splineSvgPath } from "../../geometry/curvePaths";

  let { geometry, scene, view, worldTransform, gestures, W, H, fallback, visible }: {
    geometry: SensorGeometry; scene: SensorScene; view: CoilPreviewViewState;
    worldTransform: WorldTransform; gestures: PreviewGestures; W: number; H: number;
    fallback: boolean; visible: (name: string, layer: number) => boolean;
  } = $props();
  const scale = $derived(worldTransform.s / 1000);
  const centerlines = $derived(view.traceMode === "centerlines");
</script>

<svg class="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" data-testid="sensor-overlay">
  <g transform={`matrix(${scale} 0 0 ${-scale} ${worldTransform.tx + gestures.panX} ${worldTransform.ty + gestures.panY})`}>
    {#each geometry.nets as net (net.name)}
      {@const color = PHASE_COLORS[scene.coils.findIndex(c => c.name === net.name) % PHASE_COLORS.length]}
      {#if fallback}
        <g fill="none" stroke={color} stroke-width={centerlines ? 1 / scale : net.trace_width_mm} stroke-linecap="round">
          {#each net.segments as s (s)}
            {#if visible(net.name, s.layer)}
              <line x1={s.start.x} y1={s.start.y} x2={s.end.x} y2={s.end.y} />
            {/if}
          {/each}
          {#each net.curves ?? [] as c (c)}
            {#if visible(net.name, c.layer)}<path d={arcSvgPath(c)} />{/if}
          {/each}
          {#each net.splines ?? [] as s (s)}
            {#if visible(net.name, s.layer)}<path d={splineSvgPath(s)} />{/if}
          {/each}
        </g>
        {#if view.showVias}
          {@const size = scene.sizes.get(net.name)!}
          {#each net.vias as via (via)}
            {#if scene.layers.some(({idx}) => idx >= Math.min(via.from_layer, via.to_layer) && idx <= Math.max(via.from_layer, via.to_layer) && visible(net.name, idx))}
              <g transform={`translate(${via.position.x} ${via.position.y})`}>
                <circle r={size.diameter / 2} fill={color} />
                <circle r={size.drill / 2 + size.plating} fill="#b45309" />
                <circle r={size.drill / 2} fill="rgb(var(--slate-900))" />
              </g>
            {/if}
          {/each}
        {/if}
      {/if}
      {#if view.showTerminals && scene.layers.some(({idx}) => visible(net.name, idx))}
        {#each geometry.terminal_markers as terminal (terminal.name)}
          {#if terminal.net === net.name}
            {@const { x, y } = terminal.position}
            <circle cx={x} cy={y} r="0.22" fill="rgb(var(--slate-900))" stroke={color} stroke-width="0.1" />
            <text transform={`translate(${x - 0.45} ${y}) scale(1 -1)`} font-size="0.5" text-anchor="end" dominant-baseline="central" fill={color}>{terminal.name}</text>
          {/if}
        {/each}
      {/if}
    {/each}
  </g>
</svg>

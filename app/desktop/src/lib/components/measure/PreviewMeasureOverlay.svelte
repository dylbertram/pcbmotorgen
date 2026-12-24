<script lang="ts">
  import type { PreviewMeasure } from "../../measure/previewMeasure.svelte";
  import type { WorldTransform } from "../../geometry/viewport";
  import { computeMeasureRuler, type Point2D } from "../../measure/measureRuler";
  import { formatMetresMm } from "../../format";

  let { measure, transform, panX, panY, width, height, metresToWorld = 1 }: {
    measure: PreviewMeasure;
    transform: WorldTransform;
    panX: number; panY: number; width: number; height: number;
    metresToWorld?: number;
  } = $props();
  function screen(p: Point2D) {
    return { x: p.x * metresToWorld * transform.s + transform.tx + panX, y: -p.y * metresToWorld * transform.s + transform.ty + panY };
  }
  let ruler = $derived(measure.mode && measure.p1 && (measure.p2 ?? measure.cursor)
    ? computeMeasureRuler(measure.p1, (measure.p2 ?? measure.cursor)!) : null);
  let start = $derived(measure.p1 ? screen(measure.p1) : null);
  let end = $derived(ruler ? screen(ruler.p2) : null);
  let label = $derived(ruler ? formatMetresMm(ruler.mm / 1000) : "");
  let pillWidth = $derived(Math.max(46, label.length * 6.8 + 12));
</script>

{#if measure.mode && start}
  <svg class="measure-overlay pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={ruler ? `Measurement ${label}` : "Measurement start"}>
    <circle cx={start.x} cy={start.y} r="3" class="measure-accent" />
    {#if end && ruler}
      {@const mx = (start.x + end.x) / 2}
      {@const my = (start.y + end.y) / 2 - 14}
      <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} class="measure-line" stroke-width="1.5" />
      <circle cx={end.x} cy={end.y} r="3" class="measure-accent" />
      <rect x={mx - pillWidth / 2} y={my - 9} width={pillWidth} height="18" rx="4" class="measure-pill" />
      <text x={mx} y={my + 3.5} text-anchor="middle" class="measure-text">{label}</text>
    {/if}
  </svg>
{/if}

<style>
  .measure-overlay {
    --measure-accent: #f472b6;
    --measure-pill-bg: rgba(15, 23, 42, 0.92);
    --measure-pill-border: rgba(244, 114, 182, 0.7);
    --measure-text: #fbcfe8;
  }
  :global(:root[data-theme="light"]) .measure-overlay {
    --measure-accent: #db2777;
    --measure-pill-bg: rgba(255, 255, 255, 0.96);
    --measure-pill-border: rgba(219, 39, 119, 0.65);
    --measure-text: #9d174d;
  }
  .measure-accent { fill: var(--measure-accent); }
  .measure-line { stroke: var(--measure-accent); }
  .measure-pill { fill: var(--measure-pill-bg); stroke: var(--measure-pill-border); stroke-width: 1; }
  .measure-text { fill: var(--measure-text); font: 600 11px ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>

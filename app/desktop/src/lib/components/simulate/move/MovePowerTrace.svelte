<script lang="ts">
  import type { MovePowerSample } from "../../../types/movePower";
  import { formatSi } from "../../../format";

  let { samples, supply = false }: { samples: MovePowerSample[]; supply?: boolean } = $props();

  const W = 640, H = 150, LEFT = 46, RIGHT = 10, TOP = 10, BOTTOM = 24;

  let plot = $derived.by(() => {
    if (samples.length < 2) return null;
    const values = samples.map(s => supply ? s.required_source_power_w : s.partial_dc_link_power_w);
    if (values.some(v => v === null)) return null;
    const t0 = samples[0].time_s, t1 = samples[samples.length - 1].time_s;
    const span = Math.max(t1 - t0, 1e-12);
    // Keep both extrema per display column in time order, even at 200,001 samples.
    const stride = Math.ceil(values.length / (W - LEFT - RIGHT));
    const indices = [0];
    let min = 0, max = 0;
    for (let i = 0; i < values.length; i += stride) {
      let low = i, high = i;
      for (let j = i + 1; j < Math.min(i + stride, values.length); j++) {
        if (values[j]! < values[low]!) low = j;
        if (values[j]! > values[high]!) high = j;
      }
      min = Math.min(min, values[low]!);
      max = Math.max(max, values[high]!);
      indices.push(Math.min(low, high));
      if (low !== high) indices.push(Math.max(low, high));
    }
    indices.push(values.length - 1);
    const range = Math.max(max - min, 1e-12);
    const x = (t: number) => LEFT + (t - t0) / span * (W - LEFT - RIGHT);
    const y = (v: number) => TOP + (max - v) / range * (H - TOP - BOTTOM);
    const line = indices.map((i, j) => `${j ? "L" : "M"}${x(samples[i].time_s).toFixed(1)},${y(values[i]!).toFixed(1)}`).join(" ");
    const area = `${line} L${x(t1).toFixed(1)},${y(0).toFixed(1)} L${x(t0).toFixed(1)},${y(0).toFixed(1)} Z`;
    return { line, area, zeroY: y(0), max, min, x0: x(t0), x1: x(t1), t1 };
  });
</script>

{#if plot}
  <figure class="m-0">
    <svg viewBox="0 0 {W} {H}" class="h-36 w-full" role="img"
      aria-label={`Power during the move, peaking at ${formatSi(plot.max, "W")}`}>
      <line x1={plot.x0} x2={plot.x1} y1={plot.zeroY} y2={plot.zeroY} class="stroke-slate-600" stroke-width="1" />
      <path d={plot.area} class="fill-sky-500/15" />
      <path d={plot.line} class="fill-none stroke-sky-400" stroke-width="2" stroke-linejoin="round" />
      {#if plot.zeroY > TOP + 16}
        <text x={LEFT - 6} y={TOP + 8} text-anchor="end" class="fill-slate-400 text-[11px]">{formatSi(plot.max, "W")}</text>
      {/if}
      {#if plot.zeroY < H - BOTTOM - 16}
        <text x={LEFT - 6} y={H - BOTTOM} text-anchor="end" class="fill-slate-400 text-[11px]">{formatSi(plot.min, "W")}</text>
      {/if}
      <text x={LEFT - 6} y={plot.zeroY + 3} text-anchor="end" class="fill-slate-400 text-[11px]">0 W</text>
      <text x={plot.x0} y={H - 6} text-anchor="start" class="fill-slate-400 text-[11px]">0 s</text>
      <text x={plot.x1} y={H - 6} text-anchor="end" class="fill-slate-400 text-[11px]">{formatSi(plot.t1, "s")}</text>
    </svg>
  </figure>
{/if}

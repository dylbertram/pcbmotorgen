<script lang="ts">
  import Stat from "../ui/Stat.svelte";

  let { holeMm, ringMm, barrelMm }: {
    holeMm: number;
    ringMm: number;
    /** Outside diameter of the plated barrel, when the plating is known. */
    barrelMm?: number;
  } = $props();
  let diameterMm = $derived(holeMm + 2 * ringMm);
  const outerRadius = 28;
  const centerX = 64;
  const centerY = 48;
  let holeRadius = $derived(diameterMm > 0 ? outerRadius * Math.max(0, holeMm) / diameterMm : 0);
  let ringLabelX = $derived(Math.min(100, Math.max(82, centerX + (holeRadius + outerRadius) / 2)));
  const mm = (value: number) => `${value.toFixed(3)} mm`;
</script>

<figure class="via-guide" aria-label="Via sizing guide">
  <figcaption>
    <dl class="space-y-2">
      <Stat label="Via diameter" value={mm(diameterMm)} helpLabel="About via diameter"
        help="Outer copper diameter. Includes the ring on both sides of the hole."
        equation={String.raw`D_{\mathrm{via}} = D_{\mathrm{hole}} + 2w_{\mathrm{ring}}`} />
      {#if barrelMm !== undefined}<Stat label="Barrel outer diameter" value={mm(barrelMm)} />{/if}
    </dl>
  </figcaption>
  <svg viewBox="0 0 128 108" role="img" aria-label="Via viewed from above. The hole is inside a copper ring. Hole size and via diameter span the full circle; ring width is measured on one side.">
    <circle cx={centerX} cy={centerY} r={outerRadius} class="copper" />
    <circle cx={centerX} cy={centerY} r={holeRadius} class="hole" />
    <g class="dimensions" fill="none" stroke-width="1">
      <path d="M36 79v13m56-13v13M36 86h56m-56-3 3 3-3 3m56-6-3 3 3 3" />
      <path d="M36 45v6m56-6v6" />
      <path d="M{centerX - holeRadius} {centerY}H{centerX + holeRadius}m{-2 * holeRadius} -3v6m{2 * holeRadius} -6v6" />
      <path d="M{centerX + holeRadius} {centerY}V19M92 {centerY}V19M{centerX + holeRadius} 23H92" />
    </g>
    <g class="diagram-labels" text-anchor="middle">
      <text x={centerX} y="103">Via diameter</text>
      <text x={centerX} y="43">Hole</text>
      <text x={ringLabelX} y="14">Ring width</text>
    </g>
  </svg>
</figure>

<style>
  .via-guide { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  svg { display: block; width: 8rem; flex: none; }
  .copper { fill: #fbbf24; stroke: #b45309; stroke-width: 1; }
  .hole { fill: rgb(var(--slate-900)); stroke: rgb(var(--slate-500)); stroke-width: 1; }
  .dimensions { stroke: rgb(var(--slate-300)); }
  .diagram-labels { fill: rgb(var(--slate-300)); font: 11px sans-serif; }
</style>

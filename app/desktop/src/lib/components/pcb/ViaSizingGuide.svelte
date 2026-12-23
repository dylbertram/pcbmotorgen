<script lang="ts">
  import Stat from "../ui/Stat.svelte";

  let { holeMm, ringMm, barrelMm }: {
    holeMm: number;
    ringMm: number;
    /** Outside diameter of the plated barrel, when the plating is known. */
    barrelMm?: number;
  } = $props();
  let diameterMm = $derived(holeMm + 2 * ringMm);
  let holeRadius = $derived(diameterMm > 0 ? 34 * Math.max(0, holeMm) / diameterMm : 0);
  const mm = (value: number) => `${value.toFixed(3)} mm`;
</script>

<figure class="via-guide" aria-label="Via sizing guide">
  <figcaption>
    <dl class="space-y-2">
      <Stat label="Via diameter" value={mm(diameterMm)} helpLabel="About via diameter"
        help="Outer copper diameter. The ring surrounds both sides of the drilled hole."
        equation={String.raw`D_{\mathrm{via}} = D_{\mathrm{hole}} + 2w_{\mathrm{ring}}`} />
      {#if barrelMm !== undefined}<Stat label="Barrel outer diameter" value={mm(barrelMm)} />{/if}
    </dl>
  </figcaption>
  <svg viewBox="0 0 140 132" role="img" aria-label="Via viewed from above. The hole is inside a copper ring. Hole size and via diameter span the full circle; ring width is measured on one side.">
    <circle cx="70" cy="57" r="34" class="copper" />
    <circle cx="70" cy="57" r={holeRadius} class="hole" />
    <g class="dimensions" fill="none" stroke-width="1">
      <path d="M36 94v16m68-16v16M36 104h68m-68-3 3 3-3 3m68-6-3 3 3 3" />
      <path d="M36 54v6m68-6v6" />
      <path d="M{70 - holeRadius} 57H{70 + holeRadius}m{-2 * holeRadius} -3v6m{2 * holeRadius} -6v6" />
      <path d="M{70 + holeRadius} 57V26M104 57V26M{70 + holeRadius} 30H104" />
    </g>
    <g class="diagram-labels" text-anchor="middle">
      <text x="70" y="121">Via diameter</text>
      <text x="70" y="52">Hole</text>
      <text x="96" y="19">Ring width</text>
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

<script lang="ts">
  import Stat from "../ui/Stat.svelte";

  let { holeMm, ringMm, barrelMm, showStats = true }: {
    holeMm: number;
    ringMm: number;
    /** Outside diameter of the plated barrel, when the plating is known. */
    barrelMm?: number;
    /** Show the Via diameter and Barrel outer diameter readouts beside the diagram. */
    showStats?: boolean;
  } = $props();
  let diameterMm = $derived(holeMm + 2 * ringMm);
  const outerRadius = 28;
  const centerX = 92;
  const centerY = 49;
  let holeRadius = $derived(diameterMm > 0 ? outerRadius * Math.max(0, holeMm) / diameterMm : 0);
  let ringLabelX = $derived(Math.min(120, Math.max(106, centerX + (holeRadius + outerRadius) / 2)));
  const mm = (value: number) => `${value.toFixed(3)} mm`;
</script>

<figure class={["via-guide", !showStats && "svg-only"]} aria-label="Via sizing guide">
  {#if showStats}
    <figcaption>
      <dl class="space-y-2">
        <Stat label="Via diameter" value={mm(diameterMm)} helpLabel="About via diameter"
          help="Outer copper diameter. Includes the ring on both sides of the hole."
          equation={String.raw`D_{\mathrm{via}} = D_{\mathrm{hole}} + 2w_{\mathrm{ring}}`} />
        {#if barrelMm !== undefined}<Stat label="Barrel outer diameter" value={mm(barrelMm)} />{/if}
      </dl>
    </figcaption>
  {/if}
  <svg viewBox="0 0 148 110" role="img" aria-label="Via viewed from above. The hole is inside a copper ring. Hole size and via diameter span the full circle; ring width is measured on one side.">
    <circle cx={centerX} cy={centerY} r={outerRadius} class="copper" />
    <circle cx={centerX} cy={centerY} r={holeRadius} class="hole" />
    <g class="dimensions" fill="none" stroke-width="1">
      <path d="M64 80v13m56-13v13M64 87h56m-56-3 3 3-3 3m56-6-3 3 3 3" />
      <path d="M{centerX} {centerY - holeRadius}H35M{centerX} {centerY + holeRadius}H35M39 {centerY - holeRadius}V{centerY + holeRadius}m-3 0h6m-6 {-2 * holeRadius}h6" />
      <path d="M{centerX + holeRadius} {centerY}V19M120 {centerY}V19M{centerX + holeRadius} 23H120" />
    </g>
    <g class="diagram-labels">
      <text x={centerX} y="105" text-anchor="middle">Via diameter</text>
      <text x="31" y={centerY + 4} text-anchor="end">Hole</text>
      <text x={ringLabelX} y="14" text-anchor="middle">Ring width</text>
    </g>
  </svg>
</figure>

<style>
  .via-guide { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .via-guide.svg-only { justify-content: center; }
  svg { display: block; width: 9.25rem; flex: none; }
  .copper { fill: #fbbf24; stroke: #b45309; stroke-width: 1; }
  .hole { fill: rgb(var(--slate-900)); stroke: rgb(var(--slate-500)); stroke-width: 1; }
  .dimensions { stroke: rgb(var(--slate-300)); }
  .diagram-labels { fill: rgb(var(--slate-300)); font: 11px sans-serif; }
</style>

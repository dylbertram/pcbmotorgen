<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { MAGNET_MASS_REFERENCES } from "../../../move/carriageMass";
  import Disclosure from "../../ui/Disclosure.svelte";
  import Field from "../../ui/Field.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import Segmented from "../../ui/Segmented.svelte";

  let { config }: { config: ConfigStore } = $props();
  const BASES = [
    { value: "magnets", label: "Magnets only" },
    { value: "assembly", label: "Full assembly" },
  ] as const;
</script>

<PanelSection title="Carriage mass and friction" ariaLabel="Carriage mass and friction">
  <div class="space-y-0.5 text-xs" role="group" aria-label="Magnet mass breakdown">
    <div class="flex flex-wrap items-baseline justify-between gap-x-2">
      <span class="text-slate-300">{config.magnet_count} × {config.magnet_width_mm} × {config.magnet_cross_width_mm} × {config.magnet_height_mm} mm {config.magnet_grade}</span>
      <span class="font-mono tabular-nums text-slate-100">
        {config.magnet_mass.massG.toFixed(2)} g each · {(config.magnet_total_mass_kg * 1000).toFixed(2)} g total
      </span>
    </div>
    <p class="text-[11px] text-slate-400">
      {config.magnet_mass.source}. Excludes rest of carriage.{config.carriage_mass_source === "magnets" ? " Active; updates with magnets." : ""}
    </p>
  </div>
  <div class="mass-basis-field">
    <Field label="Mass basis" wide
      help="Use magnets alone to start, or enter the full moving assembly (carrier, bushings, enclosure, knob, load). Leave out the stationary rail.">
      <Segmented label="Carriage mass basis" fullWidth options={BASES} value={config.carriage_mass_source}
        onChange={(value) => (config.carriage_mass_source = value)} />
    </Field>
  </div>
  {#if config.carriage_mass_source === "assembly"}
    <NumberSetting label="Full carriage mass" unit="g" help="Estimated total moving mass: count the magnets once, plus all other moving parts. Refine after prototype testing." id="carriage-mass" value={config.carriage_mass_kg * 1000} min={0.001} step={0.1} ariaLabel="Full carriage mass (g)" onCommit={(v) => (config.carriage_mass_kg = v / 1000)} />
  {/if}
  <NumberSetting label="Sliding friction" unit="N" help="Estimated sliding friction between bushings and rail. Enter force in newtons, not a friction coefficient; refine after testing." id="friction-estimate" value={config.friction_n} min={0} step={0.005} ariaLabel="Friction estimate (N)" onCommit={(v) => (config.friction_n = v)} />
  <Disclosure title="Magnet weight references">
    <ul class="space-y-1 text-slate-400">
      {#each MAGNET_MASS_REFERENCES as reference (reference.grade + reference.dimensionsMm.join("x"))}
        <li>{reference.dimensionsMm.join(" × ")} mm {reference.grade}: {reference.massG.toFixed(2)} g each. {reference.source}.</li>
      {/each}
    </ul>
    <p class="text-slate-400">Other sizes use volume × 7.6 g/cm³ (approximate NdFeB density, not a grade-specific measurement).</p>
  </Disclosure>
</PanelSection>

<style>
  @container (max-width: 355px) {
    .mass-basis-field :global(.field) {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>

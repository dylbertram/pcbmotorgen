<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { MAGNET_MASS_REFERENCES } from "../../../move/carriageMass";
  import Disclosure from "../../ui/Disclosure.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import SelectSetting from "../../ui/SelectSetting.svelte";

  let { config }: { config: ConfigStore } = $props();
  const BASES = [
    { value: "magnets", label: "Magnets only" },
    { value: "assembly", label: "Full assembly" },
  ] as const;
</script>

<PanelSection title="Carriage mass and friction" ariaLabel="Carriage mass and friction">
  <div class="overflow-x-auto">
    <table class="w-full text-left text-xs text-slate-300" aria-label="Magnet mass breakdown">
      <thead class="text-slate-400"><tr><th class="pb-2 font-normal">Magnets</th><th class="pb-2 text-right font-normal">Each</th><th class="pb-2 text-right font-normal">Total</th></tr></thead>
      <tbody><tr>
        <td class="pr-2">{config.magnet_count} × {config.magnet_width_mm} × {config.magnet_cross_width_mm} × {config.magnet_height_mm} mm {config.magnet_grade}</td>
        <td class="whitespace-nowrap text-right">{config.magnet_mass.massG.toFixed(2)} g</td>
        <td class="whitespace-nowrap pl-2 text-right">{(config.magnet_total_mass_kg * 1000).toFixed(2)} g</td>
      </tr></tbody>
    </table>
  </div>
  <p class="text-xs text-slate-400">{config.magnet_mass.source}. Magnet-only mass excludes the rest of the carriage.</p>
  <SelectSetting label="Mass basis" ariaLabel="Carriage mass basis" options={BASES} wide
    help="Start with the magnets alone, or enter the full moving assembly: carrier, bushings, enclosure, knob and attached load. Leave out the stationary rail."
    value={config.carriage_mass_source} onChange={(value) => (config.carriage_mass_source = value)} />
  {#if config.carriage_mass_source === "assembly"}
    <NumberSetting label="Full carriage mass" unit="g" help="Estimated total moving mass. Include the magnets once, plus all other moving parts. A reasonable estimate is enough to start; refine it after prototype testing." id="carriage-mass" value={config.carriage_mass_kg * 1000} min={0.001} step={0.1} ariaLabel="Full carriage mass (g)" onCommit={(v) => (config.carriage_mass_kg = v / 1000)} />
  {:else}
    <p class="text-xs text-slate-200">Carriage mass: {(config.carriage_mass_kg * 1000).toFixed(2)} g. Updates with magnet size and count.</p>
  {/if}
  <NumberSetting label="Bushing / rail friction" unit="N" help="Estimated sliding resistance between the bushings and rail. Enter force in newtons, not a coefficient of friction. Refine this estimate from prototype tests." id="friction-estimate" value={config.friction_n} min={0} step={0.005} ariaLabel="Friction estimate (N)" onCommit={(v) => (config.friction_n = v)} />
  <Disclosure title="Magnet weight references">
    <ul class="space-y-1 text-slate-400">
      {#each MAGNET_MASS_REFERENCES as reference (reference.grade + reference.dimensionsMm.join("x"))}
        <li>{reference.dimensionsMm.join(" × ")} mm {reference.grade}: {reference.massG.toFixed(2)} g each. {reference.source}.</li>
      {/each}
    </ul>
    <p class="text-slate-400">Other sizes use volume × approximate NdFeB density of 7.6 g/cm³. Grade is not treated as an exact density measurement.</p>
  </Disclosure>
</PanelSection>

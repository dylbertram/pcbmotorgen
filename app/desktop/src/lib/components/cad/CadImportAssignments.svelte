<script lang="ts">
  import Field from "../ui/Field.svelte";
  import HelpTag from "../ui/HelpTag.svelte";
  import Notice from "../ui/Notice.svelte";
  import SelectSetting from "../ui/SelectSetting.svelte";
  import TextField from "../ui/TextField.svelte";
  import type { CadGeometry } from "../../types";
  import { PHASE_LABELS, phaseOf, withCoilPhase } from "../../cad/cadPhases";

  let { geometry, sourceLayerCoils, coils, coilType, phases, busy, onAssignSourceLayer, onGeometryChange }: {
    geometry: CadGeometry;
    sourceLayerCoils: Record<string, string>;
    coils: string[];
    coilType: "motor" | "sensor";
    phases: number;
    busy: boolean;
    onAssignSourceLayer: (name: string, coil: string) => void;
    onGeometryChange: (geometry: CadGeometry) => void;
  } = $props();
  const id = $props.id();
</script>

<section class="border-t border-slate-700 pt-3" aria-label="Source layer coil assignments">
  <h3 class="flex items-center text-xs font-medium text-slate-100">
    Source coils
    <HelpTag label="About source coils" tip="Layers given the same coil name are merged. Copper layers come from Z heights." />
  </h3>
  <div class="mt-2.5 flex items-center justify-between text-[11px] font-medium text-slate-400" aria-hidden="true">
    <span>DXF layer</span>
    <span class="w-[6.5rem]">Coil</span>
  </div>
  <div class="mt-1.5 grid gap-2">
    {#each Object.entries(geometry.source_layer_coils ?? {}) as [name, coil] (name)}
      <Field label={name} for={`${id}-source-${name}`}>
        <TextField id={`${id}-source-${name}`} aria-label={`Coil for source layer ${name}`} value={Object.hasOwn(sourceLayerCoils, name) ? sourceLayerCoils[name] : coil} oninput={(event) => onAssignSourceLayer(name, event.currentTarget.value)} disabled={busy} />
      </Field>
    {/each}
  </div>
  {#if Object.values(sourceLayerCoils).some((coil) => !coil.trim())}
    <Notice level="error" class="mt-2">Enter a coil name for every DXF layer.</Notice>
  {/if}
</section>
{#if coilType === "motor"}
  <section class="border-t border-slate-700 pt-3" aria-label="Motor phase assignments">
    <h3 class="text-xs font-medium text-slate-100">Motor phases</h3>
    <p class="mt-1 text-[11px] text-slate-400">Coils on the same phase run in parallel.</p>
    <div class="mt-2.5 grid gap-2">
      {#each coils as coil (coil)}
        <SelectSetting label={coil} ariaLabel={`Phase for coil ${coil}`} value={phaseOf(geometry, coil) ?? ""} disabled={busy} placeholder="Choose phase"
          options={PHASE_LABELS.slice(0, phases).map((phase) => ({ value: phase, label: `Phase ${phase}` }))}
          onChange={(phase) => onGeometryChange(withCoilPhase(geometry, coil, phase || null))} />
      {/each}
    </div>
  </section>
{/if}

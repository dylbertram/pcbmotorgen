<script lang="ts">
  import Checkbox from "../../ui/Checkbox.svelte";
  import Disclosure from "../../ui/Disclosure.svelte";
  import Field from "../../ui/Field.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import type { MoveFormInput } from "../../../move/moveForm";

  let { form = $bindable(), savedCustomLoss, onOpenFieldSettings }: {
    form: MoveFormInput;
    savedCustomLoss: boolean;
    onOpenFieldSettings?: () => void;
  } = $props();
  const id = $props.id();
</script>

<Disclosure title="Advanced move settings">
  <div class="advanced-fields grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
    <Field label="Start speed" for="{id}-0">
      <TextField id="{id}-0" type="number" mono unit="m/s" step="0.01" aria-label="Start speed in metres per second" bind:value={form.advanced.initialVelocityMPerS} />
    </Field>
    <Field label="End speed" for="{id}-1">
      <TextField id="{id}-1" type="number" mono unit="m/s" step="0.01" aria-label="End speed in metres per second" bind:value={form.advanced.finalVelocityMPerS} />
    </Field>
    <Field label="Damping" for="{id}-2">
      <TextField id="{id}-2" type="number" mono unit="N·s/m" step="0.01" min="0" aria-label="Viscous damping" bind:value={form.advanced.dampingNsPerM} />
    </Field>
    <Field label="Added load" for="{id}-3">
      <TextField id="{id}-3" type="number" mono unit="N" step="0.01" aria-label="Signed external load" bind:value={form.advanced.externalLoadN} />
    </Field>
    <Field label="Electrical reference" for="{id}-4">
      <TextField id="{id}-4" type="number" mono unit="rad" step="0.0001" aria-label="Controller electrical reference in radians" bind:value={form.advanced.electricalAngleRad} />
    </Field>
    <Field label="Force-map positions" for="{id}-5">
      <TextField id="{id}-5" type="number" mono step="1" min="2" max="513" aria-label="Force-map positions" bind:value={form.advanced.forcePositions} />
    </Field>
    <Field label="Time step" for="{id}-step">
      <TextField id="{id}-step" type="number" mono unit="s" step="0.00001" min="0.00001" aria-label="Time step in seconds" placeholder="auto"
        value={form.advanced.timeStepS ?? ""} oninput={(e) => { const v = e.currentTarget.value; form.advanced.timeStepS = v === "" ? null : Number(v); }} />
    </Field>
    <Checkbox bind:checked={form.advanced.acceptsRegeneration} label="Supply can absorb returned energy" class="min-h-7 items-center" />
  </div>
  <p class="max-w-3xl text-[11px] leading-relaxed text-slate-400">Positions are measured from the start of travel. The electrical reference belongs to the controller, not the design; change it only if you know the winding polarity.</p>
  {#if savedCustomLoss}
    <p class="text-amber-300">This saved move has its own loss declaration. Calculate replaces it with the current engineering estimate. Export data first if you need the old declaration.</p>
  {/if}
  {#if onOpenFieldSettings}<Button variant="link" onclick={onOpenFieldSettings}>Field and loss settings</Button>{/if}
</Disclosure>

<style>
  .advanced-fields { --field-control: 8rem; max-width: 64rem; }
</style>

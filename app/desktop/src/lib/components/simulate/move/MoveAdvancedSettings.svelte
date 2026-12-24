<script lang="ts">
  import Checkbox from "../../ui/Checkbox.svelte";
  import Disclosure from "../../ui/Disclosure.svelte";
  import Field from "../../ui/Field.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import type { MoveFormInput } from "../../../move/moveForm";

  let { form = $bindable(), onOpenFieldSettings }: {
    form: MoveFormInput;
    onOpenFieldSettings?: () => void;
  } = $props();
  const id = $props.id();
  let editingAngle = $state(false);
</script>

<Disclosure title="Advanced move settings">
  <div class="advanced-move-wrap">
    <div class="advanced-fields grid gap-x-8 gap-y-2">
      <Field label="Start speed" for="{id}-0">
        <TextField id="{id}-0" type="number" mono unit="m/s" step="0.01" aria-label="Start speed in meters per second" bind:value={form.advanced.initialVelocityMPerS} />
      </Field>
      <Field label="End speed" for="{id}-1">
        <TextField id="{id}-1" type="number" mono unit="m/s" step="0.01" aria-label="End speed in meters per second" bind:value={form.advanced.finalVelocityMPerS} />
      </Field>
      <Field label="Damping" for="{id}-2">
        <TextField id="{id}-2" type="number" mono unit="N·s/m" step="0.01" min="0" aria-label="Viscous damping" bind:value={form.advanced.dampingNsPerM} />
      </Field>
      <Field label="Added load" for="{id}-3">
        <TextField id="{id}-3" type="number" mono unit="N" step="0.01" aria-label="Signed external load" bind:value={form.advanced.externalLoadN} />
      </Field>
      <Field label="Electrical reference" for="{id}-4"
        help="Controller setting, not part of the motor design. Change only if you know the winding polarity.">
        <TextField id="{id}-4" type="number" mono unit="rad" step="0.0001" aria-label="Controller electrical reference in radians"
          value={editingAngle ? (Number.isFinite(form.advanced.electricalAngleRad) ? form.advanced.electricalAngleRad : "") : (Number.isFinite(form.advanced.electricalAngleRad) ? Number(form.advanced.electricalAngleRad.toFixed(4)) : "")}
          onfocus={() => { editingAngle = true; }}
          onblur={() => { editingAngle = false; }}
          oninput={(e) => { const v = e.currentTarget.value; form.advanced.electricalAngleRad = v === "" ? Number.NaN : Number(v); }} />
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
  </div>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
    <p class="text-[11px] text-slate-400">From/To start at 0 mm (start of travel).</p>
    {#if onOpenFieldSettings}<Button variant="link" onclick={onOpenFieldSettings}>Field and loss settings</Button>{/if}
  </div>
</Disclosure>

<style>
  .advanced-move-wrap { container-type: inline-size; }
  .advanced-fields { --field-control: 8rem; max-width: 64rem; grid-template-columns: minmax(0, 1fr); }
  @container (min-width: 440px) {
    .advanced-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @container (min-width: 740px) {
    .advanced-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
</style>

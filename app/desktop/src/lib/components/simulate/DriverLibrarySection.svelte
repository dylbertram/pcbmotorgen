<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Field from "../ui/Field.svelte";
  import Notice from "../ui/Notice.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import type { DriverSpec } from "../../types";
  import { DRIVER_PRESETS } from "../../types";
  import { driverValidationError } from "../../driver/driverLibrary";
  import { driverLibrary } from "../../driver/driverLibraryStore.svelte";
  import AddDriverModal from "./AddDriverModal.svelte";
  const id = $props.id();

  let { disabled = false }: { disabled?: boolean } = $props();

  /** Names of the drivers shipped with the app (still ordinary library rows). */
  const bundledNames = new Set(DRIVER_PRESETS.map((driver) => driver.name));

  /** Editable form values: datasheet-friendly units (mΩ, kHz) like the Add dialog. */
  interface DriverDraft {
    name: string;
    supports_delta: boolean;
    min_supply_v: number;
    max_supply_v: number;
    peak_current_a: number;
    continuous_rms_a: number;
    rds_on_mohm: number;
    max_pwm_khz: number;
  }

  let editingIndex = $state<number | null>(null);
  let draft = $state<DriverDraft | null>(null);
  let error = $state<string | null>(null);
  let adding = $state(false);


  function toDraft(driver: DriverSpec): DriverDraft {
    return {
      name: driver.name,
      supports_delta: driver.supports_delta === true,
      min_supply_v: driver.min_supply_v,
      max_supply_v: driver.max_supply_v,
      peak_current_a: driver.peak_current_a,
      continuous_rms_a: driver.continuous_rms_a,
      rds_on_mohm: Math.round(driver.rds_on_ohm * 1e4) / 10,
      max_pwm_khz: driver.max_pwm_hz / 1e3,
    };
  }

  function edit(index: number): void {
    editingIndex = index;
    draft = toDraft(driverLibrary.drivers[index]);
    error = null;
  }

  function cancel(): void {
    editingIndex = null;
    draft = null;
    error = null;
  }

  function save(): void {
    if (editingIndex === null || !draft) return;
    const driver: DriverSpec = {
      name: draft.name.trim(),
      supports_delta: draft.supports_delta,
      min_supply_v: Number(draft.min_supply_v),
      max_supply_v: Number(draft.max_supply_v),
      peak_current_a: Number(draft.peak_current_a),
      continuous_rms_a: Number(draft.continuous_rms_a),
      rds_on_ohm: Number(draft.rds_on_mohm) / 1e3,
      max_pwm_hz: Number(draft.max_pwm_khz) * 1e3,
    };
    const invalid = driverValidationError(driver);
    if (invalid) {
      error = invalid;
      return;
    }
    const name = driver.name.toLowerCase();
    if (driverLibrary.drivers.some((saved, i) => i !== editingIndex && saved.name.trim().toLowerCase() === name)) {
      error = `A driver named "${driver.name}" already exists. Use another name.`;
      return;
    }
    driverLibrary.update(editingIndex, driver);
    cancel();
  }

  function remove(index: number): void {
    if (editingIndex === index) cancel();
    driverLibrary.remove(index);
  }

  function add(driver: DriverSpec): void {
    driverLibrary.add(driver);
    adding = false;
  }
</script>

<fieldset disabled={disabled}>
  <legend class="text-sm font-semibold">Driver library</legend>
  <div class="mb-3 mt-1.5 flex items-center justify-between gap-3">
    <p class="text-xs leading-relaxed text-slate-400">
      Shared with Driver settings and the calculator. Bundled drivers can be edited or removed.
    </p>
    <Button class="shrink-0" onclick={() => (adding = true)}>Add driver…</Button>
  </div>

  {#if driverLibrary.drivers.length === 0}
    <p class="text-xs text-slate-500">No saved drivers. Add one here or in Driver settings.</p>
  {/if}

  <ul class="space-y-2">
    {#each driverLibrary.drivers as driver, index (index)}
      <li class={["rounded-md border p-3", editingIndex === index ? "border-emerald-500/40 bg-slate-800/70" : "border-slate-700 bg-slate-800/40"]}>
        {#if editingIndex === index && draft}
          <div class="space-y-2">
            <Field label="Driver name" for="{id}-name" wide><TextField id="{id}-name" bind:value={draft.name} maxlength={100} aria-label="Driver name" /></Field>
            <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              <Field label="Min supply" for="{id}-min_supply_v"><TextField id="{id}-min_supply_v" type="number" mono unit="V" min="0" step="any" bind:value={draft.min_supply_v} aria-label="Driver minimum supply (V)" /></Field>
              <Field label="Max supply" for="{id}-max_supply_v"><TextField id="{id}-max_supply_v" type="number" mono unit="V" min="0.001" step="any" bind:value={draft.max_supply_v} aria-label="Driver maximum supply (V)" /></Field>
              <Field label="Peak / OCP" for="{id}-peak_current_a"><TextField id="{id}-peak_current_a" type="number" mono unit="A" min="0.001" step="any" bind:value={draft.peak_current_a} aria-label="Driver peak current (A)" /></Field>
              <Field label="Continuous RMS" for="{id}-continuous_rms_a"><TextField id="{id}-continuous_rms_a" type="number" mono unit="A" min="0.001" step="any" bind:value={draft.continuous_rms_a} aria-label="Driver continuous current (A RMS)" /></Field>
              <Field label="On-resistance" for="{id}-rds_on_mohm" help="High-side + low-side on-resistance in the current path."><TextField id="{id}-rds_on_mohm" type="number" mono unit="mΩ" min="0" step="any" bind:value={draft.rds_on_mohm} aria-label="Driver on-resistance (mΩ)" /></Field>
              <Field label="Max PWM" for="{id}-max_pwm_khz"><TextField id="{id}-max_pwm_khz" type="number" mono unit="kHz" min="0.001" step="any" bind:value={draft.max_pwm_khz} aria-label="Driver maximum PWM frequency (kHz)" /></Field>
            </div>
            <Checkbox bind:checked={draft.supports_delta} label="Supports delta"
              help="Enable only if the driver datasheet confirms delta support. Delta analysis is not yet available." />
          </div>
          {#if error}<Notice level="error" class="mt-2">{error}</Notice>{/if}
          <div class="mt-3 flex justify-end gap-2 border-t border-slate-700 pt-2.5">
            <Button aria-label="Cancel driver edit" onclick={cancel}>Cancel</Button>
            <Button class="border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/15" onclick={save}>Save driver</Button>
          </div>
        {:else}
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                <span class="truncate" title={driver.name}>{driver.name}</span>
                {#if bundledNames.has(driver.name)}<span class="shrink-0 rounded-full border border-slate-600 px-1.5 py-0.5 text-[11px] text-slate-400">Bundled</span>{/if}
              </p>
              <p class="mt-0.5 text-[11px] tabular-nums text-slate-400">
                {driver.min_supply_v}–{driver.max_supply_v} V · {driver.continuous_rms_a} A RMS · {driver.peak_current_a} A peak · {driver.supports_delta ? "Delta declared" : "Star (wye) for evaluation"}
              </p>
            </div>
            <div class="flex shrink-0 gap-2">
              <Button aria-label={`Edit ${driver.name}`} onclick={() => edit(index)}>Edit</Button>
              <Button variant="danger" aria-label={`Remove ${driver.name}`} onclick={() => remove(index)}>Remove</Button>
            </div>
          </div>
        {/if}
      </li>
    {/each}
  </ul>

  {#if !driverLibrary.storageAvailable}
    <Notice level="warning" live={true} class="mt-2">Library storage unavailable; driver changes clear on restart.</Notice>
  {/if}
</fieldset>

{#if adding}
  <AddDriverModal
    zIndex={150}
    existingNames={driverLibrary.drivers.map((driver) => driver.name)}
    onAdd={add}
    onClose={() => (adding = false)}
  />
{/if}

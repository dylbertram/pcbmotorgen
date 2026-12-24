<script lang="ts">
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Checkbox from "../ui/Checkbox.svelte";
  import Field from "../ui/Field.svelte";
  import Notice from "../ui/Notice.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import type { DriverSpec } from "../../types";
  import { driverValidationError } from "../../driver/driverLibrary";

  let { existingNames, onAdd, onClose, zIndex = 50, selectOnAdd = false }: {
    existingNames: string[];
    onAdd: (driver: DriverSpec) => void;
    onClose: () => void;
    /** Stacking order; the Settings dialog raises it so the modal sits above. */
    zIndex?: number;
    /** Mention that the new driver will be selected immediately (e.g. from DriverSelector). */
    selectOnAdd?: boolean;
  } = $props();

  let open = $state(true);
  let error = $state<string | null>(null);
  const id = $props.id();

  function parseField(data: FormData, key: string): number {
    const raw = String(data.get(key) ?? "").trim();
    return raw === "" ? Number.NaN : Number(raw);
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const driver: DriverSpec = {
      name: String(data.get("name") ?? "").trim(),
      supports_delta: data.get("supports_delta") === "on",
      min_supply_v: parseField(data, "min_supply_v"),
      max_supply_v: parseField(data, "max_supply_v"),
      peak_current_a: parseField(data, "peak_current_a"),
      continuous_rms_a: parseField(data, "continuous_rms_a"),
      rds_on_ohm: parseField(data, "rds_on_mohm") / 1e3,
      max_pwm_hz: parseField(data, "max_pwm_khz") * 1e3,
    };
    error = driverValidationError(driver);
    if (!error && existingNames.some((name) => name.toLowerCase() === driver.name.toLowerCase())) {
      error = `A driver named "${driver.name}" already exists. Use another name.`;
    }
    if (error) {
      form.querySelector<HTMLElement>(":invalid")?.focus();
      return;
    }
    onAdd(driver);
  }
</script>

<ModalDialog bind:open {onClose} {zIndex} title="Add driver"
  description={selectOnAdd ? "Enter datasheet limits. The new driver will be selected for evaluation." : "Enter datasheet limits."}>
  <form id="{id}-form" novalidate onsubmit={submit} class="space-y-3">
    <Field label="Driver name" for="{id}-name" wide><TextField id="{id}-name" name="name" required maxlength={100} /></Field>
    <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
      <Field label="Min supply" for="{id}-min_supply_v"><TextField id="{id}-min_supply_v" name="min_supply_v" aria-label="Min supply (V)" type="number" mono unit="V" required min="0" step="any" /></Field>
      <Field label="Max supply" for="{id}-max_supply_v"><TextField id="{id}-max_supply_v" name="max_supply_v" aria-label="Max supply (V)" type="number" mono unit="V" required min="0.001" step="any" /></Field>
      <Field label="Peak / OCP" for="{id}-peak_current_a"><TextField id="{id}-peak_current_a" name="peak_current_a" aria-label="Peak / OCP (A)" type="number" mono unit="A" required min="0.001" step="any" /></Field>
      <Field label="Continuous RMS" for="{id}-continuous_rms_a"><TextField id="{id}-continuous_rms_a" name="continuous_rms_a" aria-label="Continuous (A RMS)" type="number" mono unit="A" required min="0.001" step="any" /></Field>
      <Field label="On-resistance" for="{id}-rds_on_mohm" help="High-side + low-side on-resistance in the current path."><TextField id="{id}-rds_on_mohm" name="rds_on_mohm" aria-label="On-resistance (mΩ)" type="number" mono unit="mΩ" required min="0" step="any" /></Field>
      <Field label="Max PWM" for="{id}-max_pwm_khz"><TextField id="{id}-max_pwm_khz" name="max_pwm_khz" aria-label="Max PWM (kHz)" type="number" mono unit="kHz" required min="0.001" step="any" /></Field>
    </div>
    <Checkbox name="supports_delta" label="Supports delta"
      help="Enable only if the driver datasheet confirms delta support. Delta analysis is not yet available." />
    {#if error}<Notice level="error">{error}</Notice>{/if}
  </form>
  {#snippet footer(close)}
    <Button onclick={close}>Cancel</Button>
    <Button variant="primary" type="submit" form="{id}-form">Add driver</Button>
  {/snippet}
</ModalDialog>

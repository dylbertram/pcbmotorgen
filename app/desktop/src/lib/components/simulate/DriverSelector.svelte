<script lang="ts">
  import Notice from "../ui/Notice.svelte";
  import Select from "../ui/Select.svelte";
  import Button from "../ui/Button.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { DriverSpec } from "../../types";
  import { driverLibrary } from "../../driver/driverLibraryStore.svelte";
  import AddDriverModal from "./AddDriverModal.svelte";

  let { config }: { config: ConfigStore } = $props();
  const id = $props.id();
  let addingDriver = $state(false);
  let drivers = $derived([
    config.drive.driver,
    ...driverLibrary.drivers.filter((driver) => driver.name !== config.drive.driver.name),
  ]);

  function choosePreset(name: string): void {
    const preset = drivers.find((driver) => driver.name === name);
    const current = config.drive.driver;
    if (!driverLibrary.drivers.some((driver) => driver.name === current.name)) {
      driverLibrary.add(current);
    }
    if (preset) config.drive = { ...config.drive, driver: { ...preset } };
  }

  function addDriver(driver: DriverSpec): void {
    driverLibrary.add(driver);
    config.drive = { ...config.drive, driver };
    addingDriver = false;
  }
</script>

<div class="space-y-1.5">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <label for={id} class="text-xs font-medium text-slate-300">Driver</label>
    <Button onclick={() => (addingDriver = true)}>Add driver…</Button>
  </div>
  <Select {id} ariaLabel="Driver to evaluate" value={config.drive.driver.name} onChange={choosePreset}
    options={drivers.map((driver) => ({ value: driver.name, label: driver.name }))} />
  <p class="text-[11px] tabular-nums text-slate-400">
    {config.drive.driver.min_supply_v}–{config.drive.driver.max_supply_v} V · {config.drive.driver.continuous_rms_a} A RMS · {config.drive.driver.peak_current_a} A peak · {config.drive.driver.supports_delta ? "Delta declared (star-only analysis)" : "Star (wye) required for evaluation"}
  </p>
  {#if !driverLibrary.storageAvailable}
    <Notice level="warning" live={true}>Library storage unavailable; saved drivers will not persist across restarts. Save this project to keep the selected driver's parameters.</Notice>
  {/if}
</div>

{#if addingDriver}
  <AddDriverModal selectOnAdd existingNames={drivers.map((driver) => driver.name)} onAdd={addDriver} onClose={() => (addingDriver = false)} />
{/if}

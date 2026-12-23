<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { DriveSettings } from "../../../types";
  import Field from "../../ui/Field.svelte";
  import Select from "../../ui/Select.svelte";

  let { config }: { config: ConfigStore } = $props();
  const id = $props.id();
  const weights = [0.5, 1, 2, 3].map((oz) => ({ value: oz, label: `${oz} oz` }));
  function update(patch: Partial<DriveSettings>): void {
    config.drive = { ...config.drive, ...patch };
  }
</script>

<Field label="Copper, outer / inner" help="Finished copper weight of the outer and inner layers. 1 oz ≈ 35 µm, 2 oz ≈ 70 µm." helpLabel="About copper weight" wide for={id}>
  <div class="grid grid-cols-2 gap-1.5">
    <Select {id} ariaLabel="Outer layer copper weight" options={weights} value={config.drive.outer_copper_oz} onChange={(oz) => update({ outer_copper_oz: oz })} />
    <Select ariaLabel="Inner layer copper weight" options={weights} value={config.drive.inner_copper_oz} onChange={(oz) => update({ inner_copper_oz: oz })} />
  </div>
</Field>

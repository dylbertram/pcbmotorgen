<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { RoutingParamDef } from "../../../types";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import SelectSetting from "../../ui/SelectSetting.svelte";

  let { config }: { config: ConfigStore } = $props();
  const defs = $derived(config.routing_param_defs.filter((def) => def.key !== "connection" && !(config.generatorEndType?.kind === "parameter" && def.key === config.generatorEndType.key)));

  function valueFor(def: RoutingParamDef): number {
    const value = config.routing_params[def.key];
    return typeof value === "number" && Number.isFinite(value) ? value : def.default;
  }

  function helpFor(def: RoutingParamDef): string | undefined {
    const range = def.min === undefined && def.max === undefined ? "" :
      `Range: ${def.min ?? "unbounded"} to ${def.max ?? "unbounded"}${def.multiple_of ? `, multiples of ${def.multiple_of}` : ""}.`;
    return [def.description, range].filter(Boolean).join(" ") || undefined;
  }
</script>

{#if defs.length === 0}
  <p class="text-xs text-slate-400">No pattern settings.</p>
{:else}
  <div class="settings-grid">
    {#each defs as def (def.key)}
      {#if def.options?.length}
        <SelectSetting id={`routing-param-${def.key}`} label={def.label} help={helpFor(def)} options={def.options} wide={def.options.some((option) => option.label.length > 11)}
          value={valueFor(def)} onChange={(value) => config.setRoutingParam(def.key, value)} />
      {:else}
        <NumberSetting
          id={`routing-param-${def.key}`}
          label={def.label}
          help={helpFor(def)}
          value={valueFor(def)}
          step={def.multiple_of ?? def.step ?? (def.param_type === "int" ? 1 : 0.1)}
          integer={def.param_type === "int"}
          min={def.min}
          max={def.max}
          multipleOf={def.multiple_of ?? undefined}
          onCommit={(value) => config.setRoutingParam(def.key, value)}
        />
      {/if}
    {/each}
  </div>
{/if}

<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { RoutingParamDef } from "../../../types";
  import NumberField from "../../ui/NumberField.svelte";
  import HelpTag from "../../ui/HelpTag.svelte";

  let { config }: { config: ConfigStore } = $props();
  const defs = $derived(config.routing_param_defs.filter((def) => def.key !== "connection" && !(config.generatorEndType?.kind === "parameter" && def.key === config.generatorEndType.key)));

  function valueFor(def: RoutingParamDef): number {
    const value = config.routing_params[def.key];
    return typeof value === "number" && Number.isFinite(value) ? value : def.default;
  }

</script>

<div class="space-y-2">
  {#if defs.length === 0}
    <p class="text-xs text-slate-400">No pattern settings.</p>
  {:else}
    <div class="routing-fields grid gap-x-3 gap-y-2">
      {#each defs as def (def.key)}
        <label class="min-w-0">
          <span class="flex flex-wrap items-center justify-between gap-2">
            <span class="min-w-0 text-xs text-slate-300">
              {def.label}
              {#if def.description || def.min !== undefined || def.max !== undefined}
                <HelpTag label={`About ${def.label}`}>
                  {#if def.description}<p>{def.description}</p>{/if}
                  {#if def.min !== undefined || def.max !== undefined}<p class="mt-1">Range: {def.min ?? "unbounded"} to {def.max ?? "unbounded"}{def.multiple_of ? `, multiples of ${def.multiple_of}` : ""}.</p>{/if}
                </HelpTag>
              {/if}
            </span>
            {#if def.options?.length}
              <select
                id={`routing-param-${def.key}`}
                aria-label={def.label}
                class="min-h-8 max-w-full rounded-md border border-slate-700 bg-slate-800 px-2 text-xs text-emerald-200 hover:border-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
                value={valueFor(def)}
                onchange={(event) => config.setRoutingParam(def.key, Number(event.currentTarget.value))}
              >
                {#each def.options as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            {:else}
              <NumberField
                id={`routing-param-${def.key}`}
                value={valueFor(def)}
                step={def.multiple_of ?? def.step ?? (def.param_type === "int" ? 1 : 0.1)}
                integer={def.param_type === "int"}
                min={def.min}
                max={def.max}
                multipleOf={def.multiple_of ?? undefined}
                ariaLabel={def.label}
                class="w-24 shrink-0 px-2 py-1 text-xs font-mono text-emerald-200"
                onCommit={(value) => config.setRoutingParam(def.key, value)}
              />
            {/if}
          </span>
        </label>
      {/each}
    </div>
  {/if}
</div>

<style>
  @container (min-width: 560px) {
    .routing-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>

<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";
  import { Select } from "bits-ui";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { formatLayerRange } from "../../../constraints/layerConstraints";
  import { routingSources } from "../../../routing/routingSources";
  import GeneratorUploadPanel from "../../plugins/GeneratorUploadPanel.svelte";
  import Separator from "../../ui/Separator.svelte";
  import RoutingParamsPanel from "./RoutingParamsPanel.svelte";

  let { config, cadGeometryActive = false, cadSourceFileName, onImportCad, onUseGenerated }: {
    config: ConfigStore;
    cadGeometryActive?: boolean;
    cadSourceFileName?: string;
    onImportCad: () => void;
    onUseGenerated: () => void;
  } = $props();

  const LOAD = "__load_generator__";
  const FILE = "__load_design_file__";
  const IMPORTED = "__imported_design__";
  let modalOpen = $state(false);
  const sources = $derived(routingSources(config.routing_patterns, config.routing_pattern, config.routing_params));
  const patternItems = $derived([
    ...(cadGeometryActive ? [{ value: IMPORTED, label: cadSourceFileName?.trim() || "Imported DXF design" }] : []),
    ...sources.map(({ value, label }) => ({ value, label })),
    { value: LOAD, label: "+ Load new generator…" },
    { value: FILE, label: "Load design from file…" },
  ]);
  const layerItems = $derived(config.layerOptions.map(n => ({ value: String(n), label: String(n) })));

  // File and generator actions must not replace the selection on cancel.
  function selectedPattern(): string {
    if (cadGeometryActive) return IMPORTED;
    const end = config.generatorEndType;
    const current = end?.kind === "parameter" ? config.routing_params[end.key] ?? end.default : undefined;
    return sources.find(source => source.patternId === config.routing_pattern &&
      (!source.parameter || source.parameter.value === current))?.value ?? "";
  }

  function selectPattern(value: string) {
    if (value === FILE) return onImportCad();
    if (value === LOAD) {
      modalOpen = true;
      return;
    }
    const source = sources.find(item => item.value === value);
    if (!source) return;
    const changed = config.routing_pattern !== source.patternId;
    config.routing_pattern = source.patternId;
    const end = config.generatorEndType;
    const param = source.parameter;
    if (param && param.value !== (config.routing_params[param.key] ?? (end?.kind === "parameter" ? end.default : undefined))) {
      config.setRoutingParam(param.key, param.value);
    }
    onUseGenerated();
    if (changed || cadGeometryActive) void config.loadRoutingParams(source.patternId);
  }
</script>

{#snippet menu(id: string, label: string, items: { value: string; label: string }[], current: string)}
  <Select.Trigger {id} aria-label={label} title={items.find(item => item.value === current)?.label}
    class="flex min-h-8 min-w-0 items-center justify-between gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 text-left text-xs text-slate-100 transition-colors enabled:hover:border-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 disabled:opacity-60">
    <span class="truncate"><Select.Value placeholder="Loading patterns…" /></span>
    <ChevronDown size={14} class="shrink-0 text-slate-400" aria-hidden="true" />
  </Select.Trigger>
  <Select.Portal>
    <Select.Content class="z-50 max-h-72 min-w-[var(--bits-select-anchor-width)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-slate-700 bg-slate-800 p-1 shadow-lg focus:outline-none">
      {#each items as item (item.value)}
        {#if item.value === LOAD && items.length > 2}<Separator class="my-1" />{/if}
        <Select.Item {...item}
          class="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-xs outline-none data-[highlighted]:bg-slate-700 data-[selected]:text-emerald-300 {item.value === LOAD || item.value === FILE ? 'text-emerald-300' : 'text-slate-100'}">
          <span class="break-all">{item.label}</span>
          {#if item.value === current}<Check size={14} class="shrink-0" aria-hidden="true" />{/if}
        </Select.Item>
      {/each}
    </Select.Content>
  </Select.Portal>
{/snippet}

<div class="space-y-2.5 text-xs text-slate-300">
  <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
    <label id="routing-source-heading" for="routing-pattern" class="font-medium">Routing source</label>
    <Select.Root type="single" bind:value={selectedPattern, selectPattern} items={patternItems}>
      {@render menu("routing-pattern", "Routing source", patternItems, selectedPattern())}
    </Select.Root>
  </div>
  {#if !cadGeometryActive}
    <div class="grid grid-cols-[1fr_6rem] items-center gap-2">
      <label for="num-layers">Copper layers
        {#if Object.values(config.patternLayerRange).some(value => value !== null)}
          <span class="ml-1 text-[11px] text-slate-400" role="note">{formatLayerRange(config.patternLayerRange)}</span>
        {/if}
      </label>
      <Select.Root type="single" items={layerItems} value={String(config.num_layers)}
        disabled={layerItems.length <= 1} onValueChange={value => {
          if (config.layerOptions.includes(Number(value))) config.num_layers = Number(value);
        }}>
        {@render menu("num-layers", "Copper layer count", layerItems, String(config.num_layers))}
      </Select.Root>
    </div>
    <RoutingParamsPanel {config} />
  {/if}
</div>

{#if modalOpen}
  <GeneratorUploadPanel {config} onClose={() => (modalOpen = false)} />
{/if}

<script lang="ts">
  import RoutingSelect from "./RoutingSelect.svelte";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { formatLayerRange } from "../../../constraints/layerConstraints";
  import { routingSources } from "../../../routing/routingSources";
  import GeneratorUploadPanel from "../../plugins/GeneratorUploadPanel.svelte";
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
    { value: LOAD, label: "+ Load new generator…", action: true },
    { value: FILE, label: "Load design from file…", action: true },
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

<div class="space-y-2.5 text-xs text-slate-300">
  <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
    <label id="routing-source-heading" for="routing-pattern" class="font-medium">Routing source</label>
    <RoutingSelect id="routing-pattern" label="Routing source" items={patternItems} value={selectedPattern()} onChange={selectPattern} />
  </div>
  {#if !cadGeometryActive}
    <div class="grid grid-cols-[1fr_6rem] items-center gap-2">
      <label for="num-layers">Copper layers
        {#if Object.values(config.patternLayerRange).some(value => value !== null)}
          <span class="ml-1 text-[11px] text-slate-400" role="note">{formatLayerRange(config.patternLayerRange)}</span>
        {/if}
      </label>
      <RoutingSelect id="num-layers" label="Copper layer count" items={layerItems} value={String(config.num_layers)}
        disabled={layerItems.length <= 1} onChange={value => {
          if (config.layerOptions.includes(Number(value))) config.num_layers = Number(value);
        }} />
    </div>
    <RoutingParamsPanel {config} />
  {/if}
</div>

{#if modalOpen}
  <GeneratorUploadPanel {config} onClose={() => (modalOpen = false)} />
{/if}

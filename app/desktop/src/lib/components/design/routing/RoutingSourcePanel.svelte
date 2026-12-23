<script lang="ts">
  import Field from "../../ui/Field.svelte";
  import SelectMenu from "../../ui/SelectMenu.svelte";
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

<div class="space-y-2">
  <Field label="Routing source" for="routing-pattern" wide>
    <SelectMenu id="routing-pattern" label="Routing source" items={patternItems} value={selectedPattern()} onChange={selectPattern} />
  </Field>
  {#if !cadGeometryActive}
    <Field label="Copper layers" for="num-layers">
      {#snippet labelExtra()}
        {#if Object.values(config.patternLayerRange).some(value => value !== null)}
          <span class="text-[11px] text-slate-400" role="note">{formatLayerRange(config.patternLayerRange)}</span>
        {/if}
      {/snippet}
      <SelectMenu id="num-layers" label="Copper layer count" items={layerItems} value={String(config.num_layers)}
        disabled={layerItems.length <= 1} onChange={value => {
          if (config.layerOptions.includes(Number(value))) config.num_layers = Number(value);
        }} />
    </Field>
    <RoutingParamsPanel {config} />
  {/if}
</div>

{#if modalOpen}
  <GeneratorUploadPanel {config} onClose={() => (modalOpen = false)} />
{/if}

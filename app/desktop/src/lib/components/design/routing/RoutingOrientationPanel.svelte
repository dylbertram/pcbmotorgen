<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { CadGeometry } from "../../../types";
  import { DEFAULT_ROUTING_ORIENTATION, flipCadGeometry, type RoutingFlip } from "../../../routing/routingOrientation";

  let { config, geometry = null, onGeometryChange }: {
    config: ConfigStore;
    geometry?: CadGeometry | null;
    onGeometryChange?: (geometry: CadGeometry) => void;
  } = $props();
  const flips = [
    { key: "mirror_x", name: "Mirror X", label: "Mirror left/right (X)", help: "Swap the left and right ends of the winding." },
    { key: "mirror_y", name: "Mirror Y", label: "Mirror up/down (Y)", help: "Reflect the winding across its horizontal centerline." },
    { key: "reverse_layers", name: "Reverse Z", label: "Reverse layers (Z)", help: "Reverse the stackup, copper layers, via spans and terminals." },
  ] as const;
  function toggle(key: RoutingFlip) {
    if (geometry) {
      if (!onGeometryChange) return;
      onGeometryChange(flipCadGeometry($state.snapshot(geometry), { ...DEFAULT_ROUTING_ORIENTATION, [key]: true }));
      if (key === "reverse_layers") config.reversePcbStackup();
      return;
    }
    config.toggleRoutingFlip(key);
  }
</script>

<fieldset class="min-w-0" aria-label="Routing orientation">
  <legend class="mb-1.5 text-xs font-medium text-slate-300">Orientation</legend>
  <div class="grid grid-cols-3 gap-1.5">
    {#each flips as flip (flip.key)}
      <label class="flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 text-xs text-slate-200 transition-colors hover:border-slate-500 has-[:checked]:border-emerald-500/60 has-[:checked]:bg-emerald-500/10 has-[:checked]:text-emerald-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500" title={flip.help}>
        <input type="checkbox" class="accent-emerald-500" aria-label={flip.label}
          checked={geometry ? geometry.applied_orientation?.[flip.key] ?? false : config.routing_orientation[flip.key]}
          disabled={!!geometry && !onGeometryChange} onchange={() => toggle(flip.key)} />
        {flip.name}
      </label>
    {/each}
  </div>
</fieldset>

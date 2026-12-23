<script lang="ts">
  import type { CadGeometry } from "../../../types/dxf";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { importedCopperOffset, validateDesign, hasErrors as hasFindingsErrors } from "../../../constraints/validation";

  import Notice from "../../ui/Notice.svelte";

  let { config, cadGeometry = null }: { config: ConfigStore; cadGeometry?: CadGeometry | null } = $props();

  const copperOffset = $derived(cadGeometry
    ? importedCopperOffset(cadGeometry.routing, config.active_area_width_mm, config.magnet_cross_width_mm) : null);
  let findings = $derived([...validateDesign(config), ...(copperOffset ? [copperOffset] : [])]);
  let hasErrors = $derived(hasFindingsErrors(findings));
</script>

{#if findings.length > 0}
  <Notice level={hasErrors ? "error" : "warning"} title={hasErrors ? "Design needs attention" : "Design guidance"}>
    {#each findings as finding (finding.id)}
      <p>{#if hasErrors}<span class="font-semibold">{finding.level === "error" ? "Error: " : "Warning: "}</span>{/if}{finding.message}</p>
    {/each}
  </Notice>
{/if}

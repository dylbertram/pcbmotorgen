<script lang="ts">
  import type { CadGeometry } from "../../../types/dxf";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { importedCopperOffset, validateDesign } from "../../../constraints/validation";

  import Notice from "../../ui/Notice.svelte";

  let { config, cadGeometry = null, pinned = false }: {
    config: ConfigStore;
    cadGeometry?: CadGeometry | null;
    pinned?: boolean;
  } = $props();

  const copperOffset = $derived(cadGeometry
    ? importedCopperOffset(cadGeometry.routing, config.active_area_width_mm, config.magnet_cross_width_mm) : null);
  let findings = $derived([...validateDesign(config), ...(copperOffset ? [copperOffset] : [])]);
  let errorCount = $derived(findings.filter((finding) => finding.level === "error").length);
  let warningCount = $derived(findings.length - errorCount);
  let hasErrors = $derived(errorCount > 0);
  let mixed = $derived(errorCount > 0 && warningCount > 0);
  let title = $derived(
    mixed
      ? `${errorCount === 1 ? "Design error" : "Design errors"} & ${warningCount === 1 ? "warning" : "warnings"}`
      : hasErrors
        ? errorCount === 1 ? "Design error" : "Design errors"
        : warningCount === 1 ? "Design warning" : "Design warnings",
  );
</script>

{#if findings.length > 0}
  <div class={pinned ? "max-h-40 shrink-0 overflow-y-auto border-b border-slate-700 p-2" : undefined}>
    <Notice level={hasErrors ? "error" : "warning"} {title}>
      {#each findings as finding (finding.id)}
        <p>{#if mixed}<span class="font-semibold">{finding.level === "error" ? "Error: " : "Warning: "}</span>{/if}{finding.message}</p>
      {/each}
    </Notice>
  </div>
{/if}

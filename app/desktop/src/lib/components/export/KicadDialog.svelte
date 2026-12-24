<script lang="ts">
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { ProjectStore } from "../../stores/project.svelte";
  import type { DrcController } from "../../drc/drcController.svelte";
  import KicadPanel from "./KicadPanel.svelte";
  import SensorKicadPanel from "./SensorKicadPanel.svelte";
  import type { SensorStore } from "../../sensor/sensor.svelte";

  let { open = $bindable(false), config, projects, drc, sensor }: {
    open: boolean;
    config: ConfigStore;
    projects: ProjectStore;
    drc: DrcController;
    sensor?: SensorStore;
  } = $props();

  let description = $derived(
    projects.kind === "sensor"
      ? "Write generated sensor tracks and vias to an open two-layer KiCad board."
      : "Connect to an open KiCad board, check compatibility, then write coils.",
  );
</script>

<ModalDialog bind:open closable size="md" zIndex={121} title="Send to KiCad" {description}>
  {#if projects.kind === "sensor" && sensor?.cadGeometry}
    <Notice level="warning">Imported sensor CAD cannot be written to KiCad yet. Use File › Export as… › DXF.</Notice>
  {:else if projects.kind === "sensor" && sensor}
    <SensorKicadPanel {sensor} />
  {:else}
    <KicadPanel
      {config}
      cadGeometry={projects.cadGeometry}
      drcViolations={drc.violations}
      drcLoading={drc.loading}
      drcError={drc.error}
      drcReady={drc.ready}
      drcLayoutKey={drc.currentLayoutKey}
    />
  {/if}
</ModalDialog>

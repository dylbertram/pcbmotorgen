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
</script>

<ModalDialog bind:open closable size="lg" zIndex={121} title="Send to KiCad"
  description="Connect to an open board, review the placement details, then write the geometry.">
  {#if projects.kind === "sensor" && sensor?.cadGeometry}
    <Notice level="warning">Imported sensor geometry can't be sent to KiCad yet. Use File &gt; Export as… &gt; DXF to export it.</Notice>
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

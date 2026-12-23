<script lang="ts">
  import ModalDialog from "../ui/ModalDialog.svelte";
  import { Dialog } from "bits-ui";
  import { FOCUS_RING } from "../ui/styles";
  import type { DrcController } from "../../drc/drcController.svelte";
  import InterferencePanel from "./InterferencePanel.svelte";

  let { drc }: { drc: DrcController } = $props();
  let label = $derived.by(() => {
    if (drc.loading) return "DRC checking";
    if (drc.error) return "DRC failed";
    if (!drc.ready) return "DRC pending";
    if (drc.violations.length) return `DRC: ${drc.violations.length} violation${drc.violations.length === 1 ? "" : "s"}`;
    return "DRC clear";
  });
  let color = $derived(drc.loading || !drc.ready ? "text-amber-300" : drc.violations.length ? "text-rose-300" : "text-emerald-300");
</script>

<ModalDialog closable zIndex={121} title="Design rule check" description="Clearance and via-pad checks for the current generated layout.">
  {#snippet trigger()}
    <Dialog.Trigger class={["min-h-7 rounded-md px-2 text-[11px] hover:bg-slate-800", FOCUS_RING, color]} aria-label="Design rule check: {label}">
      {label}
    </Dialog.Trigger>
  {/snippet}
  <InterferencePanel violations={drc.violations} loading={drc.loading} error={drc.error} ready={drc.ready} onCheck={() => drc.request()} />
</ModalDialog>

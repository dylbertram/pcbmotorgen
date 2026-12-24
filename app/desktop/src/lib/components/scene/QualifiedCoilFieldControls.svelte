<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import Notice from "../ui/Notice.svelte";
  import SelectSetting from "../ui/SelectSetting.svelte";
  import Button from "../ui/Button.svelte";
  import { errorMessage } from "../../utils/errorMessage";
  import { onDestroy, onMount, untrack } from "svelte";
  import type { CadGeometry } from "../../types";
  import type { VisualizationInput } from "../../types/simulationVisualization";
  import type { DcCapability, DcStudy, DcWindingFieldResult, WindingFieldSampling } from "../../types/dcCoupling";
  import { dcCouplingCapability, startDcWindingField, dcCouplingStatus, cancelDcCoupling } from "../../ipc/dcJobs";
  import { coilJobKey } from "../../simulation/coilJobKey";
  import { extent } from "../../utils/extent";
  import { DcJobController, type DcViewState } from "../../simulation/dcJobController";

  let { input, geometry, active, onResult }: { input: VisualizationInput; geometry: CadGeometry; active: boolean; onResult: (value: DcWindingFieldResult | null) => void } = $props();
  let capability = $state<DcCapability>({ available: false, reason: "Checking qualified finite-copper sources…" });
  let selected = $state("");
  let current = $state(.1);
  let acknowledged = $state(false);
  let view = $state<DcViewState>({ phase: "idle", job: null, error: null });
  let destroyed = false;
  let submitted: { input: VisualizationInput; study: DcStudy; sampling: WindingFieldSampling } | null = null;
  const entry = $derived(capability.qualified_cases?.find(value => value.case_id === selected) ?? null);
  const design = $derived(coilJobKey(input, geometry));
  const busy = $derived(["starting", "running", "cancelling"].includes(view.phase));
  const controller = new DcJobController({
    start: () => { const s = submitted!; return startDcWindingField(s.input.config, s.input.drive, s.input.cadGeometry, s.study, s.sampling); },
    poll: dcCouplingStatus, cancel: cancelDcCoupling,
  }, next => {
    if (destroyed) return;
    view = next;
    onResult(next.phase === "completed" ? next.job?.winding_field ?? null : null);
  });
  $effect.pre(() => {
    void design; void selected;
    untrack(() => { acknowledged = false; });
  });
  $effect.pre(() => {
    void design; void active; void selected; void current; void acknowledged;
    untrack(() => { void controller.invalidate(); });
  });
  $effect(() => {
    if (!active) return;
    let cancelled = false;
    void dcCouplingCapability().then(value => { if (!cancelled) capability = value; })
      .catch(error => { if (!cancelled) capability = { available: false, reason: errorMessage(error) }; });
    return () => { cancelled = true; };
  });
  onMount(() => { const timer = setInterval(() => { void controller.poll(); }, 300); return () => clearInterval(timer); });
  onDestroy(() => { destroyed = true; onResult(null); void controller.invalidate(); });

  async function sample() {
    if (!entry || !acknowledged || !active || busy) return;
    const positions = [...geometry.routing.segments.flatMap(s => [s.start, s.end]), ...geometry.routing.curves.flatMap(c => [c.start, c.mid, c.end])];
    if (!positions.length) return;
    const x = extent(positions.map(p => p.x * .001)), y = extent(positions.map(p => p.y * .001));
    const sampling: WindingFieldSampling = { bounds_m: [[x[0] - .001, x[1] + .001], [y[0] - .001, y[1] + .001],
      [Math.min(...geometry.layer_z_mm) * .001 - .003, Math.max(...geometry.layer_z_mm) * .001 + .003]], counts: [8, 3, 4] };
    const study: DcStudy = { request_id: crypto.randomUUID(), ...$state.snapshot(entry.declaration), current_a: current, pm_offset_x_m: 0, placement_acknowledged: acknowledged };
    submitted = { input: $state.snapshot(input), study, sampling };
    await controller.start(study.request_id);
  }
</script>

<div class="basis-full space-y-2 border-t border-slate-700 pt-2" aria-label="Qualified coil field controls">
  <p class="text-slate-400">Audited DC coil field (with declared return). Exact design match required; excludes magnets and material response.</p>
  {#if !capability.available || capability.winding_field_available === false}
    <Notice level="warning">Coil field unavailable: {capability.reason ?? "Install the qualified winding-field worker on this host."} No magnet or wire substitute is shown.</Notice>
  {:else}
    <SelectSetting label="Audited source" ariaLabel="Audited coil source" stacked value={selected} disabled={busy} placeholder="Choose qualified source…"
      options={(capability.qualified_cases ?? []).map((value) => ({ value: value.case_id, label: value.label }))} onChange={(value) => (selected = value)} />
    <SelectSetting label="DC loop" ariaLabel="Coil DC loop current" value={current} onChange={(value) => (current = value)}
      options={[-.5, -.1, 0, .1, .5].map((value) => ({ value, label: `${value} A` }))} />
    {#if entry}
      <Disclosure title="Placement & return declaration"><pre class="max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{JSON.stringify(entry.declaration, null, 2)}</pre></Disclosure>
      <Checkbox bind:checked={acknowledged} label="Confirm audited placement and finite return for this exact design (geometry is not moved or repaired)." />
    {/if}
    <Disclosure title="Sampling limits">
      <ul class="list-disc space-y-0.5 pl-4">
        <li>Audited DC drive loop only (not independent AC phase excitation).</li>
        <li>96 exterior points, direct finite-cell integration, 180 s / 4 GiB limits.</li>
        <li>New display points are not newly qualified field-refinement results.</li>
      </ul>
    </Disclosure>
    <Button variant="primary" disabled={!entry || !acknowledged || busy || !active} onclick={sample}>Sample coil B-field</Button>
    {#if busy}<Button onclick={() => { void controller.cancel(); }}>Cancel</Button><p role="status" class="text-slate-400">Sampling finite-copper field…</p>{/if}
  {/if}
  {#if view.error}<Notice level="warning" urgent>Coil field unavailable: {view.error}</Notice>{/if}
  {#if view.phase === "cancelled"}<p role="status" class="text-slate-400">Sampling canceled.</p>{/if}
  {#if view.phase === "completed" && view.job?.winding_field}<p class="tabular-nums">{view.job.winding_field.qualified_case.label} · {view.job.winding_field.loop_current_a} A DC loop. {Object.entries(view.job.winding_field.phase_currents_a).map(([net, amps]) => `${net}: ${amps} A`).join(", ")}</p>{/if}
</div>

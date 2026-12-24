<script lang="ts">
  import Checkbox from "../ui/Checkbox.svelte";
  import Notice from "../ui/Notice.svelte";
  import SelectSetting from "../ui/SelectSetting.svelte";
  import Button from "../ui/Button.svelte";
  import { onMount, onDestroy, untrack } from "svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { CadGeometry, LinearMotorConfig, DriveSettings } from "../../types";
  import type { DcApplicability, DcCapability, DcQualifiedCase, DcStudy } from "../../types/dcCoupling";
  import { dcCouplingCapability, inspectDcCoupling, startDcCoupling, startDcPreparation, dcCouplingStatus, cancelDcCoupling } from "../../ipc/dcJobs";
  import { DcJobController, type DcViewState } from "../../simulation/dcJobController";

  let { config, cadGeometry = null, active }: { config: ConfigStore; cadGeometry?: CadGeometry | null; active: boolean } = $props();
  let capability = $state<DcCapability>({ available: false, reason: "Checking the desktop DC worker…" });
  let view = $state<DcViewState>({ phase: "idle", job: null, error: null });
  let declaration = $state("");
  let current = $state(0);
  let offset = $state(0);
  let acknowledged = $state(false);
  let preparationAcknowledged = $state(false);
  let operation = $state<"force" | "preparation">("force");
  let inputError = $state<string | null>(null);
  let applicability = $state<DcApplicability | null>(null);
  let inspecting = $state(false);
  let inspectionEpoch = 0;
  const busy = $derived(["starting", "running", "cancelling"].includes(view.phase));
  const force = $derived(view.phase === "completed" ? view.job?.result?.pm_array_force_n : null);
  const preparationStages = { geometry: "Exact copper and material separation", source: "Fresh 1 V current solve",
    active: "Active winding sections", passive: "Passive and stub sections", return: "Finite return sections",
    independent: "Independent current reference", rt0: "Exact finite-current source export" };
  let destroyed = false;
  let submitted: { config: LinearMotorConfig; drive: DriveSettings; cad: CadGeometry | null; study: DcStudy; operation: "force" | "preparation" } | null = null;
  const controller = new DcJobController({
    start: () => {
      const request = submitted!;
      return request.operation === "preparation" ? startDcPreparation(request.config, request.drive, request.cad, request.study, 14400)
        : startDcCoupling(request.config, request.drive, request.cad, request.study);
    },
    poll: dcCouplingStatus,
    cancel: cancelDcCoupling,
  }, next => { if (!destroyed) view = next; });

  // Every physical input participates in invalidation, including edits outside
  // this panel. Never reuse a force for another design or hidden tab.
  $effect.pre(() => {
    void JSON.stringify(config.toIpc());void JSON.stringify(config.drive);void JSON.stringify(cadGeometry);
    void declaration;void current;void offset;void acknowledged;void active;
    untrack(() => { inputError = null;applicability = null;preparationAcknowledged = false;inspectionEpoch++;inspecting = false;void controller.invalidate(); });
  });
  $effect(() => {
    if (!active) return;
    let cancelled = false;
    void dcCouplingCapability().then(next => { if (!cancelled) capability = next; })
      .catch(error => { if (!cancelled) capability = { available: false, reason: String(error) }; });
    return () => { cancelled = true; };
  });
  onMount(() => {
    const timer = setInterval(() => { void controller.poll(); }, 300);
    return () => clearInterval(timer);
  });
  onDestroy(() => { destroyed = true;inspectionEpoch++;void controller.invalidate(); });

  // Fills only the audited explicit placement/return; acknowledgement stays a
  // separate user action and the worker still checks the rebuilt copper.
  function useDeclaration(entry: DcQualifiedCase) {
    declaration = JSON.stringify(entry.declaration, null, 2);
    acknowledged = false;
  }

  function readStudy(): DcStudy {
    const explicit = JSON.parse(declaration);
    if (!explicit || typeof explicit !== "object" || Array.isArray(explicit)
      || Object.keys(explicit).sort().join(",") !== "material_model,return_geometry"
      || !explicit.material_model || typeof explicit.material_model !== "object" || Array.isArray(explicit.material_model)
      || !explicit.return_geometry || typeof explicit.return_geometry !== "object" || Array.isArray(explicit.return_geometry)) {
      throw new Error("Provide exactly material_model and return_geometry objects. Do not include archived forces or winding snapshots.");
    }
    return { request_id: crypto.randomUUID(), material_model: explicit.material_model,
      return_geometry: explicit.return_geometry, current_a: current, pm_offset_x_m: offset,
      placement_acknowledged: acknowledged };
  }

  async function inspectDesign() {
    inputError = null;applicability = null;
    const epoch = ++inspectionEpoch;
    inspecting = true;
    try {
      await controller.invalidate();
      if (destroyed || epoch !== inspectionEpoch) return;
      const study = readStudy();
      const next = await inspectDcCoupling($state.snapshot(config.toIpc()), $state.snapshot(config.drive), $state.snapshot(cadGeometry), study);
      if (destroyed || epoch !== inspectionEpoch) return;
      if (next.schema !== "finite-dc-applicability-v1" || next.request_id !== study.request_id) {
        throw new Error("The applicability response belongs to a different request. Check this design again.");
      }
      applicability = next;
    } catch (error) {
      if (!destroyed && epoch === inspectionEpoch) inputError = String(error);
    } finally {
      if (!destroyed && epoch === inspectionEpoch) inspecting = false;
    }
  }

  async function calculate(nextOperation: "force" | "preparation" = "force") {
    inputError = null;
    try {
      if (nextOperation === "preparation" && (!preparationAcknowledged || applicability?.state !== "preparation-required")) {
        throw new Error("Check this design and explicitly confirm the separate preparation budget first.");
      }
      operation = nextOperation;
      const study = readStudy();
      submitted = { config: $state.snapshot(config.toIpc()), drive: $state.snapshot(config.drive),
        cad: $state.snapshot(cadGeometry), study, operation: nextOperation };
      await controller.start(study.request_id);
    } catch (error) {
      await controller.invalidate();inputError = String(error);
    }
  }
</script>

<section aria-label="Audited DC force at one pose" class="dc-panel space-y-2.5 text-xs text-slate-300">
  <header class="space-y-0.5">
    <h3 class="font-semibold text-slate-100">Audited DC force (single pose)</h3>
    <p class="max-w-4xl leading-relaxed text-slate-400">
      Material-coupled magnet-array force at one DC current and lateral offset — separate from move estimate; not a travel curve or holding stiffness. Use Force › Thrust vs. position for commuted sweeps (also not holding stiffness).
    </p>
  </header>

  <div class="dc-grid grid gap-4">
    <div class="min-w-0 space-y-2.5">
      {#if capability.available && capability.qualified_cases?.length}
        <div class="space-y-1">
          <p class="text-slate-400">Qualified host designs (active design must match exactly; no approximate matching):</p>
          <ul aria-label="Qualified DC designs" class="space-y-1">
            {#each capability.qualified_cases as entry (entry.case_id)}
              <li class="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-700 px-2 py-1">
                <span class="text-slate-200">{entry.label}</span>
                <Button onclick={() => useDeclaration(entry)} disabled={busy || inspecting}
                 >Use audited placement</Button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      <div class="grid gap-3 sm:grid-cols-2">
        <SelectSetting label="Loop current" options={[-0.5, -0.1, 0, 0.1, 0.5].map((value) => ({ value, label: `${value} A` }))}
          value={current} onChange={(value) => (current = value)} />
        <SelectSetting label="Magnet lateral offset" options={[-0.0001, 0, 0.0001].map((value) => ({ value, label: `${value * 1e6} µm` }))}
          value={offset} onChange={(value) => (offset = value)} />
      </div>
      <label class="block space-y-1">
        <span>Material placement and finite return (JSON, SI)</span>
        <textarea bind:value={declaration} rows="4" spellcheck="false" placeholder={'{"material_model": {...}, "return_geometry": {...}}'}
          class="w-full rounded border border-slate-600 bg-slate-950 p-2 font-mono text-xs text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"></textarea>
      </label>
      <p class="text-[11px] leading-relaxed text-slate-400">Copper is rebuilt from the active design, not this JSON. No auto-clearance fixes or invented return. Source preparation alone does not qualify a force; unlisted designs still need full refinement and magnetic qualification.</p>
      <Checkbox bind:checked={acknowledged} label="I confirm this material placement and finite return (does not change saved design or approve other designs)." />
      <div class="flex flex-wrap items-center gap-3">
        <Button disabled={(!capability.available && !capability.preparation_available) || !acknowledged || !declaration.trim() || busy || inspecting || !active} onclick={inspectDesign}
         >Check this design</Button>
        <Button variant="primary" disabled={!capability.available || !acknowledged || !declaration.trim() || busy || inspecting || !active || (applicability !== null && applicability.state !== "qualified")} onclick={() => calculate()}
         >Calculate static DC force</Button>
        {#if busy}
          <Button onclick={() => { void controller.cancel(); }} disabled={view.phase === "cancelling"}
           >Cancel DC job</Button>
          <p role="status" class="text-slate-400">{view.phase === "cancelling" ? "Stopping worker… No force displayed." : operation === "preparation"
            ? "Preparing current source (may take hours; 14,400 s cap; stays unqualified for force)."
            : "Solving fresh fields (~1–2 min; 360 s cap)."}</p>
          {#if operation === "preparation" && view.job?.preparation_progress}
            <p role="status" class="text-slate-400">Stage: {preparationStages[view.job.preparation_progress.stage]} (hard limit {view.job.preparation_progress.stage_timeout_s} s).</p>
          {/if}
        {/if}
      </div>
    </div>

    <div class="min-w-0 space-y-2.5">
      <Notice level="warning" live={false}>
        Qualified host designs and sampled states only; other designs are rejected, not approximated. Provisional reversible ferrite law. No temperature, hardware rating, reversal cycle, or differential inductance.
      </Notice>
      {#if !capability.available}
        <p role="status" class="text-slate-400">{capability.reason}</p>
      {/if}
      {#if inspecting}
        <p role="status" class="text-slate-400">Checking copper, return, and placement against qualified evidence… No force is calculated.</p>
      {:else if applicability}
        <div aria-label="Active design DC applicability" class="space-y-1 rounded border border-slate-700 p-2">
          <p class="font-medium text-slate-200">{applicability.state === "qualified" ? "Qualified design" : applicability.state === "preparation-required" ? "Preparation required" : "Unsupported request"}</p>
          <p class="text-slate-400">{applicability.reason}</p>
          <p class="text-slate-400">Current source: {applicability.source_status === "qualified-exact-basis" ? "verified for this exact geometry" : "unqualified"}. Force scope: {applicability.force_status === "qualified-sampled-states" ? "sampled current and pose states only" : "unqualified"}.</p>
          {#if applicability.qualified_case}<p class="text-slate-400">{applicability.qualified_case.label}</p>{/if}
        </div>
      {/if}
      {#if applicability?.state === "preparation-required" && view.phase !== "prepared"}
        <div aria-label="Source preparation" class="space-y-2 rounded border border-slate-700 p-2">
          <p class="font-medium text-slate-200">Prepare the active design's current source</p>
          <p class="text-slate-400">Generated straight-trace designs only. Runs CAD, 1 V current, local sections, independent check, and export serially. Takes hours (high uncertainty); capped at 4 h and 13 GiB sampled native memory. Edits, leaving this tab, or cancel stop the job.</p>
          <p class="text-amber-200">Does not run full source refinements or magnetic qualification; cannot register a case or return a force.</p>
          {#if capability.preparation_available}
            <Checkbox bind:checked={preparationAcknowledged} disabled={busy} label="Confirm separate 14,400 s preparation budget (still requires refinement and force qualification)." />
            <Button disabled={!preparationAcknowledged || busy || inspecting || !active || cadGeometry !== null} onclick={() => calculate("preparation")}
             >Prepare current source</Button>
          {:else}<p class="text-slate-400">{capability.preparation_reason ?? "A separately pinned source-preparation worker must be configured on this host."}</p>{/if}
        </div>
      {/if}
      {#if view.phase === "prepared" && view.job?.preparation}
        <div aria-label="Prepared unqualified current source" class="space-y-1 rounded border border-slate-700 p-2">
          <p class="font-medium text-slate-200">Current source prepared. Force remains unqualified.</p>
          <ul class="list-disc pl-4 text-slate-400">{#each view.job.preparation.remaining as remaining (remaining)}<li>{remaining}</li>{/each}</ul>
          <p class="break-all text-slate-400">Evidence: {view.job.evidence_directory}</p>
        </div>
      {/if}
      {#if inputError || view.error}
        <p role="alert" class="break-words text-amber-200">DC coupling unavailable: {inputError ?? view.error}</p>
      {:else if view.phase === "cancelled"}
        <p role="status" class="text-slate-400">DC job canceled. No force displayed.</p>
      {/if}
      {#if force}
        <div class="space-y-1.5 rounded border border-slate-700 p-2.5">
          <dl aria-label="Fresh static DC force results" class="grid grid-cols-2 gap-x-4 gap-y-1">
            {#each ["X", "Y", "Z"] as axis, index (axis)}
              <dt>PM-array force {axis}</dt><dd class="text-right font-mono tabular-nums text-emerald-200">{force[index].toPrecision(6)} N</dd>
            {/each}
          </dl>
          <p class="text-slate-400">Qualified design: {view.job?.result?.qualified_case.label}</p>
          <p class="text-[11px] text-slate-400">Norm gates: 2% refinement, 5% independent agreement, 1e-8 N floor. Componentwise accuracy and interpolation are not qualified.</p>
          <p class="break-all text-[11px] text-slate-400">Request SHA256: {view.job?.request_sha256}</p>
          <p class="break-all text-[11px] text-slate-400">Evidence: {view.job?.evidence_directory}</p>
        </div>
      {/if}
    </div>
  </div>
</section>

<style>
  .dc-panel { container-type: inline-size; }
  .dc-grid { grid-template-columns: minmax(0, 1fr); }
  @container (min-width: 820px) {
    .dc-grid { grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); align-items: start; }
  }
</style>

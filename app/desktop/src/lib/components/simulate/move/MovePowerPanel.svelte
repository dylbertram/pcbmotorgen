<script lang="ts">
  import Checkbox from "../../ui/Checkbox.svelte";
  import HelpTag from "../../ui/HelpTag.svelte";
  import Notice from "../../ui/Notice.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import { onDestroy, untrack } from "svelte";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { PowerRequirementsInput } from "../../../move/powerRequirements";
  import {
    moveTraceCsv, phaseElectricalCsv, forceSweepCsv, powerModelSnapshot,
    powerRequirements, powerRequirementsCsv,
  } from "../../../move/powerRequirements";
  import { MovePowerJob, moveInputKey } from "../../../move/movePowerJob";
  import { buildMoveRequest, defaultMoveForm, designFullTravelMm, moveAnalysisConfig, moveFormFromRequest, moveFormIssues, type MoveFormInput, type MoveDesignDefaults } from "../../../move/moveForm";
  import { summariseMove } from "../../../move/moveSummary";
  import { moveReportHtml, moveReportMarkdown, type MoveReportMeta } from "../../../move/moveReport";
  import { practicalMoveEstimate } from "../../../move/practicalMoveEstimate";
  import { analyzeDrive } from "../../../ipc/physics";
  import { saveTextToFile } from "../../../files";
  import { formatSi } from "../../../format";
  import { errorMessage } from "../../../utils/errorMessage";
  import MoveResultDetails from "./MoveResultDetails.svelte";
  import MoveAdvancedSettings from "./MoveAdvancedSettings.svelte";
  import { version } from "../../../../../package.json";

  let { input, config, designName = "Untitled design", onOpenFieldSettings }: {
    input: PowerRequirementsInput;
    config: ConfigStore;
    designName?: string;
    onOpenFieldSettings?: () => void;
  } = $props();

  const id = $props.id();
  let revision = $state(0);
  const job = new MovePowerJob(() => { revision += 1; });
  onDestroy(() => { attempt++; job.dispose(); });

  function designDefaults(): MoveDesignDefaults {
    return {
      fullTravelMm: designFullTravelMm({ desired_travel_mm: config.desired_travel_mm, active_area_length_mm: config.active_area_length_mm }),
      magnetWidthMm: config.magnet_width_mm,
      massG: config.carriage_mass_kg * 1000,
      frictionN: config.friction_n,
      massSource: config.carriage_mass_source,
    };
  }

  let form = $state<MoveFormInput>(untrack(() => config.power_move
    ? moveFormFromRequest(config.power_move, designDefaults())
    : defaultMoveForm(designDefaults())));
  const design = $derived(designDefaults());
  const issues = $derived(moveFormIssues(form, design));
  let preparing = $state(false);
  let preparingLabel = $state("");
  let attempt = 0;
  let error = $state("");
  let fallbackNote = $state("");
  let saving = $state(false);
  let message = $state("");
  let saveFailure = $state("");
  let exportOpen = $state(false);

  const hasStack = $derived(!!input.config.backplane && (input.config.backplane.layers.length > 0 || input.config.backplane.housing != null));
  let excludeStack = $state(untrack(() => hasStack));

  const status = $derived.by(() => { revision; return job.status; });
  const jobError = $derived.by(() => { revision; return job.error; });
  const result = $derived.by(() => { revision; return job.result; });
  const pending = $derived(status === "pending" || preparing);

  const analysisConfig = $derived(moveAnalysisConfig(input.config, excludeStack));
  const displayName = $derived((designName || "Untitled design").replace(/\.(pmmotor|pmsensor)$/i, ""));
  const matched = $derived.by(() => {
    const r = input.native ? result : null;
    if (!r || !config.power_move) return null;
    const expected = moveInputKey({
      topology: input.topology, config: analysisConfig, drive: input.driveSettings,
      cad_geometry: input.cadGeometry, move_request: config.power_move,
    });
    return moveInputKey(r.inputs) === expected ? r : null;
  });
  const exclusions = $derived.by(() => matched && matched.inputs.config.backplane == null && input.config.backplane != null
    ? ["Backplane and housing are left out of this calculation. They stay in the saved design and receive no power result."]
    : []);
  const summary = $derived(matched ? summariseMove(matched, { exclusions }) : null);
  const reportInput = $derived.by((): PowerRequirementsInput | null => matched ? {
    ...input, config: matched.inputs.config, drive: matched.result.drive,
    sweep: exclusions.length ? null : input.sweep,
    moveRequest: matched.inputs.move_request, moveResult: matched,
  } : null);
  const canCalculate = $derived(input.native && input.topology === "linear" && issues.length === 0 && (!hasStack || excludeStack) && !pending);
  const savedCustomLoss = $derived(!!config.power_move?.loss_model && config.power_move.loss_model.basis !== "engineering_estimate");

  // The winding lookup runs before the cancellable move job. Both stages
  // must belong to the same draft, driver and geometry.
  const draftKey = $derived(JSON.stringify([form, design, input.config, input.driveSettings,
    input.cadGeometry, input.topology, input.native, excludeStack]));
  let editFingerprint = untrack(() => draftKey);
  let savedFingerprint = untrack(() => JSON.stringify(config.power_move ?? null));
  $effect(() => {
    const saved = JSON.stringify(config.power_move ?? null);
    if (saved === savedFingerprint && draftKey === editFingerprint) return;
    if (saved !== savedFingerprint) {
      savedFingerprint = saved;
      form = config.power_move ? moveFormFromRequest(config.power_move, designDefaults()) : defaultMoveForm(designDefaults());
    }
    editFingerprint = draftKey;
    attempt++;
    preparing = false;
    preparingLabel = "";
    job.setInputs(null);
    error = "";
    fallbackNote = "";
    message = "";
    saveFailure = "";
  });

  async function calculate(): Promise<void> {
    if (!canCalculate) return;
    error = "";
    fallbackNote = "";
    message = "";
    const generation = ++attempt;
    job.setInputs(null);
    preparing = true;
    preparingLabel = "Reading winding…";
    try {
      const request = buildMoveRequest(form, { design });
      const cfg = analysisConfig;
      const analysis = await analyzeDrive(cfg, input.driveSettings, null, input.cadGeometry);
      if (generation !== attempt) return;
      preparingLabel = "Building estimate…";
      try {
        request.loss_model = practicalMoveEstimate(cfg, input.driveSettings, analysis);
      } catch (estimateError) {
        // Keep the usable motor and FET-conduction result, but never present
        // it as a complete total.
        request.loss_model = null;
        fallbackNote = errorMessage(estimateError);
      }
      config.power_move = request;
      savedFingerprint = JSON.stringify(config.power_move);
      const inputs = {
        topology: input.topology, config: cfg, drive: $state.snapshot(input.driveSettings),
        cad_geometry: input.cadGeometry, move_request: request,
      };
      job.setInputs(inputs);
      if (generation !== attempt) return;
      await job.run();
    } catch (e) {
      if (generation === attempt) error = errorMessage(e);
    } finally {
      if (generation === attempt) {
        preparing = false;
        preparingLabel = "";
      }
    }
  }

  /** Cancels the winding preparation as well as a running move calculation. */
  function cancelCalculation(): void {
    attempt += 1;
    preparing = false;
    preparingLabel = "";
    job.cancel();
  }

  function reportMeta(r: NonNullable<typeof matched>): MoveReportMeta {
    const c = r.inputs.config, s = r.inputs.drive;
    return {
      designName: c.name?.trim() || displayName,
      geometrySource: r.inputs.cad_geometry
        ? `Imported copper from ${r.inputs.cad_geometry.source_file_name}`
        : `Generated ${c.routing_pattern} routing, ${c.num_layers} copper layers`,
      appVersion: version,
      inputSha256: r.input_sha256,
      driverName: s.driver.name,
      supplyVoltageV: c.supply_voltage_v,
      pwmHz: s.pwm_hz,
      windingTempC: s.winding_temp_c,
      modelVersion: r.result.demand.model_version,
      generatedAt: new Date().toISOString(),
      request: r.inputs.move_request,
    };
  }

  function slug(): string {
    const name = matched?.inputs.config.name?.trim() || displayName;
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "design";
  }

  async function save(kind: "html" | "md" | "trace" | "electrical" | "force" | "model" | "requirements"): Promise<void> {
    const r = matched, ri = reportInput, s = summary;
    if (!r || !ri || !s || saving) return;
    const content = kind === "html" ? moveReportHtml(s, reportMeta(r))
      : kind === "md" ? moveReportMarkdown(s, reportMeta(r))
      : kind === "trace" ? moveTraceCsv(ri)
      : kind === "electrical" ? phaseElectricalCsv(r.result.drive)
      : kind === "force" ? (ri.sweep ? forceSweepCsv(ri.sweep) : null)
      : kind === "model" ? powerModelSnapshot(ri)
      : powerRequirementsCsv(powerRequirements(ri));
    if (content === null) return;
    const extension = kind === "html" ? "html" : kind === "md" ? "md" : kind === "model" ? "json" : "csv";
    const filename = kind === "html" || kind === "md"
      ? `${slug()}-move-report.${extension}`
      : `${slug()}-move-${kind}.${extension}`;
    saving = true;
    saveFailure = "";
    message = "";
    try {
      const path = await saveTextToFile(content, filename, [extension]);
      if (path) message = `Saved ${path}`;
    } catch (e) {
      saveFailure = `Could not save: ${errorMessage(e)}`;
    } finally {
      saving = false;
    }
  }

</script>

<section class="min-w-0 space-y-2.5" aria-label="Move and power">
  {#if !input.native}
    <Notice level="warning">Demo mode: move power requires the desktop app. Browser results are unavailable.</Notice>
  {/if}
  {#if input.topology !== "linear"}
    <Notice level="warning">Linear tracks only; rotary motion is not supported.</Notice>
  {/if}

  <div class="space-y-2.5">
    <div class="flex flex-wrap items-end gap-3">
      <div class="w-28 space-y-1">
        <div class="flex items-center justify-between text-xs text-slate-300"><label for="{id}-from">From</label>
          <Button variant="link" aria-label="Set move start to minimum" onclick={() => { form.fromMm = 0; }}>min</Button></div>
        <TextField id="{id}-from" type="number" mono unit="mm" min="0" step="0.1" aria-label="Move start in millimeters" bind:value={form.fromMm} />
      </div>
      <div class="w-28 space-y-1">
        <div class="flex items-center justify-between text-xs text-slate-300"><label for="{id}-to">To</label>
          <Button variant="link" aria-label="Set move end to maximum" onclick={() => { form.toMm = Number(design.fullTravelMm.toFixed(6)); }}>max</Button></div>
        <TextField id="{id}-to" type="number" mono unit="mm" min="0" step="0.1" aria-label="Move end in millimeters" bind:value={form.toMm} />
      </div>
      <div class="w-28 space-y-1">
        <label for="{id}-time" class="block text-xs text-slate-300">Travel time</label>
        <TextField id="{id}-time" type="number" mono unit="s" min="0.001" step="0.01" aria-label="Move duration in seconds" bind:value={form.durationS} />
      </div>
      <div class="flex flex-wrap items-center gap-2 pb-0.5">
        <Button variant="primary" disabled={!canCalculate} onclick={calculate}>
          {pending ? (preparingLabel || "Calculating…") : "Calculate power"}
        </Button>
        {#if pending}<Button onclick={cancelCalculation}>Cancel</Button>{/if}
        <HelpTag label="About move and power"
          tip="Peak and average power, energy, and supply current from active copper. Defaults to the design load and zero start/end speeds." />
        <span class="text-xs text-slate-400">Saves move settings.</span>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
      {#if form.loadMode === "design"}
        <span>{design.massG.toFixed(2)} g {config.carriage_mass_source === "assembly" ? "full moving assembly" : "magnets only"} · {design.frictionN.toFixed(3)} N sliding friction</span>
        <Button variant="link" onclick={() => { form.massG = design.massG; form.frictionN = design.frictionN; form.loadMode = "custom"; }}>Edit load</Button>
      {:else}
        <label class="flex items-center gap-1.5">Mass
          <TextField class="w-24" type="number" mono unit="g" min="0.001" step="0.1" aria-label="Move moving mass in grams" bind:value={form.massG} /></label>
        <label class="flex items-center gap-1.5">Friction
          <TextField class="w-24" type="number" mono unit="N" min="0" step="0.005" aria-label="Move friction in newtons" bind:value={form.frictionN} /></label>
        <Button variant="link" onclick={() => { form.loadMode = "design"; form.massG = design.massG; form.frictionN = design.frictionN; }}>Use design load</Button>
      {/if}
      <span class="text-slate-500">·</span>
      <span>{formatSi(input.config.supply_voltage_v, "V")} · {input.driveSettings.driver.name} · {formatSi(input.driveSettings.pwm_hz, "Hz")} PWM</span>
    </div>

    {#if hasStack}
      <Notice level="warning" live={false}>
        <p>Backplane and housing dynamic losses are not modeled in move power.</p>
        <Checkbox bind:checked={excludeStack} label="Exclude backplane and housing for this run (saved design unchanged; noted in report)" />
        {#if !excludeStack}<p>Check above to run; otherwise Calculate stays disabled because material effects are omitted.</p>{/if}
      </Notice>
    {/if}

    {#if savedCustomLoss}
      <Notice level="warning" live={false}>
        This move has a saved custom loss declaration. Calculate will overwrite it; export data first to keep it.
      </Notice>
    {/if}

    {#if issues.length}
      <ul class="space-y-0.5 text-xs text-amber-300" aria-live="polite">
        {#each issues as issue (issue)}<li>{issue}</li>{/each}
      </ul>
    {/if}
    {#if error}<p class="text-xs text-rose-300" role="alert">{error}</p>{/if}
    {#if jobError}<p class="text-xs text-rose-300" role="alert">{jobError}</p>{/if}
    {#if fallbackNote}<p class="text-xs text-amber-300">Partial estimate only (motor and FET conduction). {fallbackNote}</p>{/if}

    <MoveAdvancedSettings bind:form {onOpenFieldSettings} />
  </div>

  {#if summary && matched}
    <section class="space-y-3 border-t border-slate-700 pt-3" aria-label="Move power results">
      <MoveResultDetails {summary} result={matched}>
        {#snippet actions()}
          {#if summary.hasCompleteModel === false}<span class="text-xs text-amber-300">Partial estimate: omits unknown losses.</span>{/if}
          <Button variant="primary" disabled={saving} onclick={() => save("html")}>Save report</Button>
          <Button aria-expanded={exportOpen} onclick={() => (exportOpen = !exportOpen)}>Export data</Button>
        {/snippet}
        {#snippet afterHeader()}
          {#if exportOpen}
            <div class="flex flex-wrap gap-2 rounded border border-slate-700 bg-slate-800/40 p-2">
              {#each [
                ["md", "Report (Markdown)"], ["trace", "Move time series CSV"], ["electrical", "Winding electrical CSV"],
                ["force", "Force sweep CSV"], ["model", "Reproducibility JSON"], ["requirements", "Requirements CSV"],
              ] as const as [kind, label] (kind)}
                <Button disabled={saving || (kind === "force" && !reportInput?.sweep)} onclick={() => save(kind)}>{label}</Button>
              {/each}
            </div>
          {/if}
          {#if message}<p class="break-all text-xs text-emerald-300" role="status">{message}</p>{/if}
          {#if saveFailure}<p class="text-xs text-rose-300" role="alert">{saveFailure}</p>{/if}
        {/snippet}
      </MoveResultDetails>
    </section>
  {:else if pending}
    <p class="text-xs text-slate-400" role="status">Calculating… Cancel takes effect at the next solver checkpoint.</p>
  {:else if status === "cancelled"}
    <p class="text-xs text-slate-400">Calculation canceled.</p>
  {/if}
</section>

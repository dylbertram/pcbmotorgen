<script lang="ts">
  import Field from "./lib/components/ui/Field.svelte";
  import Notice from "./lib/components/ui/Notice.svelte";
  import SelectSetting from "./lib/components/ui/SelectSetting.svelte";
  import TextField from "./lib/components/ui/TextField.svelte";
  import Button from "./lib/components/ui/Button.svelte";
  import { onMount } from "svelte";
  import { calculateDriver, emptyDriverInput, type DriverCalculatorInput, type DriverCalculatorSnapshot } from "./lib/driver/driverCalculator";
  import { calculatorSeed, listenDriverImport, requestDriverImport } from "./lib/driver/driverCalculatorWindow";
  import DriverSelector from "./lib/components/simulate/DriverSelector.svelte";
  import { ConfigStore } from "./lib/stores/config.svelte";
  import { errorMessage } from "./lib/utils/errorMessage";
  import { buildDriverExport, driverExportHtml } from "./lib/driver/driverCalculatorExport";
  import { saveTextToFile } from "./lib/files";
  const config = new ConfigStore();
  let input = $state<DriverCalculatorInput>(emptyDriverInput());
  let source = $state<DriverCalculatorSnapshot | null>(null);
  let error = $state<string | null>(null);
  let importing = $state(false);
  let ready = $state(false);
  let exporting = $state(false);
  let exportStatus = $state<string | null>(null);
  let activeRequest: string | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const calculatorInput = $derived({ ...input, driver: config.drive.driver });
  const result = $derived(calculateDriver(calculatorInput));
  const edited = $derived(source !== null && JSON.stringify(calculatorInput) !== JSON.stringify(source.input));
  const fields = [
    { key: "resistanceOhm", label: "Hot phase resistance", unit: "Ω", scale: 1 },
    { key: "inductanceH", label: "Synchronous winding inductance", unit: "µH", scale: 1e6 },
    { key: "seriesInductanceH", label: "External series inductance per phase", unit: "µH", scale: 1e6 },
    { key: "currentA", label: "Phase-current amplitude", unit: "A", scale: 1 },
    { key: "busV", label: "Bus voltage", unit: "V", scale: 1 },
    { key: "pwmHz", label: "PWM frequency", unit: "kHz", scale: 1e-3 },
    { key: "speedMS", label: "Target speed", unit: "m/s", scale: 1 },
    { key: "headroom", label: "Usable bus share", unit: "%", scale: 100 },
    { key: "rippleFraction", label: "Ripple limit relative to phase current", unit: "%", scale: 100 },
    { key: "forceConstant", label: "Force constant, optional", unit: "N/A", scale: 1 },
    { key: "backEmfConstant", label: "Phase-peak back-EMF constant, optional", unit: "V·s/m", scale: 1 },
    { key: "electricalPeriodM", label: "Electrical period, optional", unit: "mm", scale: 1000 },
    { key: "ampacityA", label: "Trace ampacity, optional", unit: "A", scale: 1 },
  ] as const;
  const CONNECTIONS = [{ value: "star", label: "Star / wye" }, { value: "delta", label: "Delta, unsupported" }] as const;
  let editing = $state<string | null>(null);
  /** Imported values are rounded for reading, and shown in full while being edited. */
  function shown(field: (typeof fields)[number]): number | "" {
    const value = input[field.key];
    return value == null ? "" : Number((value * field.scale).toPrecision(editing === field.key ? 12 : 5));
  }
  const format = (value: number | null | undefined, unit: string) => value == null ? "Not evaluated" : `${Number(value.toPrecision(4))} ${unit}`;
  function apply(snapshot: DriverCalculatorSnapshot): void {
    source = structuredClone(snapshot);
    input = structuredClone(snapshot.input);
    config.drive = { ...config.drive, driver: { ...snapshot.input.driver } };
    error = null;
  }
  async function exportResults(extension: "html" | "json"): Promise<void> {
    exporting = true; error = null; exportStatus = null;
    try {
      const data = buildDriverExport($state.snapshot(calculatorInput), $state.snapshot(source));
      const content = extension === "html" ? driverExportHtml(data) : JSON.stringify(data, null, 2);
      const path = await saveTextToFile(content, `driver-calculation.${extension}`, [extension]);
      if (path) exportStatus = `Saved ${path}`;
    } catch (e) { error = `Could not export driver results: ${errorMessage(e)}`; }
    finally { exporting = false; }
  }
  async function importMotor(): Promise<void> {
    importing = true; error = null;
    const requestId = crypto.randomUUID();
    activeRequest = requestId;
    clearTimeout(timeout);
    timeout = setTimeout(() => { activeRequest = null; importing = false; error = "The motor window did not respond. Existing calculator inputs are unchanged."; }, 8000);
    try { await requestDriverImport(requestId); }
    catch (e) { if (activeRequest !== requestId) return; activeRequest = null; clearTimeout(timeout); importing = false; error = errorMessage(e); }
  }
  onMount(() => {
    document.title = "Driver calculator";
    const unlisten = listenDriverImport(response => {
      if (response.requestId !== activeRequest) return;
      activeRequest = null;
      clearTimeout(timeout); importing = false;
      if (response.snapshot) apply(response.snapshot);
      else error = response.error;
    });
    void calculatorSeed().then(snapshot => { if (snapshot) apply(snapshot); }).catch(e => error = String(e)).finally(() => ready = true);
    return () => { activeRequest = null; clearTimeout(timeout); void unlisten.then(fn => fn()); };
  });
</script>

<!-- The scroll container must be focusable for keyboard scrolling in WebKit. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<main class="h-dvh overflow-y-auto overscroll-contain bg-slate-900 p-5 text-slate-100 sm:p-8 lg:flex lg:flex-col lg:overflow-hidden" aria-label="Driver calculator" tabindex="0">
  <header class="mb-6 flex shrink-0 flex-wrap items-start justify-between gap-4 border-b border-slate-700 pb-5">
    <div class="max-w-2xl space-y-2">
      <h1 class="text-xl font-semibold">Driver calculator</h1>
      <p class="text-xs leading-relaxed text-slate-400">Compare a driver with a balanced three-phase star winding. These inputs are independent. Editing them does not change a motor file, and motor edits do not update this window.</p>
      <p class="text-xs text-slate-400">{source ? `Snapshot from ${source.source} · ${new Date(source.capturedAt).toLocaleString()}${edited ? ' · edited in calculator' : ''}` : "Enter winding values manually, or import the active motor's current winding analysis."}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button disabled={importing || exporting || !ready} onclick={() => void importMotor()}>{importing ? "Importing…" : "Import active motor"}</Button>
      <Button disabled={exporting || importing || !ready} onclick={() => void exportResults("html")}>Save report</Button>
      <Button disabled={exporting || importing || !ready} onclick={() => void exportResults("json")}>Export JSON</Button>
    </div>
  </header>
  {#if error}<Notice level="error" class="mb-5">{error}</Notice>{/if}
  {#if exportStatus}<p role="status" class="mb-3 text-xs text-emerald-300">{exportStatus}</p>{/if}
  {#if source}{#each source.notes as note (note)}<p class="mb-3 text-xs text-amber-300">{note}</p>{/each}{/if}
  <div class="grid min-w-0 gap-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
    <!-- Independently focusable panes support keyboard scrolling in WebKit. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section aria-label="Calculator input pane" tabindex="0" class="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
    <fieldset disabled={!ready} aria-label="Calculator inputs" class="min-w-0 space-y-5">
      <DriverSelector {config} />
      <SelectSetting label="Winding connection" ariaLabel="Calculator winding connection" wide value={input.connection}
        options={CONNECTIONS} onChange={(value) => (input.connection = value)} />
      {#if input.phaseCount !== 3}<p role="alert" class="text-xs text-amber-300">Imported {input.phaseCount} phases. This three-phase calculator cannot evaluate that source.</p>{/if}
      <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-1">
        {#each fields as field (field.key)}
          <Field label={field.label} for={`calculator-${field.key}`}>
            <TextField id={`calculator-${field.key}`} type="number" mono unit={field.unit} aria-label={`${field.label} (${field.unit})`} min="0" step="any"
              value={shown(field)} onfocus={() => (editing = field.key)} onblur={() => (editing = null)}
              oninput={event => { const v = event.currentTarget.valueAsNumber; input[field.key] = Number.isFinite(v) ? v / field.scale : null; }} />
          </Field>
        {/each}
      </div>
      <p class="text-xs leading-relaxed text-slate-400">Enter a measured phase-to-neutral peak Ke to override the estimate from force constant. For a sinusoidal line-to-line RMS measurement, Ke = √(2/3) × measured volts / speed in m/s. Leave blank to use ⅔ × Kf.</p>
    </fieldset>
    </section>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section aria-label="Driver suitability checks" tabindex="0" class="min-w-0 space-y-5 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
      <h2 class="text-base font-semibold">Suitability at this operating point</h2>
      {#if result.errors.length}
        <div role="status" class="space-y-2 rounded border border-amber-500/40 p-4 text-xs text-amber-300">{#each result.errors as message (message)}<p>{message}</p>{/each}</div>
      {:else}
        <dl class="grid grid-cols-2 gap-4 rounded border border-slate-700 bg-slate-800/40 p-4 text-xs">
          <div><dt class="text-slate-400">Hot phase resistance</dt><dd class="mt-1 font-mono text-slate-200">{format(input.resistanceOhm, "Ω")}</dd></div>
          <div><dt class="text-slate-400">Synchronous winding inductance</dt><dd class="mt-1 font-mono text-slate-200">{format(input.inductanceH! * 1e6, "µH")}</dd></div>
          <div><dt class="text-slate-400">Effective phase inductance</dt><dd class="mt-1 font-mono text-emerald-300">{format(result.effectiveH! * 1e6, "µH")}</dd></div>
          <div><dt class="text-slate-400">Winding copper loss, before ripple</dt><dd class="mt-1 font-mono text-slate-200">{format(result.copperW, "W")}</dd></div>
          <div><dt class="text-slate-400">Minimum PWM for ripple limit</dt><dd class="mt-1 font-mono text-slate-200">{format(result.minPwmHz! / 1000, "kHz")}</dd></div>
          <div><dt class="text-slate-400">Additional inductance needed per phase</dt><dd class="mt-1 font-mono text-slate-200">{format(result.addedInductanceH! * 1e6, "µH")}</dd></div>
          <div><dt class="text-slate-400">Ideal thrust at phase-current amplitude</dt><dd class="mt-1 font-mono text-slate-200">{format(result.forceN, "N")}</dd></div>
        </dl>
        <section aria-label="Back-EMF assessment" class="space-y-3 rounded border border-slate-700 bg-slate-800/40 p-4 text-xs">
          <h3 class="font-semibold text-slate-200">Back-EMF at target speed</h3>
          <p class="text-slate-400">Ke source: {result.backEmfSource === "entered" ? "entered phase-peak constant" : result.backEmfSource === "force constant" ? "estimated from force constant, Ke = ⅔ × Kf" : "not available. Enter Ke or a force constant."}</p>
          <dl class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><dt class="text-slate-400">Phase-peak Ke</dt><dd class="mt-1 font-mono">{format(result.backEmfConstant, "V·s/m")}</dd></div>
            <div><dt class="text-slate-400">Usable line-to-line voltage</dt><dd class="mt-1 font-mono">{format(result.availableV, "V")}</dd></div>
            <div><dt class="text-slate-400">Phase back-EMF amplitude at target speed</dt><dd class="mt-1 font-mono">{format(result.phaseBackEmfV, "V")}</dd></div>
            <div><dt class="text-slate-400">Line-to-line back-EMF amplitude</dt><dd class="mt-1 font-mono">{format(result.lineBackEmfV, "V")}</dd></div>
            <div><dt class="text-slate-400">Line-to-line back-EMF RMS</dt><dd class="mt-1 font-mono">{format(result.lineBackEmfRmsV, "V")}</dd></div>
            <div><dt class="text-slate-400">Voltage margin after back-EMF only</dt><dd class={["mt-1 font-mono", (result.backEmfMarginV ?? 0) < 0 && "text-rose-300"]}>{format(result.backEmfMarginV, "V")}</dd></div>
            <div><dt class="text-slate-400">Voltage margin at target current and speed</dt><dd class={["mt-1 font-mono", (result.voltageMarginV ?? 0) < 0 && "text-rose-300"]}>{format(result.voltageMarginV, "V")}</dd></div>
            <div><dt class="text-slate-400">Back-EMF-only speed ceiling</dt><dd class="mt-1 font-mono">{format(result.backEmfSpeedLimitMS, "m/s")}</dd></div>
            <div><dt class="text-slate-400">Voltage-limited speed at target current</dt><dd class="mt-1 font-mono">{format(result.maxSpeedMS, "m/s")}</dd></div>
          </dl>
          <p class="leading-relaxed text-slate-400">A negative margin exceeds usable voltage. The back-EMF-only ceiling excludes winding and driver drops; the loaded limit includes resistance and inductance. A zero loaded limit means no positive speed is available at the target current. Neither limit is a mechanical speed rating or a regeneration safety limit.</p>
        </section>
        <div class="overflow-x-auto rounded border border-slate-700">
          <table class="w-full text-left text-xs" aria-label="Driver checks">
            <thead class="bg-slate-800 text-slate-400"><tr><th class="p-3 font-normal">Check</th><th class="p-3 font-normal">Demand</th><th class="p-3 font-normal">Limit</th><th class="p-3 font-normal">Result</th></tr></thead>
            <tbody>{#each result.checks as check (check.label)}<tr class="border-t border-slate-700"><th scope="row" class="p-3 font-normal text-slate-300">{check.label}</th><td class="whitespace-nowrap p-3 font-mono">{format(check.value, check.unit)}</td><td class="whitespace-nowrap p-3 font-mono">{format(check.limit, check.unit)}</td><td class="p-3 {check.status === 'pass' ? 'text-emerald-300' : check.status === 'fail' ? 'text-rose-300' : 'text-slate-400'}">{check.status === "pass" ? "Pass" : check.status === "fail" ? "Fail" : "Not evaluated"}</td></tr>{/each}</tbody>
          </table>
        </div>
      {/if}
      <aside class="space-y-2 border-t border-slate-700 pt-4 text-xs leading-relaxed text-slate-400" aria-label="Calculator model limits">
        <h3 class="font-semibold text-slate-300">Screening model, not hardware qualification</h3>
        <p>Constant hot resistance and synchronous inductance. Balanced sinusoidal phase-current amplitude, with a 50%-duty RL PWM ripple estimate. The RMS check approximates ripple as triangular. Ke or force constant, plus electrical period, enable the loaded at-speed voltage and speed-limit checks.</p>
        <p>Ideal thrust is force constant × phase-current amplitude, before drag. Phase back-EMF amplitude is Ke × speed; line-to-line amplitude is √3 times that. Missing constants are not evaluated. Entering Ke does not infer a force constant.</p>
        <p>Back-driving or braking may charge the DC bus even when these checks pass. Check the driver's absolute maximum voltage, bus clamp, braking circuit and the supply's ability to absorb energy separately. A higher supply rating alone does not establish safe regeneration.</p>
        <p>Supply-current demand, regeneration, switching losses, inductor DCR/core losses, frequency-dependent material effects and temperatures are not calculated. Trace ampacity is an entered limit at its original assumptions, not a new thermal solve. Check datasheet limits and verify the design on hardware.</p>
      </aside>
    </section>
  </div>
</main>

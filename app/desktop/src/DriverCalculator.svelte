<script lang="ts">
  import Disclosure from "./lib/components/ui/Disclosure.svelte";
  import Field from "./lib/components/ui/Field.svelte";
  import Notice from "./lib/components/ui/Notice.svelte";
  import PanelSection from "./lib/components/ui/PanelSection.svelte";
  import SelectSetting from "./lib/components/ui/SelectSetting.svelte";
  import Stat from "./lib/components/ui/Stat.svelte";
  import StatGrid from "./lib/components/ui/StatGrid.svelte";
  import TextField from "./lib/components/ui/TextField.svelte";
  import Button from "./lib/components/ui/Button.svelte";
  import { onMount } from "svelte";
  import { calculateDriver, emptyDriverInput, type CalculatorCheck, type DriverCalculatorInput, type DriverCalculatorSnapshot } from "./lib/driver/driverCalculator";
  import { calculatorSeed, listenDriverImport, requestDriverImport } from "./lib/driver/driverCalculatorWindow";
  import DriverSelector from "./lib/components/simulate/DriverSelector.svelte";
  import { ConfigStore } from "./lib/stores/config.svelte";
  import { errorMessage } from "./lib/utils/errorMessage";
  import { buildDriverExport, driverExportHtml } from "./lib/driver/driverCalculatorExport";
  import { saveTextToFile } from "./lib/files";

  interface FieldDef {
    key: "resistanceOhm" | "inductanceH" | "seriesInductanceH" | "currentA" | "busV" | "pwmHz" | "speedMS" | "headroom" | "rippleFraction" | "forceConstant" | "backEmfConstant" | "electricalPeriodM" | "ampacityA";
    label: string;
    unit: string;
    scale: number;
    help?: string;
    equation?: string;
  }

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

  const OPERATING_FIELDS: readonly FieldDef[] = [
    { key: "resistanceOhm", label: "Hot phase resistance", unit: "Ω", scale: 1 },
    { key: "inductanceH", label: "Winding inductance", unit: "µH", scale: 1e6, help: "Synchronous per-phase winding inductance." },
    { key: "seriesInductanceH", label: "Series inductance", unit: "µH", scale: 1e6, help: "External inductor per phase at the driver output." },
    { key: "currentA", label: "Phase current (peak)", unit: "A", scale: 1 },
    { key: "busV", label: "Bus voltage", unit: "V", scale: 1 },
    { key: "pwmHz", label: "PWM frequency", unit: "kHz", scale: 1e-3 },
    { key: "speedMS", label: "Target speed", unit: "m/s", scale: 1 },
    { key: "headroom", label: "Usable bus share", unit: "%", scale: 100 },
    { key: "rippleFraction", label: "Ripple limit", unit: "%", scale: 100, help: "Max peak-to-peak PWM ripple as a share of phase peak current." },
  ];
  const OPTIONAL_FIELDS: readonly FieldDef[] = [
    { key: "forceConstant", label: "Force constant (Kf)", unit: "N/A", scale: 1 },
    { key: "backEmfConstant", label: "Back-EMF constant (Ke)", unit: "V·s/m", scale: 1,
      help: "Measured phase-to-neutral peak Ke. Leave blank to estimate ⅔ × Kf. From sinusoidal line-to-line RMS:",
      equation: String.raw`K_e = \sqrt{\tfrac{2}{3}}\,\frac{V_{\text{LL,rms}}}{v}` },
    { key: "electricalPeriodM", label: "Electrical period", unit: "mm", scale: 1000 },
    { key: "ampacityA", label: "Trace ampacity", unit: "A", scale: 1 },
  ];
  const CONNECTIONS = [{ value: "star", label: "Star (wye)" }, { value: "delta", label: "Delta (unsupported)" }] as const;

  let editing = $state<string | null>(null);
  /** Imported values are rounded for reading, and shown in full while being edited. */
  function shown(field: FieldDef): number | "" {
    const value = input[field.key];
    return value == null ? "" : Number((value * field.scale).toPrecision(editing === field.key ? 12 : 5));
  }
  const format = (value: number | null | undefined, unit: string) => value == null ? "Not evaluated" : `${Number(value.toPrecision(4))} ${unit}`;
  function formatCheckDemand(check: CalculatorCheck): string {
    if (check.label === "PWM frequency" && check.value != null) return format(check.value / 1000, "kHz");
    return format(check.value, check.unit);
  }
  function formatCheckLimit(check: CalculatorCheck): string {
    if (check.label === "Driver supply range") return `${calculatorInput.driver.min_supply_v}–${calculatorInput.driver.max_supply_v} V`;
    if (check.label === "PWM frequency" && check.limit != null) return format(check.limit / 1000, "kHz");
    return format(check.limit, check.unit);
  }
  const passCount = $derived(result.checks.filter((c) => c.status === "pass").length);
  const failCount = $derived(result.checks.filter((c) => c.status === "fail").length);
  const unknownCount = $derived(result.checks.filter((c) => c.status === "unknown").length);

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
    timeout = setTimeout(() => { activeRequest = null; importing = false; error = "Motor window did not respond. Current inputs were kept."; }, 8000);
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
<main class="h-dvh overflow-y-auto overscroll-contain bg-slate-900 p-4 text-slate-100 sm:p-6 lg:flex lg:flex-col lg:overflow-hidden" aria-label="Driver calculator" tabindex="0">
  <header class="mb-4 flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-slate-700 pb-3">
    <div class="max-w-2xl space-y-1">
      <h1 class="text-lg font-semibold">Driver calculator</h1>
      <p class="text-xs leading-relaxed text-slate-400">Check a driver against a balanced 3-phase star winding. Edits here do not change your motor file, and motor edits do not update this window.</p>
      <p class="text-[11px] text-slate-400">{source ? `Snapshot: ${source.source} · ${new Date(source.capturedAt).toLocaleString()}${edited ? " · edited" : ""}` : "Enter winding values below, or import the active motor."}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button disabled={importing || exporting || !ready} onclick={() => void importMotor()}>{importing ? "Importing…" : "Import active motor"}</Button>
      <Button disabled={exporting || importing || !ready} onclick={() => void exportResults("html")}>Save report</Button>
      <Button disabled={exporting || importing || !ready} onclick={() => void exportResults("json")}>Export JSON</Button>
    </div>
  </header>
  {#if error}<Notice level="error" class="mb-3">{error}</Notice>{/if}
  {#if exportStatus}<p role="status" class="mb-3 text-xs text-emerald-300">{exportStatus}</p>{/if}
  <div class="grid min-w-0 gap-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(280px,350px)_minmax(0,1fr)]">
    <!-- Independently focusable panes support keyboard scrolling in WebKit. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section aria-label="Calculator input pane" tabindex="0" class="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
      <fieldset disabled={!ready} aria-label="Calculator inputs" class="min-w-0 space-y-4">
        <PanelSection title="Driver & wiring">
          <DriverSelector {config} />
          <SelectSetting label="Winding connection" ariaLabel="Calculator winding connection" wide value={input.connection}
            options={CONNECTIONS} onChange={(value) => (input.connection = value)} />
          {#if input.phaseCount !== 3}
            <p role="alert" class="text-xs text-amber-300">Imported {input.phaseCount} phases. Only 3-phase star windings can be evaluated.</p>
          {/if}
        </PanelSection>
        <PanelSection title="Winding & operating point">
          <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-1">
            {#each OPERATING_FIELDS as field (field.key)}
              <Field label={field.label} for={`calculator-${field.key}`} help={field.help} equation={field.equation}>
                <TextField id={`calculator-${field.key}`} type="number" mono unit={field.unit} aria-label={`${field.label} (${field.unit})`} min="0" step="any"
                  value={shown(field)} onfocus={() => (editing = field.key)} onblur={() => (editing = null)}
                  oninput={event => { const v = event.currentTarget.valueAsNumber; input[field.key] = Number.isFinite(v) ? v / field.scale : null; }} />
              </Field>
            {/each}
          </div>
        </PanelSection>
        <PanelSection title="Optional constants">
          <div class="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-1">
            {#each OPTIONAL_FIELDS as field (field.key)}
              <Field label={field.label} for={`calculator-${field.key}`} help={field.help} equation={field.equation}>
                <TextField id={`calculator-${field.key}`} type="number" mono unit={field.unit} aria-label={`${field.label} (${field.unit})`} min="0" step="any"
                  value={shown(field)} onfocus={() => (editing = field.key)} onblur={() => (editing = null)}
                  oninput={event => { const v = event.currentTarget.valueAsNumber; input[field.key] = Number.isFinite(v) ? v / field.scale : null; }} />
              </Field>
            {/each}
          </div>
        </PanelSection>
      </fieldset>
    </section>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section aria-label="Driver suitability checks" tabindex="0" class="calc-results min-w-0 space-y-4 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
      {#if source?.notes.length}
        <Notice level="warning" live={false}>
          <ul class="space-y-0.5">
            {#each source.notes as note (note)}<li>{note}</li>{/each}
          </ul>
        </Notice>
      {/if}
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-sm font-semibold">Suitability at this operating point</h2>
        {#if !result.errors.length && result.checks.length}
          <p class="flex flex-wrap items-center gap-2 text-xs font-medium tabular-nums" aria-label="Check summary">
            {#if passCount}<span class="text-emerald-300">{passCount} pass</span>{/if}
            {#if failCount}<span class="text-rose-300">{failCount} fail</span>{/if}
            {#if unknownCount}<span class="text-slate-400">{unknownCount} not evaluated</span>{/if}
          </p>
        {/if}
      </div>
      {#if result.errors.length}
        <Notice level="warning" live={true}>
          {#each result.errors as message (message)}<p>{message}</p>{/each}
        </Notice>
      {:else}
        <div class="overflow-x-auto rounded border border-slate-700">
          <table class="w-full text-left text-xs" aria-label="Driver checks">
            <thead class="bg-slate-800 text-[11px] text-slate-400">
              <tr>
                <th scope="col" class="px-3 py-2 font-medium">Check</th>
                <th scope="col" class="px-3 py-2 text-right font-medium">Demand</th>
                <th scope="col" class="px-3 py-2 text-right font-medium">Limit</th>
                <th scope="col" class="px-3 py-2 text-right font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {#each result.checks as check (check.label)}
                <tr class="border-t border-slate-700">
                  <th scope="row" class="px-3 py-2 font-normal text-slate-300">{check.label}</th>
                  <td class="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{formatCheckDemand(check)}</td>
                  <td class="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{formatCheckLimit(check)}</td>
                  <td class="whitespace-nowrap px-3 py-2 text-right font-medium {check.status === 'pass' ? 'text-emerald-300' : check.status === 'fail' ? 'text-rose-300' : 'text-slate-400'}">
                    {check.status === "pass" ? "Pass" : check.status === "fail" ? "Fail" : "Not evaluated"}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <div class="rounded border border-slate-700 bg-slate-800/40 p-3">
          <StatGrid ariaLabel="Derived operating summary">
            <Stat label="Effective inductance" value={format(result.effectiveH! * 1e6, "µH")} />
            <Stat label="Copper loss (before ripple)" value={format(result.copperW, "W")} />
            <Stat label="Min PWM for ripple" value={format(result.minPwmHz! / 1000, "kHz")} />
            <Stat label="Added inductance needed" value={format(result.addedInductanceH! * 1e6, "µH")} help="Additional series inductance needed per phase to meet the ripple limit at this PWM frequency." />
            <Stat label="Ideal thrust" value={format(result.forceN, "N")} help="Kf × phase current (peak), before drag." />
            <Stat label="Usable line voltage" value={format(result.availableV, "V")} />
          </StatGrid>
        </div>
        <section aria-label="Back-EMF assessment" class="space-y-2.5 rounded border border-slate-700 bg-slate-800/40 p-3 text-xs">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h3 class="font-semibold text-slate-200">Back-EMF at target speed</h3>
            <p class="text-[11px] text-slate-400">Ke source: {result.backEmfSource === "entered" ? "entered phase-peak Ke" : result.backEmfSource === "force constant" ? "estimated from Kf (Ke = ⅔ × Kf)" : "unavailable — enter Ke or Kf"}</p>
          </div>
          <StatGrid ariaLabel="Back-EMF values">
            <Stat label="Phase-peak Ke" value={format(result.backEmfConstant, "V·s/m")} />
            <Stat label="Phase back-EMF (peak)" value={format(result.phaseBackEmfV, "V")} />
            <Stat label="Line-to-line back-EMF (peak)" value={format(result.lineBackEmfV, "V")} />
            <Stat label="Line-to-line back-EMF (RMS)" value={format(result.lineBackEmfRmsV, "V")} />
            <Stat label="Margin (back-EMF only)" value={format(result.backEmfMarginV, "V")} tone={(result.backEmfMarginV ?? 0) < 0 ? "error" : "normal"} />
            <Stat label="Margin (loaded)" value={format(result.voltageMarginV, "V")} tone={(result.voltageMarginV ?? 0) < 0 ? "error" : "normal"} />
            <Stat label="Speed ceiling (back-EMF)" value={format(result.backEmfSpeedLimitMS, "m/s")} help="Excludes winding resistance, inductance, and driver voltage drops." />
            <Stat label="Loaded speed limit" value={format(result.maxSpeedMS, "m/s")} help="Includes winding resistance, inductance, and driver drop at target phase current." />
          </StatGrid>
          <p class="text-[11px] leading-relaxed text-slate-400">Negative margin exceeds usable bus voltage; 0 m/s loaded means no speed headroom at target current. Neither limit is a mechanical or regeneration rating.</p>
        </section>
      {/if}
      <aside class="space-y-1.5 border-t border-slate-700 pt-3 text-xs leading-relaxed text-slate-400" aria-label="Calculator model limits">
        <p class="text-slate-300">Screening model, not hardware qualification. Braking can still charge the DC bus even when checks pass — verify datasheet limits, heating, and regeneration clamping on hardware.</p>
        <Disclosure title="Model assumptions and limits">
          <ul class="list-disc space-y-1 pl-4 text-slate-400">
            <li>Constant hot resistance and synchronous inductance; balanced sinusoidal 3-phase star current.</li>
            <li>50%-duty RL PWM ripple estimate; phase RMS approximates ripple as triangular. Ke or Kf plus electrical period enable loaded voltage and speed-limit checks; missing constants stay not evaluated.</li>
            <li>Ideal thrust = Kf × phase current (peak), before drag. Phase back-EMF = Ke × speed; line-to-line peak = √3 × phase peak; line-to-line RMS = line peak / √2. Entering Ke does not infer Kf.</li>
            <li>Back-driving or braking can charge the DC bus even when all checks pass. Verify absolute max voltage, bus clamp, braking circuit, and supply absorption separately; a higher supply rating alone does not establish safe regeneration.</li>
            <li>Supply-current demand, regeneration, switching losses, inductor DCR/core losses, frequency-dependent material effects, and temperature rise are not calculated. Trace ampacity uses the entered limit at its original assumptions, not a new thermal solve.</li>
          </ul>
        </Disclosure>
      </aside>
    </section>
  </div>
</main>

<style>
  .calc-results { container-type: inline-size; }
</style>

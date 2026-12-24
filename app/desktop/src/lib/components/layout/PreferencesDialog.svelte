<script lang="ts">
  import Field from "../ui/Field.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import Segmented from "../ui/Segmented.svelte";
  import Select from "../ui/Select.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import { FOCUS_RING } from "../ui/styles";
  import { untrack } from "svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import { DEFAULT_RULES, RULE_FIELDS, readPreferences, writePreferences, validRules, type Appearance, type DrcRules } from "../../preferences";
  import { errorMessage } from "../../utils/errorMessage";
  import { importKicadDrc } from "../../drc/kicadDrc";
  import { drcRulesets } from "../../drc/drcRulesetsStore.svelte";
  import DriverLibrarySection from "../simulate/DriverLibrarySection.svelte";
  import CoilPatternLibrarySection from "../plugins/CoilPatternLibrarySection.svelte";

  type SectionId = "rules" | "drivers" | "patterns";

  let { config, disabled = false, onClose }: { config: ConfigStore; disabled?: boolean; onClose: () => void } = $props();
  let open = $state(true);
  const formId = $props.id();
  let section = $state<SectionId>("rules");
  let appearance = $state<Appearance>(untrack(() => readPreferences().appearance));
  let rules = $state<DrcRules>(untrack(() => ({
    min_trace_mm: config.min_trace_mm,
    trace_width_mm: config.trace_width_mm,
    min_space_mm: config.min_space_mm,
    min_via_drill_mm: config.min_via_drill_mm,
    min_via_annular_ring_mm: config.min_via_annular_ring_mm,
  })));
  let error = $state<string | null>(null);
  let importing = $state(false);
  let importName = $state<string | null>(null);
  let importWarnings = $state<string[]>([]);
  let rulesetName = $state("");
  let selectedRuleset = $state("");
  let rulesetError = $state<string | null>(null);
  let valid = $derived(validRules(rules) && rules.trace_width_mm >= rules.min_trace_mm);

  const sections: readonly { id: SectionId; label: string }[] = [
    { id: "rules", label: "Appearance & rules" },
    { id: "drivers", label: "Driver library" },
    { id: "patterns", label: "Pattern library" },
  ];
  const appearances = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "auto", label: "Auto" },
  ] as const;

  function onTabKeydown(event: KeyboardEvent, index: number): void {
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? (index + 1) % sections.length
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? (index + sections.length - 1) % sections.length
      : event.key === "Home" ? 0
      : event.key === "End" ? sections.length - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    section = sections[next].id;
    document.getElementById(`${formId}-tab-${sections[next].id}`)?.focus();
  }

  async function uploadRules(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || disabled || importing) return;
    importing = true;
    error = null;
    importName = null;
    importWarnings = [];
    try {
      if (!file.name.toLowerCase().endsWith(".kicad_dru")) throw new Error("Choose a .kicad_dru rules file.");
      if (file.size > 1024 * 1024) throw new Error("Rules file must be under 1 MB.");
      const imported = importKicadDrc(await file.text(), rules);
      rules = { ...rules, ...imported.rules };
      importName = file.name;
      importWarnings = imported.warnings;
    } catch (reason) {
      error = `Import failed: ${errorMessage(reason)}`;
    } finally {
      importing = false;
      input.value = "";
    }
  }

  function saveRuleset(): void {
    const problem = drcRulesets.add(rulesetName, rules);
    if (problem) {
      rulesetError = problem;
      return;
    }
    selectedRuleset = rulesetName.trim();
    rulesetName = "";
    rulesetError = null;
  }

  function loadRuleset(): void {
    const saved = drcRulesets.rulesets.find((entry) => entry.name === selectedRuleset);
    if (!saved) return;
    rules = { ...saved.rules };
    importName = null;
    importWarnings = [];
    error = null;
    rulesetError = null;
  }

  function deleteRuleset(): void {
    const index = drcRulesets.rulesets.findIndex((entry) => entry.name === selectedRuleset);
    if (index < 0) return;
    drcRulesets.remove(index);
    selectedRuleset = "";
    rulesetError = null;
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (!valid || disabled || importing) return;
    try {
      writePreferences({ appearance, rules: { ...rules } });
      Object.assign(config, rules);
      onClose();
    } catch (reason) {
      error = `Could not save settings: ${errorMessage(reason)}`;
    }
  }
</script>

<ModalDialog bind:open {onClose} size="lg" flush class="h-[min(580px,calc(100dvh-2rem))]" title="Settings">
  <form id={formId} onsubmit={save} class="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
    <nav aria-label="Settings sections" class="shrink-0 border-b border-slate-700 bg-slate-950/40 p-2 sm:w-48 sm:border-b-0 sm:border-r sm:p-3">
      <div role="tablist" aria-label="Settings sections" class="flex gap-1 overflow-x-auto [scrollbar-width:none] sm:flex-col [&::-webkit-scrollbar]:hidden">
        {#each sections as item, index (item.id)}
          <button
            id={`${formId}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            aria-controls={`${formId}-panel-${item.id}`}
            tabindex={section === item.id ? 0 : -1}
            onclick={() => (section = item.id)}
            onkeydown={(event) => onTabKeydown(event, index)}
            class={[
              "flex shrink-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
              FOCUS_RING,
              section === item.id
                ? "bg-slate-800 font-medium text-emerald-300 ring-1 ring-emerald-500/40"
                : "text-slate-300 hover:bg-slate-800/60 hover:text-slate-100",
            ]}
          >
            <span class="truncate">{item.label}</span>
            {#if item.id === "rules" && !valid}
              <span class="size-2 shrink-0 rounded-full bg-rose-400" title="Invalid design rules" aria-label="Invalid design rules"></span>
            {/if}
          </button>
        {/each}
      </div>
    </nav>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {#if error}
        <div class="shrink-0 border-b border-slate-700 px-4 py-3 sm:px-5">
          <Notice level="error">{error}</Notice>
        </div>
      {/if}
      <div data-settings-pane class="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
      <div id={`${formId}-panel-rules`} role="tabpanel" aria-labelledby={`${formId}-tab-rules`} hidden={section !== "rules"} class="space-y-4">
        <Field label="Appearance" note="Auto matches your system theme." wide>
          <div class="flex justify-end">
            <Segmented label="Appearance" value={appearance} disabled={disabled} onChange={(value) => (appearance = value)} options={appearances} />
          </div>
        </Field>

        <PanelSection title="Design rules">
          {#snippet actions()}
            <Button variant="link" disabled={disabled || importing} onclick={() => { rules = { ...DEFAULT_RULES }; importName = null; importWarnings = []; error = null; }}>Restore defaults</Button>
          {/snippet}
          <fieldset disabled={disabled || importing} class="space-y-3">
            <p class="text-xs leading-relaxed text-slate-400">Updates this motor and sets defaults for new designs. Existing files keep their saved rules.</p>

            <div class="rounded-md border border-slate-700/80 bg-slate-950/40 p-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label for="settings-kicad-rules" class="text-xs font-medium text-slate-200">Import KiCad rules (.kicad_dru)</label>
                <input id="settings-kicad-rules" type="file" accept=".kicad_dru" tabindex="-1" onchange={uploadRules} class="sr-only" />
                <Button disabled={disabled || importing} onclick={() => document.getElementById("settings-kicad-rules")?.click()}>{importing ? "Reading…" : "Choose file…"}</Button>
              </div>
              <p class="mt-1.5 text-xs text-slate-400">Imports minimum limits only, not full KiCad DRC. Review values, then save to apply.</p>
            </div>

            {#if importing}<p role="status" class="text-xs text-slate-400">Reading rules file…</p>{/if}
            {#if importName}
              <Notice level="success">
                <p class="break-words">Imported {importName}. Review values below, then save.</p>
              </Notice>
              {#if importWarnings.length > 0}
                <Notice level="warning" live={false}>
                  <ul aria-label="Import limitations" class="list-disc space-y-1 pl-4">
                    {#each importWarnings as warning (warning)}<li>{warning}</li>{/each}
                  </ul>
                </Notice>
              {/if}
            {/if}

            <div class="space-y-2">
              {#each RULE_FIELDS as field (field.key)}
                <Field label={field.label} for="settings-{field.key}">
                  <TextField id="settings-{field.key}" type="number" mono unit="mm" min="0.001" step="any" required aria-label={`${field.label} (mm)`} bind:value={rules[field.key]} />
                </Field>
              {/each}
            </div>

            {#if !valid}
              <Notice level="error">All rules must be positive, and nominal trace width must be at least the minimum.</Notice>
            {/if}
          </fieldset>
        </PanelSection>

        <PanelSection title="Saved rulesets" ariaLabel="Rulesets">
          <p class="text-xs leading-relaxed text-slate-400">Save these limits as a local preset, separate from project files.</p>
          <div class="flex gap-2">
            <TextField class="flex-1" aria-label="Ruleset name" bind:value={rulesetName} placeholder="e.g. PCBWay 1 oz" />
            <Button disabled={!rulesetName.trim() || !valid} onclick={saveRuleset}>Save ruleset</Button>
          </div>
          {#if drcRulesets.rulesets.length > 0}
            <div class="flex gap-2">
              <Select class="flex-1" ariaLabel="Saved rulesets" placeholder="Choose a ruleset…" value={selectedRuleset}
                options={drcRulesets.rulesets.map(({ name }) => ({ value: name, label: name }))} onChange={(name) => (selectedRuleset = name)} />
              <Button disabled={!selectedRuleset} onclick={loadRuleset}>Load</Button>
              <Button disabled={!selectedRuleset} onclick={deleteRuleset}>Delete</Button>
            </div>
          {/if}
          {#if rulesetError}<Notice level="error">{rulesetError}</Notice>{/if}
          {#if !drcRulesets.storageAvailable}<Notice level="warning">Browser storage is unavailable; saved rulesets clear when you close the app.</Notice>{/if}
        </PanelSection>
      </div>

      <div id={`${formId}-panel-drivers`} role="tabpanel" aria-labelledby={`${formId}-tab-drivers`} hidden={section !== "drivers"} class="space-y-3">
        <p class="text-xs text-slate-400">Driver changes save immediately.</p>
        <DriverLibrarySection {disabled} />
      </div>

      <div id={`${formId}-panel-patterns`} role="tabpanel" aria-labelledby={`${formId}-tab-patterns`} hidden={section !== "patterns"} class="space-y-3">
        <p class="text-xs text-slate-400">Generator removals apply immediately.</p>
        <CoilPatternLibrarySection {config} {disabled} />
      </div>
      </div>
    </div>
  </form>
  {#snippet footer(close)}
    {#if !valid && section !== "rules"}<span class="mr-auto text-xs text-rose-300">Fix invalid design rules to save.</span>{/if}
    <Button onclick={close}>Cancel</Button>
    <Button variant="primary" type="submit" form={formId} disabled={!valid || disabled || importing}>Save settings</Button>
  {/snippet}
</ModalDialog>

<script lang="ts">
  import Field from "../ui/Field.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import Notice from "../ui/Notice.svelte";
  import Select from "../ui/Select.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import { untrack } from "svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import { DEFAULT_RULES, RULE_FIELDS, readPreferences, writePreferences, validRules, type Appearance, type DrcRules } from "../../preferences";
  import { errorMessage } from "../../utils/errorMessage";
  import { importKicadDrc } from "../../drc/kicadDrc";
  import { drcRulesets } from "../../drc/drcRulesetsStore.svelte";
  import DriverLibrarySection from "../simulate/DriverLibrarySection.svelte";
  import CoilPatternLibrarySection from "../plugins/CoilPatternLibrarySection.svelte";

  let { config, disabled = false, onClose }: { config: ConfigStore; disabled?: boolean; onClose: () => void } = $props();
  let open = $state(true);
  const formId = $props.id();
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
  const appearances = [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "auto", label: "Auto" }] as const;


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
      if (file.size > 1024 * 1024) throw new Error("Rules files must be smaller than 1 MB.");
      const imported = importKicadDrc(await file.text(), rules);
      rules = { ...rules, ...imported.rules };
      importName = file.name;
      importWarnings = imported.warnings;
    } catch (reason) {
      error = `Could not import rules. ${errorMessage(reason)}`;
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
      error = `Could not save settings. ${errorMessage(reason)}`;
    }
  }
</script>

<ModalDialog bind:open {onClose} title="Settings" description="Appearance and design rule defaults for this app.">
  <form id={formId} onsubmit={save} class="space-y-6">
      <fieldset>
        <legend class="mb-3 text-sm font-semibold">Appearance</legend>
        <div class="grid grid-cols-3 gap-2">
          {#each appearances as mode (mode.value)}
            <label class="relative cursor-pointer rounded-md border px-3 py-2 text-center text-xs has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-emerald-500 {appearance === mode.value ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-300 hover:bg-slate-800'}">
              <input class="absolute inset-0 h-full w-full cursor-pointer opacity-0" type="radio" name="appearance" value={mode.value} bind:group={appearance} />
              {mode.label}
            </label>
          {/each}
        </div>
        <p class="mt-2 text-xs text-slate-400">Auto follows your system's light or dark appearance.</p>
      </fieldset>

      <fieldset disabled={disabled || importing}>
        <legend class="text-sm font-semibold">DRC rules</legend>
        <p class="mb-4 mt-2 text-xs leading-relaxed text-slate-400">Applied to the current motor design and saved as defaults for new designs. Opened projects keep their saved rules. These values also control routing and via sizing.</p>
        <label for="settings-kicad-rules" class="block text-xs text-slate-300">Import KiCad DRC rules (.kicad_dru)</label>
        <input id="settings-kicad-rules" type="file" accept=".kicad_dru" onchange={uploadRules} class="mt-2 block w-full min-w-0 text-xs text-slate-300 file:mr-3 file:rounded-md file:border file:border-slate-700 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-200" />
        <p class="mb-4 mt-2 text-xs text-slate-400">Imports supported minimum limits only, not full KiCad DRC checks. Review the values, then save to apply them.</p>
        {#if importing}<p role="status" class="mb-3 text-xs text-slate-400">Reading rules file...</p>{/if}
        {#if importName}
          <p role="status" class="mb-2 break-words text-xs text-emerald-300">Imported {importName}. Review the limits below before saving.</p>
          <ul aria-label="Import limitations" class="mb-4 list-disc space-y-1 pl-4 text-xs text-amber-200">
            {#each importWarnings as warning (warning)}<li>{warning}</li>{/each}
          </ul>
        {/if}
        <div class="space-y-2">
          {#each RULE_FIELDS as field (field.key)}
            <Field label={field.label} for="settings-{field.key}">
              <TextField id="settings-{field.key}" type="number" mono unit="mm" min="0.001" step="any" required aria-label={`${field.label} (mm)`} bind:value={rules[field.key]} />
            </Field>
          {/each}
        </div>
        <Button variant="link" onclick={() => { rules = { ...DEFAULT_RULES }; importName = null; importWarnings = []; error = null; }} class="mt-4">Restore default rules</Button>
        {#if !valid}<p class="mt-3 text-xs text-rose-300" role="alert">Enter a positive number for every rule, with a nominal trace width at least the minimum.</p>{/if}

        <div class="mt-4 space-y-2 border-t border-slate-700 pt-4">
          <p class="text-xs font-medium text-slate-300">Saved rulesets</p>
          <p class="text-xs leading-relaxed text-slate-400">Save the limits above under a name to reload them later. Saved rulesets persist on this device, separately from projects.</p>
          <div class="flex gap-2">
            <TextField class="flex-1" aria-label="Ruleset name" bind:value={rulesetName} placeholder="e.g. PCBWay 1 oz" />
            <Button disabled={!rulesetName.trim() || !valid} onclick={saveRuleset}>Save ruleset</Button>
          </div>
          {#if drcRulesets.rulesets.length > 0}
            <div class="flex gap-2">
              <Select class="flex-1" ariaLabel="Saved rulesets" placeholder="Select a saved ruleset" value={selectedRuleset}
                options={drcRulesets.rulesets.map(({ name }) => ({ value: name, label: name }))} onChange={(name) => (selectedRuleset = name)} />
              <Button disabled={!selectedRuleset} onclick={loadRuleset}>Load</Button>
              <Button disabled={!selectedRuleset} onclick={deleteRuleset}>Delete</Button>
            </div>
          {/if}
          {#if rulesetError}<p role="alert" class="text-xs text-rose-300">{rulesetError}</p>{/if}
          {#if !drcRulesets.storageAvailable}<p class="text-xs text-amber-300">Saved rulesets cannot be stored in this browser; they last for this session only.</p>{/if}
        </div>
      </fieldset>

      <DriverLibrarySection {disabled} />
      <CoilPatternLibrarySection {config} {disabled} />
      {#if error}<Notice level="error">{error}</Notice>{/if}
  </form>
  {#snippet footer(close)}
    <Button onclick={close}>Cancel</Button>
    <Button variant="primary" type="submit" form={formId} disabled={!valid || disabled || importing}>Save settings</Button>
  {/snippet}
</ModalDialog>

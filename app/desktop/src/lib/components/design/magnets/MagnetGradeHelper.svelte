<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { CUSTOM_GRADE } from "../../../types";
  import Field from "../../ui/Field.svelte";
  import HelpTag from "../../ui/HelpTag.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import SelectMenu from "../../ui/SelectMenu.svelte";

  let { config }: { config: ConfigStore } = $props();

  let selected = $derived(config.magnet_grade);

  // Grade info comes from the runtime-loaded backend table when available;
  // the static TS table in types/magnets.ts is the offline fallback.
  let gradeInfo = $derived.by(() => {
    if (selected === CUSTOM_GRADE) return null;
    return config.getMagnetGrade(selected);
  });

  let tempSuffixes = $derived(
    gradeInfo ? Object.entries(gradeInfo.max_temp_c) : [],
  );

  const gradeItems = $derived([
    ...config.magnetGradeNames.map((name) => ({ value: name, label: name })),
    { value: CUSTOM_GRADE, label: CUSTOM_GRADE },
  ]);

  function onGradeValueChange(v: string): void {
    config.magnet_grade = v;
    config.syncGrade();
  }
</script>

<div class="space-y-1.5">
  <Field label="Magnet grade" for="magnet-grade" wide>
    <SelectMenu id="magnet-grade" label="Magnet grade" items={gradeItems} value={selected} onChange={onGradeValueChange} />
  </Field>
  {#if gradeInfo}
    <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums text-slate-400">
      <span>
        <span class="text-slate-200">Auto Br {config.magnet_remanence_t.toFixed(2)} T</span>
        · ref {gradeInfo.br_min_t.toFixed(2)}–{gradeInfo.br_max_t.toFixed(2)} T (typ {gradeInfo.br_typ_t.toFixed(2)} T)
      </span>
      {#if tempSuffixes.length}
        <HelpTag label="Temperature limits"
          tip={`Max temp by suffix: ${tempSuffixes.map(([suffix, temp]) => `${suffix} ${temp} °C`).join(", ")}.`} />
      {/if}
    </div>
  {:else}
    <NumberSetting id="custom-magnet-remanence" label="Remanence Br" unit="T" step={0.01} min={0.0001} max={2.5}
      value={config.magnet_remanence_t} ariaLabel="Custom magnet remanence (T)"
      onCommit={(value) => (config.magnet_remanence_t = value)} />
  {/if}
</div>

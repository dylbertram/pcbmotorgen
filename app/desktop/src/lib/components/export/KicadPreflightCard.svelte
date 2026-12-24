<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Disclosure from "../ui/Disclosure.svelte";
  import Notice from "../ui/Notice.svelte";
  import PanelSection from "../ui/PanelSection.svelte";
  import { warningClasses, warningFieldLabel, warningLabel, warningPillClasses } from "./preflightWarning";
  import type { PreconditionWarning, CoilPreview } from "../../types";

  let {
    validationWarnings,
    validating,
    previewResult,
    previewing,
    onValidate,
    onPreview,
  }: {
    validationWarnings: PreconditionWarning[] | null;
    validating: boolean;
    previewResult: CoilPreview | null;
    previewing: boolean;
    onValidate: () => void;
    onPreview: () => void;
  } = $props();

  const plural = (n: number, singular: string, pluralWord = `${singular}s`) =>
    `${n} ${n === 1 ? singular : pluralWord}`;
</script>

<PanelSection title="Pre-flight">
  {#snippet actions()}
    <div class="flex items-center gap-2">
      <Button onclick={onValidate} disabled={validating}>
        {validating ? "Validating…" : "Validate"}
      </Button>
      <Button onclick={onPreview} disabled={previewing}>
        {previewing ? "Previewing…" : "Preview"}
      </Button>
    </div>
  {/snippet}

  <div class="space-y-2.5">
    {#if validationWarnings && validationWarnings.length > 0}
      <div class="space-y-1.5" aria-label="Pre-flight issues">
        {#each validationWarnings as w (`${w.level}:${w.field ?? ""}:${w.message}`)}
          {@const fieldLabel = warningFieldLabel(w.field)}
          <div class="rounded-md border px-3 py-2 text-xs {warningClasses(w.level)}">
            <div class="flex flex-wrap items-baseline gap-1.5">
              <span class="rounded border px-1.5 py-0.5 text-[11px] font-medium {warningPillClasses(w.level)}">
                {warningLabel(w.level)}
              </span>
              {#if fieldLabel}
                <span class="font-medium">{fieldLabel}</span>
              {/if}
            </div>
            <p class="mt-1 leading-relaxed">{w.message}</p>
          </div>
        {/each}
      </div>
    {:else if validationWarnings && validationWarnings.length === 0}
      <Notice level="success" live={false}>Ready for this board.</Notice>
    {/if}

    {#if previewResult}
      <Notice level="info" live={false}>
        <div class="font-semibold">Coil preview</div>
        <div class="mt-0.5 font-mono text-[11px] tabular-nums leading-snug">
          {plural(previewResult.num_layers, "layer")} · {plural(previewResult.total_tracks, "track")} · {plural(previewResult.total_vias, "via")}
        </div>
        {#if previewResult.layers.length === 1}
          {@const layer = previewResult.layers[0]}
          <div class="mt-1 font-mono text-[11px] tabular-nums leading-snug">
            Layer {layer.layer_idx + 1}: {plural(layer.phase_count, "phase")}, {plural(layer.segment_count, "segment")}, {plural(layer.via_count, "via")}
          </div>
        {:else if previewResult.layers.length > 1}
          <div class="mt-1.5">
            <Disclosure title="Per-layer breakdown">
              <ul class="list-disc space-y-0.5 pl-4 font-mono text-[11px] tabular-nums leading-snug">
                {#each previewResult.layers as layer (layer.layer_idx)}
                  <li>
                    Layer {layer.layer_idx + 1}: {plural(layer.phase_count, "phase")}, {plural(layer.segment_count, "segment")}, {plural(layer.via_count, "via")}
                  </li>
                {/each}
              </ul>
            </Disclosure>
          </div>
        {/if}
      </Notice>
    {/if}
  </div>
</PanelSection>

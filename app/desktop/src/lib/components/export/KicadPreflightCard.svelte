<script lang="ts">
  import Notice from "../ui/Notice.svelte";
  import Button from "../ui/Button.svelte";
  import { warningClasses, warningLabel } from "./preflightWarning";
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
</script>

<div class="space-y-3">
  <!-- Validation warnings (from validate_write_preconditions) -->
  {#if validationWarnings && validationWarnings.length > 0}
    <div class="space-y-1">
      <div class="text-xs font-semibold text-slate-300">Pre-flight checks</div>
      {#each validationWarnings as w (`${w.level}:${w.field ?? ""}:${w.message}`)}
        <div
          class="rounded-md border px-3 py-2 text-xs {warningClasses(w.level)}"
        >
          <span class="font-mono text-[11px] font-semibold mr-2">
            [{warningLabel(w.level)}{w.field ? ` · ${w.field}` : ""}]
          </span>
          {w.message}
        </div>
      {/each}
    </div>
  {:else if validationWarnings && validationWarnings.length === 0}
    <Notice level="success" live={false}>
      Pre-flight: no issues — config is compatible with the open board.
    </Notice>
  {/if}

  <!-- Coil preview summary (from preview_coils) -->
  {#if previewResult}
    <Notice level="info" live={false}>
      <div class="font-semibold mb-1">Coil preview ({previewResult.pattern_id})</div>
      <div class="font-mono text-[11px] leading-snug">
        {previewResult.num_layers} layer(s) ·
        {previewResult.total_tracks} track(s) ·
        {previewResult.total_vias} via(s)
      </div>
      <ul class="mt-1 list-disc pl-5 font-mono text-[11px] leading-snug">
        {#each previewResult.layers as layer (layer.layer_idx)}
          <li>
            layer {layer.layer_idx}: {layer.phase_count} phase(s),
            {layer.segment_count} segment(s),
            {layer.via_count} via(s)
          </li>
        {/each}
      </ul>
    </Notice>
  {/if}

  <!-- Pre-flight action buttons -->
  <div class="flex flex-wrap items-center gap-2">
    <Button
      onclick={onValidate}
      disabled={validating}
    >
      {validating ? "Validating…" : "Validate"}
    </Button>

    <Button variant="primary"
      onclick={onPreview}
      disabled={previewing}
    >
      {previewing ? "Previewing…" : "Preview"}
    </Button>
  </div>
</div>

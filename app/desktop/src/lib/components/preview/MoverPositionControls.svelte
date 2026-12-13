<script lang="ts">
  /** The slider uses travel limits, which need not be stable rest positions. */
  import type { MotionStore } from "../../stores/motion.svelte";
  import NumberField from "../ui/NumberField.svelte";
  import Slider from "../ui/Slider.svelte";
  import HelpTag from "../ui/HelpTag.svelte";
  let { motion }: { motion: MotionStore } = $props();
</script>

<div aria-label="Mover position">
  <div class="flex items-center gap-2">
    <label
      for="mover-position-value"
      class="text-xs text-slate-400 whitespace-nowrap"
    >
      Position:
    </label>
    <NumberField
      id="mover-position-value"
      min={motion.moverMinMm}
      max={motion.moverMaxMm}
      step={0.1}
      value={motion.clampedPositionMm}
      ariaLabel="Mover position (mm)"
      class="w-16 rounded px-1.5 py-0.5 text-right font-mono text-emerald-300"
      onCommit={(value) => motion.commit(value)}
    />
    <span class="text-xs text-slate-400">mm</span>
    <div class="min-w-0 flex-1">
      <Slider
        min={motion.moverMinMm}
        max={motion.moverMaxMm}
        step={0.1}
        value={motion.clampedPositionMm}
        ariaLabel="Mover position slider (mm)"
        onValueChange={(v) => motion.commit(v)}
      />
    </div>
  </div>

  {#if motion.envelopeWarning}
    <p class="mt-1 text-[11px] text-amber-400" role="status">
      Preview only: travel limits use reference values.
      <HelpTag label="About travel limits" tip="The slider uses fixed limits, not a result for this winding. Travel simulation requires the desktop app, generated copper and a standard stackup." />
    </p>
  {/if}
</div>

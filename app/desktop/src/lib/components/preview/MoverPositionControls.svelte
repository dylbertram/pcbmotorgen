<script lang="ts">
  /** The slider uses travel limits, which need not be stable rest positions. */
  import type { MotionStore } from "../../stores/motion.svelte";
  import NumberField from "../ui/NumberField.svelte";
  import Slider from "../ui/Slider.svelte";
  import HelpTag from "../ui/HelpTag.svelte";
  let { motion }: { motion: MotionStore } = $props();
</script>

<div aria-label="Mover position" class="min-w-[12rem] flex-1">
  <div class="flex items-center gap-2.5">
    <NumberField id="mover-position-value" min={motion.moverMinMm} max={motion.moverMaxMm} step={0.1} value={motion.clampedPositionMm}
      ariaLabel="Mover position (mm)" unit="mm" class="w-24 shrink-0" onCommit={(value) => motion.commit(value)} />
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
    <p class="mt-1 flex items-center text-[11px] text-amber-400" role="status">
      Reference travel limits (not simulated).
      <HelpTag label="About travel limits" tip="Fixed fallback limits, not solved for this winding. Travel simulation needs the desktop app, generated copper, and a standard stackup." />
    </p>
  {/if}
</div>

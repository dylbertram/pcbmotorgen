<script lang="ts">
  import Button from "../ui/Button.svelte";
  import type { ConfigStore } from "../../stores/config.svelte";
  import type { ForceSweepResult } from "../../types";
  import ForceSweepPlot from "./ForceSweepPlot.svelte";

  let { config, sweep, onOpenDriverCheck }: {
    config: ConfigStore;
    sweep: ForceSweepResult | null;
    onOpenDriverCheck?: () => void;
  } = $props();

</script>

<section class="min-w-0 space-y-2" aria-label="Force">
  <header class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
    <h2 class="font-semibold text-slate-100">Force</h2>
    <p class="text-slate-400">
      Static thrust at {config.max_current_a.toFixed(2)} A phase peak, {config.commutation === "max_thrust" ? "max-thrust commutation" : "phase A only"} (input current, not supply or measured draw).
    </p>
  </header>
  <div class="rounded border border-slate-700 bg-slate-900/40 px-2.5 py-2">
    <ForceSweepPlot result={sweep} />
  </div>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
    <Button variant="link" onclick={onOpenDriverCheck} disabled={!onOpenDriverCheck}
     >Open driver calculator</Button>
  </div>
</section>

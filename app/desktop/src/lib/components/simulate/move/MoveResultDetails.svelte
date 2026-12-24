<script lang="ts">
  import type { Snippet } from "svelte";
  import type { MoveSummary } from "../../../move/moveSummary";
  import type { CheckStatus } from "../../../types";
  import type { NativeMoveResult } from "../../../types/movePower";
  import Disclosure from "../../ui/Disclosure.svelte";
  import MovePowerTrace from "./MovePowerTrace.svelte";

  let { summary, result, actions, afterHeader }: {
    summary: MoveSummary;
    result: NativeMoveResult;
    actions?: Snippet;
    afterHeader?: Snippet;
  } = $props();

  const statusTone: Record<CheckStatus, string> = {
    pass: "text-emerald-300", warn: "text-amber-300", fail: "text-rose-300", unknown: "text-slate-400",
  };
  const statusText: Record<CheckStatus, string> = { pass: "Pass", warn: "Marginal", fail: "Fail", unknown: "Not evaluated" };
</script>

<div class="flex flex-wrap items-center justify-between gap-2">
  <div class="flex flex-wrap items-center gap-2">
    <h3 class="text-sm font-semibold text-slate-100">Move power</h3>
    <span class="rounded border px-2 py-0.5 text-[11px] font-semibold {summary.scope === 'Engineering estimate' ? 'border-sky-500/50 bg-sky-500/10 text-sky-200' : 'border-amber-500/50 bg-amber-500/10 text-amber-200'}">{summary.scope}</span>
  </div>
  {#if actions}<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>{/if}
</div>
{#if afterHeader}{@render afterHeader()}{/if}
<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
  {#each [["Peak supply draw", summary.headline.peakPower], ["Average during move", summary.headline.averagePower], ["Energy per move", summary.headline.energy], ["Peak supply current", summary.headline.peakSupplyCurrent]] as [label, value] (label)}
    <div class="rounded border border-slate-700 bg-slate-800/50 px-3 py-2">
      <div class="text-[11px] leading-snug text-slate-400">{label}</div>
      <div class="mt-0.5 font-mono text-lg tabular-nums text-slate-100">{value}</div>
    </div>
  {/each}
</div>
<p class="text-xs leading-relaxed text-slate-400">{summary.scopeText}</p>
<div class="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
  <div class="rounded border border-slate-700 bg-slate-900/40 p-2">
    <h4 class="px-1 pb-1 text-xs text-slate-400">{result.result.demand.source ? "DC-link power" : "Motor + FET conduction power"}</h4>
    <MovePowerTrace samples={result.result.demand.samples} supply={!!result.result.demand.source} />
  </div>
  <dl class="grid grid-cols-2 content-start gap-x-3 gap-y-1.5 text-xs">
    <dt class="text-slate-400">Distance</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.motion.distance}</dd>
    <dt class="text-slate-400">Duration</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.motion.duration}</dd>
    <dt class="text-slate-400">Peak speed</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.motion.peakSpeed}</dd>
    <dt class="text-slate-400">Peak acceleration</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.motion.peakAcceleration}</dd>
    <dt class="text-slate-400">Peak motor force</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.motion.peakForce}</dd>
    <dt class="text-slate-400">Phase peak</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.electrical.phasePeak}</dd>
    {#if summary.electrical.phasePeakIncludingRipple}
      <dt class="text-slate-400">Phase peak with ripple</dt><dd class="text-right font-mono tabular-nums text-slate-200">{summary.electrical.phasePeakIncludingRipple}</dd>
    {/if}
  </dl>
</div>

<table aria-label="Move checks" class="w-full border-collapse text-xs">
  <thead>
    <tr class="border-b border-slate-700 text-left text-[11px] font-medium text-slate-400">
      <th scope="col" class="py-1 pr-3 font-medium">Check</th>
      <th scope="col" class="py-1 pr-3 text-right font-medium">Reading</th>
      <th scope="col" class="w-24 py-1 text-right font-medium">Result</th>
    </tr>
  </thead>
  <tbody class="divide-y divide-slate-800/80">
    {#each summary.checks as check (check.label)}
      <tr>
        <td class="py-1.5 pr-3 align-top text-slate-200">
          <div>{check.label}</div>
          {#if check.status !== "pass" || check.label === "Returned energy"}
            <p class="mt-0.5 text-[11px] leading-snug text-slate-400">{check.detail}</p>
          {/if}
        </td>
        <td class="py-1.5 pr-3 text-right align-top font-mono tabular-nums text-slate-300">{check.reading}</td>
        <td class="py-1.5 text-right align-top font-semibold {statusTone[check.status]}">{statusText[check.status]}</td>
      </tr>
    {/each}
  </tbody>
</table>

{#if summary.exclusions.length || summary.omissions.length}
  <div class="rounded border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-xs text-amber-200">
    <Disclosure title={`Omitted from this estimate (${summary.exclusions.length + summary.omissions.length})`}>
      <ul class="space-y-1 text-amber-200">
        {#each summary.exclusions as item (item)}<li>{item}</li>{/each}
        {#each summary.omissions as item (item)}<li>{item}</li>{/each}
      </ul>
    </Disclosure>
  </div>
{/if}

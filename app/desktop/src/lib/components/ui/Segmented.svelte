<script lang="ts" generics="T extends string">
  import { FOCUS_RING } from "./styles";

  /** A row of joined buttons where one is active. */
  let { label, options, value, onChange, disabled = false, class: extra = "" }: {
    /** Accessible name of the group. */
    label: string;
    options: readonly { value: T; label: string; ariaLabel?: string; /** Replaces the label in narrow windows. */ short?: string }[];
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
    class?: string;
  } = $props();
</script>

<div role="group" aria-label={label} class={["inline-flex max-w-full flex-wrap justify-start rounded-md border border-slate-700 bg-slate-900/95 p-0.5 text-xs text-slate-300", extra]}>
  {#each options as option (option.value)}
    <button type="button" {disabled} aria-label={option.ariaLabel ?? option.label} aria-pressed={value === option.value} title={option.label} onclick={() => onChange(option.value)}
      class={["max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded px-2 py-1.5 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-slate-800 aria-pressed:font-semibold aria-pressed:text-emerald-300 sm:px-2.5", FOCUS_RING]}>
      {#if option.short}<span class="hidden sm:inline">{option.label}</span><span class="sm:hidden">{option.short}</span>{:else}{option.label}{/if}
    </button>
  {/each}
</div>

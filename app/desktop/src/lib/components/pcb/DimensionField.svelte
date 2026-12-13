<script lang="ts">
  import NumberField from "../ui/NumberField.svelte";
  import HelpTag from "../ui/HelpTag.svelte";

  let {
    label,
    help,
    helpLabel,
    equation,
    id,
    value,
    min,
    max,
    step,
    integer = false,
    onCommit,
  }: {
    label: string;
    help?: string;
    helpLabel?: string;
    equation?: string;
    id: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    integer?: boolean;
    onCommit: (value: number) => void;
  } = $props();
</script>

<label class="grid min-w-0 grid-cols-[minmax(0,1fr)_min(42%,6rem)] items-center gap-2 text-xs text-slate-300">
  <span class="min-w-0 leading-snug">
    {label}
    {#if help}<HelpTag label={helpLabel ?? `About ${label}`} tip={help} {equation} />{/if}
  </span>
  <NumberField
    {id}
    {value}
    {min}
    {max}
    {step}
    {integer}
    ariaLabel={label}
    class="w-full min-w-0 px-2 py-1 text-xs font-mono text-emerald-200"
    {onCommit}
  />
</label>

<style>
  @container (max-width: 22rem) {
    :global(.via-inputs) label { grid-template-columns: minmax(0, 1fr); gap: 0.25rem; }
  }
</style>

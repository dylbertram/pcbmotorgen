<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";
  import { Select } from "bits-ui";
  import Separator from "../../ui/Separator.svelte";

  let { id, label, items, value, onChange, disabled = false }: {
    id: string; label: string; items: { value: string; label: string; action?: boolean }[];
    value: string; onChange: (value: string) => void; disabled?: boolean;
  } = $props();
</script>

<Select.Root type="single" {items} {disabled} bind:value={() => value, onChange}>
  <Select.Trigger {id} aria-label={label} title={items.find(item => item.value === value)?.label}
    class="flex min-h-8 min-w-0 items-center justify-between gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 text-left text-xs text-slate-100 transition-colors enabled:hover:border-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 disabled:opacity-60">
    <span class="truncate"><Select.Value placeholder="Loading patterns…" /></span>
    <ChevronDown size={14} class="shrink-0 text-slate-400" aria-hidden="true" />
  </Select.Trigger>
  <Select.Portal>
    <Select.Content class="z-50 max-h-72 min-w-[var(--bits-select-anchor-width)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-slate-700 bg-slate-800 p-1 shadow-lg focus:outline-none">
      {#each items as item, i (item.value)}
        {#if item.action && i && !items[i - 1].action}<Separator class="my-1" />{/if}
        <Select.Item value={item.value} label={item.label}
          class="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-xs outline-none data-[highlighted]:bg-slate-700 data-[selected]:text-emerald-300 {item.action ? 'text-emerald-300' : 'text-slate-100'}">
          <span class="break-all">{item.label}</span>
          {#if item.value === value}<Check size={14} class="shrink-0" aria-hidden="true" />{/if}
        </Select.Item>
      {/each}
    </Select.Content>
  </Select.Portal>
</Select.Root>

<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";
  import { Select } from "bits-ui";
  import Separator from "./Separator.svelte";
  import { CONTROL_BOX, FOCUS_RING } from "./styles";

  /** Menu-style select. Items marked `action` sit below a divider; the caller
   * runs them from `onChange` and keeps its own value. */

  let { id, label, items, value, onChange, disabled = false, placeholder = "Loading patterns…" }: {
    id: string; label: string; items: { value: string; label: string; action?: boolean }[];
    value: string; onChange: (value: string) => void; disabled?: boolean; placeholder?: string;
  } = $props();
</script>

<Select.Root type="single" {items} {disabled} bind:value={() => value, onChange}>
  <Select.Trigger {id} aria-label={label} title={items.find(item => item.value === value)?.label}
    class={[CONTROL_BOX, FOCUS_RING, "flex h-7 w-full min-w-0 items-center justify-between gap-1 pl-2 pr-1.5 text-left enabled:hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"]}>
    <span class="truncate"><Select.Value {placeholder} /></span>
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

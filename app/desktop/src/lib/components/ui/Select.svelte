<script lang="ts" generics="T extends string | number">
  import { tick } from "svelte";
  import { ChevronDown } from "@lucide/svelte";
  import { CONTROL_BOX, FOCUS_RING } from "./styles";

  /** Native select in the shared control style. Use SelectMenu when the list
   * also holds actions or needs a divider. */
  let { options, value, onChange, ariaLabel, id, disabled = false, placeholder, class: extra = "" }: {
    options: readonly { value: T; label: string; disabled?: boolean }[];
    value: T;
    onChange: (value: T) => void;
    ariaLabel?: string;
    id?: string;
    disabled?: boolean;
    /** Shown as a first, empty choice. */
    placeholder?: string;
    class?: string;
  } = $props();

  async function change(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
    const select = event.currentTarget;
    const chosen = options.find((option) => String(option.value) === select.value);
    onChange(chosen ? chosen.value : (select.value as T));
    // Show the caller's value again if it refused the change.
    await tick();
    select.value = String(value);
  }
</script>

<span class={["relative block min-w-0", extra]}>
  <select {id} {disabled} aria-label={ariaLabel} value={String(value)}
    onchange={change}
    class={[CONTROL_BOX, FOCUS_RING, "h-7 w-full min-w-0 appearance-none truncate pl-2 pr-6 enabled:hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"]}>
    {#if placeholder !== undefined}<option value="">{placeholder}</option>{/if}
    {#each options as option (option.value)}
      <option value={String(option.value)} disabled={option.disabled}>{option.label}</option>
    {/each}
  </select>
  <ChevronDown size={14} class="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
</span>

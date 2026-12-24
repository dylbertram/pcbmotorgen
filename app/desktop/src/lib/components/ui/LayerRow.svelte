<script lang="ts">
  import { FOCUS_RING } from "./styles";

  /**
   * One row of a visibility list: checkbox, color mark and name. With `action`
   * the name is a button; otherwise the whole row toggles the checkbox.
   */
  let { checked = $bindable(false), onChange, ariaLabel, label, swatch, branch = false, dimmed = !checked, compact = false, title, action }: {
    checked?: boolean;
    onChange?: () => void;
    ariaLabel: string;
    label: string;
    /** CSS background of the color mark. */
    swatch?: string;
    /** Draws a branch line instead of a color mark. */
    branch?: boolean;
    /** Greys the row out. Follows `checked` by default. */
    dimmed?: boolean;
    /** Tighter vertical density for multi-phase trees. */
    compact?: boolean;
    title?: string;
    action?: { label: string; title: string; disabled: boolean; run: () => void };
  } = $props();

  function change(event: Event & { currentTarget: HTMLInputElement }): void {
    if (onChange) onChange();
    else checked = event.currentTarget.checked;
  }
</script>

<svelte:element this={action ? "div" : "label"} {title}
  class={["grid grid-cols-[1rem_0.75rem_1fr] items-center gap-2.5 border-b border-slate-700 px-2 text-xs hover:bg-slate-800",
    compact ? "min-h-7 py-0.5" : "min-h-8 py-1",
    dimmed ? "text-slate-500" : "text-slate-200", !action && "cursor-pointer"]}>
  <input type="checkbox" {checked} onchange={change} aria-label={ariaLabel}
    class="cursor-pointer accent-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500" />
  {#if swatch}<span class={["size-2.5 rounded-sm", dimmed && "opacity-35"]} style:background={swatch}></span>
  {:else if branch}<span class="w-2.5 border-b border-slate-600" aria-hidden="true"></span>{/if}
  {#if action}
    <button type="button" disabled={action.disabled} onclick={action.run} aria-label={action.label} title={action.title}
      class={["min-w-0 rounded-sm py-1 text-left [overflow-wrap:anywhere] enabled:cursor-pointer enabled:hover:text-emerald-300", FOCUS_RING]}>{label}</button>
  {:else}<span class={!swatch && !branch ? "col-span-2" : ""}>{label}</span>{/if}
</svelte:element>

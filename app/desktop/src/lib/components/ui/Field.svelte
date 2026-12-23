<script lang="ts">
  import type { Snippet } from "svelte";
  import HelpTag from "./HelpTag.svelte";
  import { LABEL_TEXT, NOTE_TEXT } from "./styles";

  /**
   * One settings row: label on the left, control on the right. Every row uses
   * the same control column, so controls line up down a panel. `wide` gives
   * menus with long entries most of the row.
   */
  export interface FieldProps {
    label: string;
    /** Extra label content such as a symbol. */
    labelExtra?: Snippet;
    help?: string;
    helpLabel?: string;
    /** Rich help, instead of `help`. */
    helpContent?: Snippet;
    equation?: string;
    image?: string;
    imageAlt?: string;
    /** Second line under the row. */
    note?: string;
    noteTone?: "muted" | "warning";
    wide?: boolean;
    /** Puts the control under the label, for long menus in narrow panels. */
    stacked?: boolean;
  }

  let { label, labelExtra, help, helpLabel, helpContent, equation, image, imageAlt, note, noteTone = "muted", wide = false, stacked = false, for: target, children }: FieldProps & {
    /** Id of the control, so clicking the label focuses it. */
    for?: string;
    children: Snippet;
  } = $props();
</script>

<div class={["field grid min-w-0 items-center gap-x-3 gap-y-1", wide && "wide", stacked && "stacked"]}>
  <span class={["flex min-w-0 items-center", LABEL_TEXT]}>
    <label for={target} class="min-w-0 leading-snug">{label}{#if labelExtra}&nbsp;{@render labelExtra()}{/if}</label>
    {#if helpContent}
      <HelpTag label={helpLabel ?? `About ${label}`}>{@render helpContent()}</HelpTag>
    {:else if help}
      <HelpTag label={helpLabel ?? `About ${label}`} tip={help} {equation} {image} {imageAlt} />
    {/if}
  </span>
  <div class="min-w-0">{@render children()}</div>
  {#if note}<p class={["col-span-full", NOTE_TEXT, noteTone === "warning" && "!text-amber-300"]} role={noteTone === "warning" ? "status" : undefined}>{note}</p>{/if}
</div>

<style>
  .field { grid-template-columns: minmax(0, 1fr) var(--field-control, 6.5rem); }
  .wide { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  .stacked { grid-template-columns: minmax(0, 1fr); }
</style>

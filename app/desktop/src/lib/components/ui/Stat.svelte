<script lang="ts">
  import type { Snippet } from "svelte";
  import HelpTag from "./HelpTag.svelte";

  /** One read-only value, for use inside StatGrid. */
  let { label, labelExtra, value, note, help, helpLabel, equation, image, imageAlt, tone = "normal" }: {
    label: string;
    labelExtra?: Snippet;
    value: string | number;
    /** Small text after the value, such as its source. */
    note?: string;
    help?: string;
    helpLabel?: string;
    equation?: string;
    image?: string;
    imageAlt?: string;
    tone?: "normal" | "warning" | "error";
  } = $props();
  const TONES = { normal: "text-slate-100", warning: "text-amber-300", error: "text-rose-300" };
</script>

<div class="min-w-0">
  <dt class="flex min-w-0 items-center text-[11px] text-slate-400">
    <span class="min-w-0 truncate" title={label}>{label}{#if labelExtra}&nbsp;{@render labelExtra()}{/if}</span>
    {#if help}<HelpTag label={helpLabel ?? `About ${label}`} tip={help} {equation} {image} {imageAlt} />{/if}
  </dt>
  <dd class={["font-mono text-xs tabular-nums", TONES[tone]]}>{value}{#if note}{" "}<span class="font-sans text-[11px] text-slate-400">{note}</span>{/if}</dd>
</div>

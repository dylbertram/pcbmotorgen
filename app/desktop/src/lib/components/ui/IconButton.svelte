<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { FOCUS_RING } from "./styles";

  /** Square button showing only an icon. `label` is its accessible name and,
   * unless `title` is given, its tooltip. */
  interface IconButtonProps extends HTMLButtonAttributes {
    label: string;
    /** `lg` is for the viewport toolbars, `md` for panels and rows. */
    size?: "md" | "lg";
    /** Draws a border, for icons that sit beside other controls. */
    outlined?: boolean;
    /** The button element, for moving focus to it. */
    ref?: HTMLButtonElement | null;
    children: Snippet;
  }

  let { label, size = "md", outlined = false, type = "button", title, class: extra = "", ref = $bindable(), children, ...rest }: IconButtonProps = $props();
</script>

<button bind:this={ref} {type} aria-label={label} title={title ?? label} {...rest}
  class={["inline-flex shrink-0 items-center justify-center rounded-md text-slate-300 transition-colors enabled:hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:border-emerald-500 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-300",
    FOCUS_RING, size === "lg" ? "h-8 min-w-8" : "h-7 min-w-7",
    outlined ? "border border-slate-700 bg-slate-800 enabled:hover:border-slate-500" : "enabled:hover:bg-slate-700", extra]}>
  {@render children()}
</button>

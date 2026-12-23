<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { FOCUS_RING } from "./styles";

  /**
   * Every text button. `primary` is the one main action of a panel or dialog,
   * `secondary` the default, `link` an inline action and `danger` a removal.
   */
  interface ButtonProps extends HTMLButtonAttributes {
    variant?: "primary" | "secondary" | "link" | "danger";
    children: Snippet;
  }

  let { variant = "secondary", type = "button", class: extra = "", children, ...rest }: ButtonProps = $props();

  const BOX = "min-h-7 justify-center rounded-md border px-2.5 py-1";
  const VARIANTS = {
    primary: `${BOX} border-emerald-500 bg-emerald-600 font-medium text-white enabled:hover:bg-emerald-500`,
    secondary: `${BOX} border-slate-600 bg-slate-800 text-slate-200 enabled:hover:bg-slate-700 aria-pressed:border-emerald-400 aria-pressed:text-emerald-300`,
    danger: `${BOX} border-rose-500/60 text-rose-300 enabled:hover:bg-rose-500/10`,
    link: "rounded text-sky-300 underline-offset-2 enabled:hover:underline",
  };
</script>

<button {type} {...rest}
  class={["inline-flex shrink-0 items-center gap-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40", FOCUS_RING, VARIANTS[variant], extra]}>
  {@render children()}
</button>

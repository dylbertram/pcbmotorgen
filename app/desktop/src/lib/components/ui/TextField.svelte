<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import { CONTROL_BOX } from "./styles";

  /** Text box in the shared control style. For numbers with limits use
   * NumberField; this one also suits free-form drafts such as "auto". */
  interface TextFieldProps extends Omit<HTMLInputAttributes, "class"> {
    /** Shown inside the right edge of the box, e.g. "mm". */
    unit?: string;
    invalid?: boolean;
    mono?: boolean;
    class?: string;
  }

  let { value = $bindable(), unit, invalid = false, mono = false, disabled, class: extra = "", ...rest }: TextFieldProps = $props();
</script>

<span class={[CONTROL_BOX, "flex h-7 min-w-0 items-center focus-within:ring-2",
  invalid ? "border-rose-500 !bg-rose-500/10 focus-within:ring-rose-500/40" : "focus-within:border-emerald-500 focus-within:ring-emerald-500/40",
  disabled ? "cursor-not-allowed opacity-60" : !invalid && "hover:border-slate-500", extra]}>
  <input bind:value {disabled} {...rest} aria-invalid={invalid || undefined}
    class={["h-full w-full min-w-0 flex-1 bg-transparent pl-2 pr-1 placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed", mono && "font-mono tabular-nums"]} />
  {#if unit}<span class="shrink-0 select-none pr-2 text-[11px] text-slate-400" aria-hidden="true">{unit}</span>{/if}
</span>

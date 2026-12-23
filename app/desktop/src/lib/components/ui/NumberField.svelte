<script lang="ts">
  import { validateNumberDraft } from "./numberFieldValidation";
  import { CONTROL_BOX } from "./styles";

  /**
   * Invalid numeric drafts stay local. Fields that trigger expensive
   * updates can also defer valid edits until Enter or blur.
   */
  interface NumberFieldProps {
    value: number;
    min?: number;
    max?: number;
    step?: number;
    integer?: boolean;
    multipleOf?: number;
    id?: string;
    ariaLabel?: string;
    disabled?: boolean;
    deferCommit?: boolean;
    /** Shown inside the right edge of the box, e.g. "mm". */
    unit?: string;
    placeholder?: string;
    /** Width of the whole field. It fills its container by default. */
    class?: string;
    onCommit: (value: number) => void;
    /** Called when the typed text is not a usable number, for results that must
     * not stay on screen beside it. By default the last good value is kept. */
    onInvalid?: () => void;
  }

  const generatedId = $props.id();

  let {
    value,
    min,
    max,
    step,
    integer = false,
    multipleOf,
    id,
    ariaLabel,
    disabled = false,
    deferCommit = false,
    unit,
    placeholder,
    class: boxClass = "",
    onCommit,
    onInvalid,
  }: NumberFieldProps = $props();

  let inputId = $derived(id ?? generatedId);
  let errorId = $derived(`${inputId}-error`);

  let draftOverride = $state<string | null>(null);
  const draft = $derived(draftOverride ?? (Number.isFinite(value) ? String(value) : ""));
  const result = $derived(draftOverride === null ? null : validateNumberDraft(draftOverride, { integer, min, max, multipleOf }));
  const error = $derived(result?.error);

  function handleInput(event: Event): void {
    draftOverride = (event.currentTarget as HTMLInputElement).value;
    if (!deferCommit && result?.value != null) onCommit(result.value);
    else if (result?.value == null) onInvalid?.();
  }

  function commitDeferredDraft(): void {
    if (!deferCommit || disabled || result?.value == null) return;
    if (result.value !== value) onCommit(result.value);
    draftOverride = null;
  }

  function handleBlur(): void {
    commitDeferredDraft();
    draftOverride = null;
  }

  const tone = $derived(error
    ? "border-rose-500 !bg-rose-500/10 focus-within:ring-rose-500/40"
    : "focus-within:border-emerald-500 focus-within:ring-emerald-500/40");
</script>

<span class={["block min-w-0", boxClass]}>
  <span class={[CONTROL_BOX, "flex h-7 w-full items-center focus-within:ring-2", tone, disabled ? "cursor-not-allowed opacity-60" : !error && "hover:border-slate-500"]}>
    <input
      id={inputId}
      type="number"
      value={draft}
      {min}
      {max}
      {step}
      {placeholder}
      aria-label={ariaLabel}
      aria-invalid={!!error}
      aria-describedby={error ? errorId : undefined}
      {disabled}
      class="h-full min-w-0 flex-1 bg-transparent pl-2 pr-1 font-mono tabular-nums placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed"
      oninput={handleInput}
      onkeydown={(event) => {
        if (event.key === "Enter") commitDeferredDraft();
      }}
      onblur={handleBlur}
    />
    {#if unit}<span class="shrink-0 select-none pr-2 text-[11px] text-slate-400" aria-hidden="true">{unit}</span>{/if}
  </span>
  {#if error}
    <span id={errorId} class="mt-1 block text-[11px] text-rose-300" role="alert" aria-live="polite">
      {error}
    </span>
  {/if}
</span>

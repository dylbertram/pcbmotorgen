<script lang="ts">
  import { validateNumberDraft } from "./numberFieldValidation";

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
    class?: string;
    onCommit: (value: number) => void;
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
    class: inputClass = "",
    onCommit,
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

  let inputClasses = $derived(
    [
      "max-w-full rounded-md border px-3 py-1.5 text-sm tabular-nums transition-colors focus:outline-none focus:ring-2",
      error
        ? "border-rose-500 bg-rose-500/10 text-rose-100 focus:ring-rose-500/25"
        : "border-slate-700 bg-slate-800 text-slate-100 enabled:hover:border-slate-500 enabled:focus:border-emerald-500 focus:ring-emerald-500/25",
      inputClass,
      disabled ? "cursor-not-allowed opacity-60" : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
</script>

<span class="block min-w-0">
  <input
    id={inputId}
    type="number"
    value={draft}
    min={min}
    max={max}
    step={step}
    aria-label={ariaLabel}
    aria-invalid={!!error}
    aria-describedby={error ? errorId : undefined}
    disabled={disabled}
    class={inputClasses}
    oninput={handleInput}
    onkeydown={(event) => {
      if (event.key === "Enter") commitDeferredDraft();
    }}
    onblur={handleBlur}
  />
  {#if error}
    <span id={errorId} class="mt-1 block text-xs text-rose-300" role="alert" aria-live="polite">
      {error}
    </span>
  {/if}
</span>

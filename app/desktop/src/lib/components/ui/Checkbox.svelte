<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import HelpTag from "./HelpTag.svelte";
  import { LABEL_TEXT } from "./styles";

  /** Checkbox with its text on one baseline. Bind `checked`, or pass `checked`
   * and `onChange`; the box then keeps showing `checked` if the caller refuses. */
  let { checked = $bindable(false), onChange, label, ariaLabel, help, disabled = false, name, id: givenId, children, class: extra = "" }: {
    checked?: boolean;
    onChange?: (checked: boolean) => void;
    label?: string;
    ariaLabel?: string;
    help?: string;
    disabled?: boolean;
    name?: string;
    id?: string;
    children?: Snippet;
    class?: string;
  } = $props();
  const generatedId = $props.id();
  const id = $derived(givenId ?? generatedId);

  async function change(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const box = event.currentTarget;
    if (!onChange) {
      checked = box.checked;
      return;
    }
    onChange(box.checked);
    await tick();
    box.checked = checked;
  }
</script>

<span class={["flex min-w-0 items-start gap-2", LABEL_TEXT, extra]}>
  <input type="checkbox" {id} {name} {disabled} aria-label={ariaLabel}
    checked={checked}
    onchange={change}
    class="mt-px size-3.5 shrink-0 cursor-pointer rounded accent-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 disabled:cursor-not-allowed" />
  <span class="flex min-w-0 items-center">
    <label for={id} class={["min-w-0 leading-snug", disabled ? "opacity-60" : "cursor-pointer"]}>{#if children}{@render children()}{:else}{label}{/if}</label>{#if help}<HelpTag label={`About ${label}`} tip={help} />{/if}
  </span>
</span>

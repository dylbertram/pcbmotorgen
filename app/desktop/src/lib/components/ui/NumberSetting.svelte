<script lang="ts">
  import type { ComponentProps } from "svelte";
  import Field, { type FieldProps } from "./Field.svelte";
  import NumberField from "./NumberField.svelte";

  /** A settings row holding a number. The accessible name defaults to the label
   * and unit, for example "Air gap (mm)". */
  type Props = Omit<FieldProps, "wide"> & Omit<ComponentProps<typeof NumberField>, "class">;

  let { label, labelExtra, help, helpLabel, helpContent, equation, image, imageAlt, note, noteTone,
    id, unit, ariaLabel, ...number }: Props = $props();
  const generatedId = $props.id();
  const inputId = $derived(id ?? generatedId);
</script>

<Field {label} {labelExtra} {help} {helpLabel} {helpContent} {equation} {image} {imageAlt} {note} {noteTone} for={inputId}>
  <NumberField {...number} id={inputId} {unit} ariaLabel={ariaLabel ?? (unit ? `${label} (${unit})` : label)} />
</Field>

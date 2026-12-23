<script lang="ts" generics="T extends string | number">
  import Field, { type FieldProps } from "./Field.svelte";
  import Select from "./Select.svelte";

  /** A settings row holding a select. */
  let { options, value, onChange, ariaLabel, id, disabled, placeholder, label, ...field }: FieldProps & {
    options: readonly { value: T; label: string; disabled?: boolean }[];
    value: T;
    onChange: (value: T) => void;
    ariaLabel?: string;
    id?: string;
    disabled?: boolean;
    placeholder?: string;
  } = $props();
  const generatedId = $props.id();
  const selectId = $derived(id ?? generatedId);
</script>

<Field {label} {...field} for={selectId}>
  <Select id={selectId} {options} {value} {onChange} {disabled} {placeholder} ariaLabel={ariaLabel ?? label} />
</Field>

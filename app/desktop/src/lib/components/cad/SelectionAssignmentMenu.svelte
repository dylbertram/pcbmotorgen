<script lang="ts">
  import Button from "../ui/Button.svelte";
  import Field from "../ui/Field.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import TextField from "../ui/TextField.svelte";
  import type { Snippet } from "svelte";
  import { ContextMenu, DropdownMenu } from "bits-ui";
  import { ChevronRight, Ellipsis } from "@lucide/svelte";
  import type { CadGeometry } from "../../types";
  import type { CadSelectionTool } from "../../cad/cadSelectionTool.svelte";
  import { cadCoilNames } from "../../cad/cadPreview";

  let { tool, geometry, disabled = false, variant = "context", triggerClass = "",
    destination, onMove, children, passthrough = false }: {
    tool?: CadSelectionTool;
    geometry?: CadGeometry | null;
    disabled?: boolean;
    variant?: "context" | "button";
    triggerClass?: string;
    passthrough?: boolean;
    destination?: { coil: string; layer?: number };
    onMove?: () => void;
    children?: Snippet;
  } = $props();
  const id = $props.id();
  const Menu = $derived(variant === "button" ? DropdownMenu : ContextMenu);
  let open = $state(false);
  let triggerRef = $state<HTMLElement | null>(null);
  let contentRef = $state<HTMLElement | null>(null);
  let coilMenuRef = $state<HTMLElement | null>(null);
  let layerMenuRef = $state<HTMLElement | null>(null);
  let outsideDismissal = false;
  let newCoilOpen = $state(false);
  let coilName = $state("");
  let unavailable = $derived(disabled || !geometry || !tool?.selected.length);
  const menuClass = "z-[150] min-w-44 max-h-[var(--bits-menu-content-available-height)] overflow-y-auto rounded-md border border-slate-700 bg-slate-900 p-1 text-xs text-slate-200 shadow-xl";
  const itemClass = "flex cursor-default items-center justify-between gap-4 rounded px-3 py-2 outline-none data-[highlighted]:bg-slate-800 data-[highlighted]:text-emerald-300 data-[disabled]:opacity-40";
  function dismissOutside(event: PointerEvent) {
    if (!open || !(event.target instanceof Node)) return;
    const target = event.target;
    if ([contentRef, coilMenuRef, layerMenuRef].some((node) => node?.contains(target))) return;
    if (triggerRef?.contains(target) && (variant === "button" || event.button === 2)) return;
    outsideDismissal = true;
    open = false;
  }
  function change(coil: string, layer: string) {
    if (!unavailable) tool?.apply(coil, layer);
  }
  function createCoil(event: SubmitEvent) {
    event.preventDefault();
    if (unavailable || !coilName.trim()) return;
    tool?.apply(coilName, "");
    newCoilOpen = false;
  }
  function focusOpenMenu(event: Event) {
    event.preventDefault();
    const active = contentRef?.ownerDocument.activeElement;
    if (newCoilOpen || (active && [contentRef, coilMenuRef, layerMenuRef].some(node => node?.contains(active)))) return;
    contentRef?.focus();
  }
</script>

<svelte:document onpointerdowncapture={dismissOutside} />

<Menu.Root bind:open onOpenChange={(value) => { if (value) outsideDismissal = false; }}>
  <Menu.Trigger bind:ref={triggerRef} disabled={disabled || !geometry || (!destination && !tool?.selected.length)} class={triggerClass} style={passthrough ? "pointer-events: none" : undefined} aria-label={variant === "button" ? "Selection actions" : undefined} title={variant === "button" ? "Move selected segments to another coil or layer" : undefined}>
    {#if children}{@render children()}{:else}<Ellipsis size={16} aria-hidden="true" />{/if}
  </Menu.Trigger>
  <Menu.Portal>
    <Menu.Content bind:ref={contentRef} preventScroll={false} class={menuClass} aria-label={destination ? "Move selection" : "Selection actions"}
      onOpenAutoFocus={focusOpenMenu}
      onCloseAutoFocus={(event) => { if (outsideDismissal || open || newCoilOpen) { event.preventDefault(); outsideDismissal = false; } }}>
      {#if destination}
        <Menu.Item class={itemClass} disabled={unavailable} onSelect={onMove}>Move to</Menu.Item>
      {:else}
        <Menu.Sub>
          <Menu.SubTrigger class={itemClass} disabled={unavailable}>Move to coil…<ChevronRight size={14} aria-hidden="true" /></Menu.SubTrigger>
          <Menu.Portal>
            <Menu.SubContent bind:ref={coilMenuRef} class={menuClass} aria-label="Move to coil" sideOffset={4}
              onOpenAutoFocus={(event) => event.preventDefault()}>
              {#each geometry ? cadCoilNames(geometry) : [] as coil (coil)}
                <Menu.Item class={itemClass} disabled={unavailable} onSelect={() => change(coil, "")}>{coil}</Menu.Item>
              {/each}
              <Menu.Separator class="my-1 h-px bg-slate-700" />
              <Menu.Item class={itemClass} disabled={unavailable} onSelect={() => { coilName = ""; newCoilOpen = true; }}>New coil…</Menu.Item>
            </Menu.SubContent>
          </Menu.Portal>
        </Menu.Sub>
        <Menu.Sub>
          <Menu.SubTrigger class={itemClass} disabled={unavailable}>Move to layer…<ChevronRight size={14} aria-hidden="true" /></Menu.SubTrigger>
          <Menu.Portal>
            <Menu.SubContent bind:ref={layerMenuRef} class={menuClass} aria-label="Move to layer" sideOffset={4}
              onOpenAutoFocus={(event) => event.preventDefault()}>
              {#each geometry?.layer_z_mm ?? [] as _, layer (layer)}
                <Menu.Item class={itemClass} disabled={unavailable} onSelect={() => change("", String(layer))}>Layer {layer + 1}</Menu.Item>
              {/each}
            </Menu.SubContent>
          </Menu.Portal>
        </Menu.Sub>
      {/if}
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>

<ModalDialog
  bind:open={newCoilOpen}
  size="sm"
  zIndex={161}
  title="Move to new coil"
  description="Copper layers stay unchanged."
  onClose={() => { if (!open) triggerRef?.focus(); }}
>
  <form id={`${id}-new-coil-form`} onsubmit={createCoil}>
    <Field label="Coil name" for={`${id}-coil-name`} wide>
      <TextField id={`${id}-coil-name`} bind:value={coilName} />
    </Field>
  </form>
  {#snippet footer(close)}
    <Button onclick={close}>Cancel</Button>
    <Button variant="primary" type="submit" form={`${id}-new-coil-form`} disabled={unavailable || !coilName.trim()}>Move selection</Button>
  {/snippet}
</ModalDialog>

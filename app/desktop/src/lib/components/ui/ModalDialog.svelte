<script lang="ts">
  import type { Snippet } from "svelte";
  import { Dialog } from "bits-ui";
  import { X } from "@lucide/svelte";
  import { lockDialogScroll } from "../../utils/pageScrollLock";
  import IconButton from "./IconButton.svelte";

  /**
   * The shell of every dialog: title row, scrolling body and button row.
   *
   * A dialog that asks for something puts Cancel and its action in `footer`.
   * A dialog that only shows something sets `closable` for an X in the title
   * row. Use one or the other, not both.
   */
  interface ModalDialogProps {
    open?: boolean;
    onClose?: () => void;
    title: string;
    description?: string;
    /** Blocks Escape and clicks outside while work is running. */
    busy?: boolean;
    closable?: boolean;
    size?: "sm" | "md" | "lg";
    /** Raise above another open dialog. */
    zIndex?: number;
    /** Removes the body padding, for bodies with their own panes. */
    flush?: boolean;
    class?: string;
    /** Opens the dialog from inside, instead of `open`. */
    trigger?: Snippet;
    onOpenAutoFocus?: (event: Event) => void;
    footer?: Snippet<[close: () => void]>;
    children?: Snippet;
  }

  let { open = $bindable(false), onClose, title, description, busy = false, closable = false, size = "md", zIndex = 140,
    flush = false, class: extra = "", trigger, onOpenAutoFocus, footer, children }: ModalDialogProps = $props();
  let overlay = $state<HTMLDivElement | null>(null);
  let panel = $state<HTMLDivElement | null>(null);
  const WIDTHS = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-3xl" };

  $effect(() => {
    if (overlay) return lockDialogScroll(overlay, panel);
  });
  function close(): void {
    if (busy) return;
    open = false;
    onClose?.();
  }
  function holdWhileBusy(event: Event): void {
    if (busy) event.preventDefault();
  }
</script>

<Dialog.Root bind:open onOpenChange={(value) => { if (!value) onClose?.(); }}>
  {@render trigger?.()}
  <Dialog.Portal>
    <Dialog.Overlay bind:ref={overlay} class="fixed inset-0 bg-slate-950/80 backdrop-blur-sm" style={`z-index: ${zIndex}`} />
    <Dialog.Content bind:ref={panel} preventScroll={false} onEscapeKeydown={holdWhileBusy} onInteractOutside={holdWhileBusy} {onOpenAutoFocus}
      style={`z-index: ${zIndex}`}
      class={["fixed left-1/2 top-1/2 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl focus:outline-none", WIDTHS[size], extra]}>
      <header class={["flex shrink-0 items-start justify-between gap-4 px-5 py-3", children && "border-b border-slate-700"]}>
        <div class="min-w-0 space-y-0.5">
          <Dialog.Title class="text-base font-semibold">{title}</Dialog.Title>
          {#if description}<Dialog.Description class="break-words text-xs leading-relaxed text-slate-400">{description}</Dialog.Description>{/if}
        </div>
        {#if closable}<IconButton label="Close" disabled={busy} onclick={close} class="-mr-1.5"><X size={16} aria-hidden="true" /></IconButton>{/if}
      </header>
      {#if children}
        <div data-dialog-body class={["min-h-0 flex-1 overscroll-contain", flush ? "flex flex-col overflow-hidden" : "overflow-y-auto px-5 py-4"]}>
          {@render children()}
        </div>
      {/if}
      {#if footer}
        <footer class={["flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 py-3", children && "border-t border-slate-700"]}>{@render footer(close)}</footer>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

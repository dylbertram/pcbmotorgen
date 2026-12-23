<script lang="ts">
  import ModalDialog from "../ui/ModalDialog.svelte";
  import { GUIDE_TABS } from "../../guide/docs";

  let { onClose }: { onClose: () => void } = $props();

  let open = $state(true);
  let activeTabId = $state(GUIDE_TABS[0]?.id ?? "authoring");
  // Bits parts bind `ref` with a `null` fallback — the binding variables
  // must not be `undefined` or Svelte rejects it (props_invalid_value).

  const activeTab = $derived(
    GUIDE_TABS.find((tab) => tab.id === activeTabId) ?? GUIDE_TABS[0],
  );

  function selectTab(id: string): void {
    activeTabId = id;
  }

  // The guide panel can scroll while both dialogs keep the page locked.
</script>

<!-- Escape closes only this topmost dialog: Bits UI tracks dialog layers
     globally, so the upload dialog underneath stays open. -->
<ModalDialog bind:open {onClose} closable size="lg" flush zIndex={160} title="How to write a routing plugin">
  <!-- Tabs -->
  <div
    role="tablist"
    aria-label="Guide sections"
    class="flex gap-1 overflow-x-auto border-b border-slate-700 px-3 pt-2"
  >
    {#each GUIDE_TABS as tab (tab.id)}
      <button
        type="button"
        role="tab"
        id="guide-tab-{tab.id}"
        aria-selected={tab.id === activeTabId}
        aria-controls="guide-panel"
        onclick={() => selectTab(tab.id)}
        class="whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-xs font-semibold transition-colors
          {tab.id === activeTabId
          ? 'border-emerald-500 text-emerald-300'
          : 'border-transparent text-slate-400 hover:text-slate-100'}"
      >
        {tab.label}
      </button>
    {/each}
  </div>

  <!-- Scrollable guide body -->
  <div
    id="guide-panel"
    role="tabpanel"
    aria-labelledby="guide-tab-{activeTab?.id ?? 'authoring'}"
    class="guide-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4"
  >
    {@html activeTab?.html ?? ""}
  </div>
  {#snippet footer()}
    <p class="mr-auto text-[11px] text-slate-400" role="note">
      Bundled at build time from <code>crates/pcbmotorgen-routing/docs</code>, the same documents that define the plugin contract.
    </p>
  {/snippet}
</ModalDialog>

<style>
  /*
   * Colors below are the default-Tailwind palette values (the tokens the
   * rest of the app uses via utility classes), inlined as hex so this block
   * does not depend on theme() resolution inside a Svelte <style> block.
   *
   * Typography for the markdown rendered from the crate docs. The content
   * is injected with {@html}, so the element selectors are :global — the
   * container itself stays scoped.
   */
  .guide-body {
    font-size: 0.8125rem;
    line-height: 1.55;
    color: #cbd5e1;
  }

  .guide-body :global(h1),
  .guide-body :global(h2),
  .guide-body :global(h3),
  .guide-body :global(h4) {
    color: #f1f5f9;
    font-weight: 600;
    margin: 1.25rem 0 0.5rem;
    line-height: 1.3;
  }

  .guide-body :global(h1) {
    font-size: 1.05rem;
    margin-top: 0;
  }

  .guide-body :global(h2) {
    font-size: 0.95rem;
    padding-bottom: 0.25rem;
    border-bottom: 1px solid #334155;
  }

  .guide-body :global(h3) {
    font-size: 0.875rem;
  }

  .guide-body :global(h4) {
    font-size: 0.8125rem;
  }

  .guide-body :global(p) {
    margin: 0.6rem 0;
  }

  .guide-body :global(a) {
    color: #34d399;
    text-decoration: underline;
  }

  .guide-body :global(ul),
  .guide-body :global(ol) {
    margin: 0.5rem 0;
    padding-left: 1.4rem;
  }

  .guide-body :global(ul) {
    list-style: disc;
  }

  .guide-body :global(ol) {
    list-style: decimal;
  }

  .guide-body :global(li) {
    margin: 0.25rem 0;
  }

  .guide-body :global(li input[type="checkbox"]) {
    margin-right: 0.35rem;
    vertical-align: middle;
  }

  .guide-body :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
    font-size: 0.75rem;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 0.25rem;
    padding: 0.05rem 0.3rem;
    color: #e2e8f0;
  }

  .guide-body :global(pre) {
    margin: 0.75rem 0;
    padding: 0.75rem 0.9rem;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 0.375rem;
    overflow-x: auto;
  }

  .guide-body :global(pre code) {
    background: transparent;
    border: none;
    padding: 0;
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .guide-body :global(.md-link-ref) {
    color: #94a3b8;
  }

  .guide-body :global(blockquote) {
    margin: 0.75rem 0;
    padding: 0.25rem 0.9rem;
    border-left: 3px solid #f59e0b;
    background: rgba(245, 158, 11, 0.1);
    border-radius: 0 0.25rem 0.25rem 0;
  }

  .guide-body :global(blockquote p) {
    margin: 0.35rem 0;
    color: #fde68a;
  }

  .guide-body :global(table) {
    width: 100%;
    margin: 0.75rem 0;
    border-collapse: collapse;
    font-size: 0.72rem;
    display: block;
    overflow-x: auto;
  }

  .guide-body :global(th),
  .guide-body :global(td) {
    border: 1px solid #334155;
    padding: 0.3rem 0.55rem;
    text-align: left;
    vertical-align: top;
  }

  .guide-body :global(th) {
    background: #0f172a;
    color: #f1f5f9;
    font-weight: 600;
  }

  .guide-body :global(hr) {
    margin: 1rem 0;
    border: none;
    border-top: 1px solid #334155;
  }
</style>

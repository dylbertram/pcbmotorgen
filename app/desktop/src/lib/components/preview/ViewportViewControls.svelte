<script lang="ts">
  import Segmented from "../ui/Segmented.svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import { applyViewMenuAction, VIEW_MENU_GROUPS } from "../../menu/viewMenu";
  let { view }: { view: CoilPreviewViewState; fields?: boolean } = $props();

  const options = $derived(VIEW_MENU_GROUPS[0].map(({ id, value, label }) => ({
    id,
    value: String(value),
    label,
    ariaLabel: label.replace("&", "and"),
  })));
  function choose(value: string): void {
    const option = options.find((item) => item.value === value);
    if (option) applyViewMenuAction(view, option.id);
  }
</script>

<Segmented label="Viewport view" class="shadow-sm" {options} value={view.viewMode} onChange={choose} />

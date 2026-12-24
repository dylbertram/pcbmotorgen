<script lang="ts">
  import { untrack } from "svelte";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import { initialPcbStackup, validatePcbStackup, pcbStackupHeightsMm } from "../../../pcb/pcbStackup";
  import Button from "../../ui/Button.svelte";
  import Checkbox from "../../ui/Checkbox.svelte";
  import Field from "../../ui/Field.svelte";
  import Notice from "../../ui/Notice.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import Disclosure from "../../ui/Disclosure.svelte";
  import CopperPanel from "./CopperPanel.svelte";
  let { config }: { config: ConfigStore } = $props();
  let error = $state("");
  let layersOpen = $state(untrack(() => config.pcb_stackup_mm !== null));
  const stack = $derived(config.pcb_stackup_mm);
  const validation = $derived.by(() => {
    if (!stack) return "";
    try { validatePcbStackup(stack, config.num_layers); return ""; } catch (e) { return String(e instanceof Error ? e.message : e); }
  });
  const heights = $derived(stack && !validation ? pcbStackupHeightsMm(stack) : []);
  function enable() {
    try { config.pcb_stackup_mm = initialPcbStackup(config.num_layers, config.pcb_thickness_mm, config.drive.outer_copper_oz, config.drive.inner_copper_oz); error = ""; }
    catch { error = "PCB thickness must exceed total copper thickness. Increase PCB thickness or lower copper weight."; }
  }
  function disable() {
    const total = config.pcb_thickness_mm;
    config.pcb_stackup_mm = null; config.pcb_thickness_mm = total; error = "";
  }
  function change(kind: "copper_mm" | "dielectric_mm", index: number, value: number) {
    if (!stack) return;
    config.pcb_stackup_mm = { ...stack, [kind]: stack[kind].map((old, i) => i === index ? value : old) };
  }
</script>

<section aria-label="PCB layers" class="min-w-0 space-y-2">
  {#if stack}
    <Field label="PCB thickness">
      <output aria-label="PCB thickness (mm)" class="block pr-2 text-right font-mono text-xs tabular-nums text-slate-100">{Number(config.pcb_thickness_mm.toPrecision(6))} mm</output>
    </Field>
  {:else}
    <div class="settings-grid">
      <NumberSetting id="pcb-thickness" label="PCB thickness" unit="mm" value={config.pcb_thickness_mm} min={0.1} step={0.1}
        deferCommit onCommit={(value) => (config.pcb_thickness_mm = value)} />
    </div>
    <CopperPanel {config} />
  {/if}
  <Disclosure title="Individual PCB layers" bind:open={layersOpen}>
    <Checkbox label="Define each layer thickness" checked={!!stack} onChange={(on) => on ? enable() : disable()}
      help="Layer 1 is top. Copper and dielectric sum to PCB thickness and override imported Z positions. Solder mask is separate." />
    {#if stack && !validation}
      <ol aria-label="PCB stackup from top to bottom" class="space-y-1.5">
        {#each stack.copper_mm as thickness, i (i)}
          <li class="space-y-1">
            <NumberSetting label={`Layer ${i + 1} copper`} unit="µm" value={Number((thickness * 1000).toPrecision(6))} min={1} step={1}
              ariaLabel={`Layer ${i + 1} copper thickness (µm)`} onCommit={(value) => change("copper_mm", i, value / 1000)}>
              {#snippet labelExtra()}<span class="block font-mono text-[11px] tabular-nums text-slate-400">Center {heights[i].toFixed(4)} mm</span>{/snippet}
            </NumberSetting>
            {#if i < stack.dielectric_mm.length}
              <div class="border-l-2 border-slate-700/70 pl-2.5">
                <NumberSetting label={`Dielectric ${i + 1}`} unit="mm" value={Number(stack.dielectric_mm[i].toFixed(4))} min={.001} step={.01}
                  ariaLabel={`Dielectric ${i + 1} thickness (mm)`} onCommit={(value) => change("dielectric_mm", i, value)} />
              </div>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </Disclosure>
  {#if validation}
    <Notice level="error"><p>{validation}</p></Notice>
    <Button onclick={enable}>Reset for {config.num_layers} layers</Button>
  {/if}
  {#if error}<Notice level="error"><p>{error}</p></Notice>{/if}
</section>

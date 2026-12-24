<script lang="ts">
  import { tick } from "svelte";
  import type { ConfigStore } from "../../../stores/config.svelte";
  import {
    BACKPLANE_MAX_BSAT_T,
    BACKPLANE_MAX_MU_R,
    BACKPLANE_MAX_THICKNESS_M,
    BACKPLANE_MAX_LAYERS,
    HOUSING_MAX_THICKNESS_M,
    HOUSING_MAX_GAP_M,
    isSupportedHousingMaterial,
    DEFAULT_HOUSING,
    HOUSING_MATERIAL_OPTIONS,
    LAYER_DEFAULT_BSAT_T,
    LAYER_DEFAULT_MU_R,
    LAYER_MATERIAL_OPTIONS,
    SILICON_STEEL_PWM_LIMIT_HZ,
    layerMaterialLabel,
    newLayer,
    type BackplaneAnalysis,
    type BackplaneLayer,
    type HousingMaterial,
    type HousingSpec,
    type LayerMaterial,
  } from "../../../types/backplane";
  import type { DriveBackplane } from "../../../types/drive";
  import { backplaneAlerts } from "../../../constraints/backplaneAlerts";
  import { dropIndex, moveItem } from "../../../utils/reorder";
  import { ArrowDown, ArrowUp, Ellipsis, GripVertical } from "@lucide/svelte";
  import { FOCUS_RING } from "../../ui/styles";
  import Button from "../../ui/Button.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import Notice from "../../ui/Notice.svelte";
  import NumberField from "../../ui/NumberField.svelte";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import Select from "../../ui/Select.svelte";
  import SelectSetting from "../../ui/SelectSetting.svelte";
  import StackupDimensions from "./StackupDimensions.svelte";
  import PcbStackupEditor from "./PcbStackupEditor.svelte";

  /**
   * The stack from magnets to housing: settings only. Results are in the
   * simulation dock. Every edit replaces `config.backplane` (and its layer
   * array) instead of mutating it, so dependents see one change per edit.
   */
  let { config, backplaneAnalysis = null, driveBackplane = null, onShowResults }: {
    config: ConfigStore;
    /** Output of the last simulation run. Null until a run has a backplane. */
    backplaneAnalysis?: BackplaneAnalysis | null;
    /** Eddy-current results of the last driver analysis, if any. */
    driveBackplane?: DriveBackplane | null;
    onShowResults?: () => void;
  } = $props();

  // The store holds metres and the fields show millimetres. Rounding trims
  // float noise (0.35e-3 * 1e3 is not exactly 0.35).
  const toMm = (m: number) => Number((m * 1e3).toPrecision(12));
  const toM = (mm: number) => mm / 1e3;
  const id = $props.id();

  const layers = $derived(config.backplane?.layers ?? []);
  const housing = $derived(config.backplane?.housing ?? null);
  const alerts = $derived(backplaneAlerts(config.backplane, backplaneAnalysis, driveBackplane));
  /** Which layers show their options, in layer order. */
  let expanded = $state<boolean[]>([]);

  const housingOptions = $derived<{ value: HousingMaterial | "off"; label: string; disabled?: boolean }[]>([
    { value: "off", label: "Off" },
    ...(housing && !isSupportedHousingMaterial(housing.material)
      ? [{ value: housing.material, label: `${housing.material} (unsupported)`, disabled: true }] : []),
    ...HOUSING_MATERIAL_OPTIONS,
  ]);

  const isMagnetic = (material: LayerMaterial) => LAYER_DEFAULT_BSAT_T[material] !== null;

  // Silicon steel loses efficiency at high switching frequency. This checks
  // the PWM frequency from DriveSettings. Keep SILICON_STEEL_PWM_LIMIT_HZ in
  // sync with the Rust source (crates/pcbmotorgen-simulation/src/backplane/mod.rs).
  const siliconSteelAtHighPwm = $derived(
    layers.some((layer) => layer.material === "silicon_steel") && config.drive.pwm_hz > SILICON_STEEL_PWM_LIMIT_HZ);

  /** A stack without layers or housing is saved as no backplane. */
  function setStack(nextLayers: BackplaneLayer[], nextHousing: HousingSpec | null) {
    config.backplane = nextLayers.length || nextHousing ? { layers: nextLayers, housing: nextHousing } : null;
  }

  function patchLayer(index: number, patch: Partial<BackplaneLayer>) {
    setStack(layers.map((layer, i) => (i === index ? { ...layer, ...patch } : layer)), housing);
  }

  function moveLayer(from: number, to: number) {
    if (from === to || to < 0 || to >= layers.length) return;
    expanded = moveItem(layers.map((_, i) => !!expanded[i]), from, to);
    moved = `${layerMaterialLabel(layers[from].material)} is now layer ${to + 1} of ${layers.length}.`;
    setStack(moveItem(layers, from, to), housing);
  }

  let list = $state<HTMLOListElement | null>(null);
  /** Read out after a move. */
  let moved = $state("");
  /** The drag in progress. The stack itself changes once, on release. */
  let drag = $state<{ pointer: number; from: number; to: number; startY: number; dy: number; rows: { top: number; height: number }[] } | null>(null);

  // Measured from the list, so scrolling the panel during a drag is harmless.
  const pointerY = (event: PointerEvent) => event.clientY - (list?.getBoundingClientRect().top ?? 0);

  function startDrag(event: PointerEvent & { currentTarget: HTMLElement }, from: number) {
    if (event.button !== 0 || drag || !list) return;
    const top = list.getBoundingClientRect().top;
    const rows = [...list.children].map((row) => { const box = row.getBoundingClientRect(); return { top: box.top - top, height: box.height }; });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, from, to: from, startY: pointerY(event), dy: 0, rows };
  }
  function moveDrag(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const last = drag.rows[drag.rows.length - 1], row = drag.rows[drag.from];
    // The row stays inside the list.
    const dy = Math.max(-row.top, Math.min(last.top + last.height - row.top - row.height, pointerY(event) - drag.startY));
    drag = { ...drag, dy, to: dropIndex(drag.rows, drag.from, dy) };
  }
  function endDrag(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const { from, to } = drag;
    drag = null;
    moveLayer(from, to);
  }
  /** How far a row is drawn from its place while dragging. */
  function rowShift(index: number): number {
    if (!drag) return 0;
    const { from, to, rows, dy } = drag;
    if (index === from) return dy;
    const step = rows[from].height + (rows[1].top - rows[0].top - rows[0].height);
    if (index > from && index <= to) return -step;
    return index < from && index >= to ? step : 0;
  }
  async function handleKey(event: KeyboardEvent, index: number) {
    const to = event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : -1;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (drag || to < 0 || to >= layers.length) return;
    moveLayer(index, to);
    await tick();
    list?.querySelectorAll<HTMLElement>("[data-layer-handle]")[to]?.focus();
  }

  function removeLayer(index: number) {
    expanded = layers.map((_, i) => !!expanded[i]).filter((_, i) => i !== index);
    setStack(layers.filter((_, i) => i !== index), housing);
  }

  function addLayer() {
    if (layers.length < BACKPLANE_MAX_LAYERS) setStack([...layers, newLayer("mn_zn_ferrite")], housing);
  }

  function setHousing(material: HousingMaterial | "off") {
    setStack(layers, material === "off" ? null : { ...(housing ?? DEFAULT_HOUSING), material });
  }

  function patchHousing(patch: Partial<HousingSpec>) {
    if (housing) setStack(layers, { ...housing, ...patch });
  }
</script>

<svelte:window onkeydowncapture={(event) => {
  if (!drag || event.key !== "Escape") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  drag = null;
}} />

<section id="backplane-heading" aria-label="Stackup" class="space-y-3">
  <StackupDimensions {config} />

  <PcbStackupEditor {config} />

  <PanelSection title="Backplane"
    help={`Layers below the PCB, top to bottom (up to ${BACKPLANE_MAX_LAYERS}, max 2 mm each; for flexible ferrite, enter ferrite thickness only, excluding adhesive and cover film). Fundamental-field model with saturation and eddy currents; assumes infinite layers and excludes edge effects, hysteresis, and core losses.`}>
    {#snippet actions()}
      <Button variant="link" disabled={layers.length >= BACKPLANE_MAX_LAYERS} onclick={addLayer}>Add layer</Button>
    {/snippet}

    {#if layers.length}
      <ol bind:this={list} class="space-y-2" aria-label="Backplane layers, from the PCB downward">
        {#each layers as layer, i (i)}
          <li class={["space-y-2", drag && (drag.from === i ? "relative z-10 rounded-md bg-slate-800 shadow-lg shadow-black/40" : "transition-transform motion-reduce:transition-none")]}
            style:transform={drag ? `translateY(${rowShift(i)}px)` : undefined}>
            <div class="flex items-center gap-1.5">
              {#if layers.length > 1}
                <button type="button" data-layer-handle aria-label={`Reorder layer ${i + 1}`} title="Drag to reorder, or use the arrow keys"
                  class={["flex h-7 shrink-0 touch-none select-none items-center rounded font-mono text-[11px] text-slate-400 hover:text-slate-100", FOCUS_RING, drag ? "cursor-grabbing" : "cursor-grab"]}
                  onpointerdown={(event) => startDrag(event, i)} onpointermove={moveDrag} onpointerup={endDrag}
                  onpointercancel={() => (drag = null)} onlostpointercapture={() => (drag = null)} onkeydown={(event) => void handleKey(event, i)}>
                  <GripVertical size={14} aria-hidden="true" />{i + 1}
                </button>
              {:else}
                <span class="w-3 shrink-0 font-mono text-[11px] text-slate-400" aria-hidden="true">{i + 1}</span>
              {/if}
              <Select class="min-w-0 flex-1" ariaLabel={`Layer ${i + 1} material`} options={LAYER_MATERIAL_OPTIONS} value={layer.material}
                onChange={(material) => patchLayer(i, { material, mu_r: null, bsat_t: null })} />
              <div class="w-20 shrink-0">
                <NumberField value={toMm(layer.thickness_m)} min={0.01} max={BACKPLANE_MAX_THICKNESS_M * 1e3} step={0.05} unit="mm"
                  ariaLabel={`Layer ${i + 1} thickness (mm)`} onCommit={(mm) => patchLayer(i, { thickness_m: toM(mm) })} />
              </div>
              <IconButton label={`Layer ${i + 1} options`} aria-expanded={!!expanded[i]} aria-controls={`${id}-layer-${i}`}
                onclick={() => (expanded[i] = !expanded[i])}><Ellipsis size={14} aria-hidden="true" /></IconButton>
            </div>
            {#if expanded[i]}
              <div id={`${id}-layer-${i}`} class="space-y-2 border-l-2 border-slate-700 pl-3">
                {#if isMagnetic(layer.material)}
                  <NumberSetting label="Permeability μr" value={layer.mu_r ?? LAYER_DEFAULT_MU_R[layer.material]} min={1} max={BACKPLANE_MAX_MU_R} step={10}
                    ariaLabel={`Layer ${i + 1} relative permeability`} onCommit={(mu) => patchLayer(i, { mu_r: mu })} />
                  <NumberSetting label="Saturation Bsat" unit="T" value={layer.bsat_t ?? LAYER_DEFAULT_BSAT_T[layer.material] ?? 0} min={0.01} max={BACKPLANE_MAX_BSAT_T} step={0.01}
                    ariaLabel={`Layer ${i + 1} saturation flux density (T)`} onCommit={(bsat) => patchLayer(i, { bsat_t: bsat })} />
                {/if}
                <div class="flex flex-wrap items-center gap-1.5">
                  {#if layer.mu_r != null || layer.bsat_t != null}
                    <Button variant="link" aria-label={`Use typical values for layer ${i + 1}`} onclick={() => patchLayer(i, { mu_r: null, bsat_t: null })}>Use typical values</Button>
                  {:else if isMagnetic(layer.material)}
                    <span class="text-[11px] text-slate-400">Typical values</span>
                  {/if}
                  <div class="ml-auto flex items-center gap-1">
                    {#if layers.length > 1}
                      <IconButton label={`Move layer ${i + 1} up`} disabled={i === 0} onclick={() => moveLayer(i, i - 1)}><ArrowUp size={14} aria-hidden="true" /></IconButton>
                      <IconButton label={`Move layer ${i + 1} down`} disabled={i === layers.length - 1} onclick={() => moveLayer(i, i + 1)}><ArrowDown size={14} aria-hidden="true" /></IconButton>
                    {/if}
                    <Button variant="danger" aria-label={`Remove layer ${i + 1}`} onclick={() => removeLayer(i)}>Remove</Button>
                  </div>
                </div>
              </div>
            {/if}
          </li>
        {/each}
      </ol>
      <p role="status" class="sr-only">{moved}</p>
    {/if}
    {#if siliconSteelAtHighPwm}
      <Notice level="warning">
        Silicon steel losses rise above {SILICON_STEEL_PWM_LIMIT_HZ / 1e3} kHz PWM and are only partly modeled. Use ferrite or SMC instead.
      </Notice>
    {/if}

    <SelectSetting label="Housing" ariaLabel="Housing material" options={housingOptions} value={housing?.material ?? "off"} wide onChange={setHousing} />
    {#if housing}
      <NumberSetting label="Housing wall" unit="mm" value={toMm(housing.thickness_m)} min={0.1} max={HOUSING_MAX_THICKNESS_M * 1e3} step={0.1}
        ariaLabel="Housing wall thickness (mm)" onCommit={(mm) => patchHousing({ thickness_m: toM(mm) })} />
      <NumberSetting label={layers.length ? "Gap to backplane" : "Gap to PCB"} unit="mm" value={toMm(housing.gap_m)} min={0} max={HOUSING_MAX_GAP_M * 1e3} step={0.1}
        ariaLabel={`Housing gap to ${layers.length ? "backplane" : "PCB"} (mm)`} onCommit={(mm) => patchHousing({ gap_m: toM(mm) })} />
    {/if}

    {#if config.backplane}
      {#if alerts.length}
        <Notice level="warning">{#each alerts as alert (alert)}<p>{alert}</p>{/each}</Notice>
      {/if}
      {#if onShowResults}<Button variant="link" onclick={onShowResults}>View backplane results</Button>{/if}
    {/if}
  </PanelSection>
</section>

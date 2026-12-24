<script lang="ts">
  import { onDestroy } from "svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import {
    DEFAULT_ISO_DIRECTION,
    VIEW_FACES,
    projectViewCube,
    type AxisCamera,
    type OrthoView,
  } from "../../visualization/viewCube";

  let {
    view,
    camera = null,
    compact = false,
    onOrbit,
  }: {
    view: CoilPreviewViewState;
    camera?: AxisCamera | null;
    compact?: boolean;
    onOrbit?: (dTheta: number, dPhi: number) => void;
    fields?: boolean;
  } = $props();

  const cubeSize = $derived(compact ? 72 : 88);
  const projection = $derived(projectViewCube(view.viewMode, camera, cubeSize));
  const faceById = $derived(new Map(projection.faces.map((face) => [face.id, face])));
  const chevronById = $derived(new Map(projection.chevrons.map((chevron) => [chevron.id, chevron])));

  let hoveredFace = $state<OrthoView | null>(null);
  let focusedFace = $state<OrthoView | null>(null);
  let hoveredCorner = $state<string | null>(null);
  let dragging = $state(false);
  let suppressClick = false;
  let clearSuppressTimer: ReturnType<typeof setTimeout> | null = null;
  let dragState: { pointerId: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null = null;

  function endDrag(): void {
    if (!dragState) return;
    const wasMoved = dragState.moved;
    dragState = null;
    dragging = false;
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerup", handlePointerUp);
    window.removeEventListener("pointercancel", handlePointerUp);
    if (wasMoved) {
      if (clearSuppressTimer) clearTimeout(clearSuppressTimer);
      clearSuppressTimer = setTimeout(() => {
        suppressClick = false;
        clearSuppressTimer = null;
      }, 0);
    }
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !onOrbit) return;
    if (event.pointerType === "touch" && !event.isPrimary) {
      endDrag();
      return;
    }
    dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const dxTotal = event.clientX - dragState.startX;
    const dyTotal = event.clientY - dragState.startY;
    if (!dragState.moved) {
      if (Math.hypot(dxTotal, dyTotal) <= 4) return;
      dragState.moved = true;
      suppressClick = true;
      dragging = true;
      hoveredFace = null;
      focusedFace = null;
      hoveredCorner = null;
      if (view.viewMode !== "iso") view.startOrbitFromCurrent();
    }
    const dx = event.clientX - dragState.lastX;
    const dy = event.clientY - dragState.lastY;
    dragState.lastX = event.clientX;
    dragState.lastY = event.clientY;
    onOrbit?.(dx * 0.014, dy * 0.014);
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    endDrag();
  }

  onDestroy(() => {
    endDrag();
    if (clearSuppressTimer) clearTimeout(clearSuppressTimer);
  });

  function handleFaceFocus(id: OrthoView, event: FocusEvent & { currentTarget: HTMLButtonElement }): void {
    hoveredFace = id;
    if (event.currentTarget.matches(":focus-visible")) {
      focusedFace = id;
    }
  }

  function handleFaceBlur(id: OrthoView): void {
    if (hoveredFace === id) hoveredFace = null;
    if (focusedFace === id) focusedFace = null;
  }

  function handleFaceKeyDown(id: OrthoView, event: KeyboardEvent & { currentTarget: HTMLButtonElement }): void {
    if (event.currentTarget.matches(":focus-visible")) {
      focusedFace = id;
    }
  }

  function chooseFace(id: OrthoView): void {
    if (suppressClick) return;
    view.chooseViewMode(id);
  }

  function chooseCorner(direction: [number, number, number]): void {
    if (suppressClick) return;
    view.chooseIsoView(direction);
  }

  function choose3d(): void {
    if (view.viewMode === "iso") {
      view.chooseIsoView(DEFAULT_ISO_DIRECTION);
    } else {
      view.chooseViewMode("iso");
    }
  }
</script>

<div
  class="view-cube"
  class:compact
  class:dragging
  role="group"
  aria-label="Viewport view"
  data-view={view.viewMode}
  style:--cube-size={`${cubeSize}px`}
>
  <div class="cube-stage" role="presentation" onpointerdown={handlePointerDown}>
    <svg
      viewBox={`0 0 ${cubeSize} ${cubeSize}`}
      class="cube-svg"
      aria-hidden="true"
      data-view={view.viewMode}
    >
      {#each projection.axes.filter((axis) => !axis.inFront) as axis (axis.name)}
        <g
          data-axis={axis.name}
          data-direction={JSON.stringify([axis.x, axis.y, axis.depth])}
          style:color={`var(--axis-${axis.name.toLowerCase()})`}
          class="axis-group axis-back"
        >
          <line x1={axis.x1} y1={axis.y1} x2={axis.x2} y2={axis.y2} />
          <text x={axis.lx} y={axis.ly} dominant-baseline="central">{axis.name}</text>
        </g>
      {/each}

      {#each projection.faces as face (face.id)}
        {@const active = view.viewMode === face.id}
        {@const hovered = hoveredFace === face.id}
        <g class="cube-face" class:active class:hovered data-shade={face.shade} data-face={face.id}>
          <polygon points={face.points} />
          {#if face.showText}
            <text transform={face.textTransform} text-anchor="middle" dominant-baseline="central">
              {face.shortLabel}
            </text>
          {/if}
        </g>
      {/each}

      {#each projection.chevrons as chevron (chevron.id)}
        <polygon
          class="cube-chevron"
          class:hovered={hoveredFace === chevron.id}
          points={chevron.points}
        />
      {/each}

      {#each projection.axes.filter((axis) => axis.inFront) as axis (axis.name)}
        <g
          data-axis={axis.name}
          data-direction={JSON.stringify([axis.x, axis.y, axis.depth])}
          style:color={`var(--axis-${axis.name.toLowerCase()})`}
          class="axis-group"
        >
          <line x1={axis.x1} y1={axis.y1} x2={axis.x2} y2={axis.y2} />
          <text x={axis.lx} y={axis.ly} dominant-baseline="central">{axis.name}</text>
        </g>
      {/each}

      {#each projection.corners as corner (corner.id)}
        <rect
          class="cube-corner-dot"
          class:hovered={hoveredCorner === corner.id}
          x={corner.x - (hoveredCorner === corner.id ? 3.5 : 2.25)}
          y={corner.y - (hoveredCorner === corner.id ? 3.5 : 2.25)}
          width={hoveredCorner === corner.id ? 7 : 4.5}
          height={hoveredCorner === corner.id ? 7 : 4.5}
          rx="1.5"
        />
      {/each}

      {#if focusedFace}
        {@const focused = faceById.get(focusedFace)}
        {#if focused}
          <g class="cube-focus-ring" data-focused-face={focused.id}>
            <polygon class="cube-focus-halo" points={focused.points} />
            <polygon class="cube-focus-stroke" points={focused.points} />
          </g>
        {/if}
      {/if}
    </svg>

    {#each VIEW_FACES as meta (meta.id)}
      {@const face = faceById.get(meta.id)}
      {@const chevron = !face ? chevronById.get(meta.id) : undefined}
      <button
        type="button"
        class={face ? "hit-face" : chevron ? "hit-chevron" : "occluded-chip"}
        aria-label={meta.label}
        aria-pressed={view.viewMode === meta.id}
        title={`${meta.label} view`}
        style:left={face ? `${face.box.left}px` : chevron ? `${chevron.x - 9}px` : undefined}
        style:top={face ? `${face.box.top}px` : chevron ? `${chevron.y - 9}px` : undefined}
        style:width={face ? `${face.box.width}px` : undefined}
        style:height={face ? `${face.box.height}px` : undefined}
        style:clip-path={face ? face.clipPath : undefined}
        onmouseenter={() => { if (face || chevron) hoveredFace = meta.id; }}
        onmouseleave={() => { if (hoveredFace === meta.id) hoveredFace = null; }}
        onfocus={(event) => handleFaceFocus(meta.id, event)}
        onblur={() => handleFaceBlur(meta.id)}
        onkeydown={(event) => handleFaceKeyDown(meta.id, event)}
        onclick={() => chooseFace(meta.id)}
      >{!face && !chevron ? meta.shortLabel : ""}</button>
    {/each}

    {#each projection.corners as corner (corner.id)}
      <button
        type="button"
        tabindex="-1"
        class="hit-corner"
        aria-label={corner.label}
        title={corner.label}
        style:left={`${corner.x - 7}px`}
        style:top={`${corner.y - 7}px`}
        onmouseenter={() => (hoveredCorner = corner.id)}
        onmouseleave={() => { if (hoveredCorner === corner.id) hoveredCorner = null; }}
        onclick={() => chooseCorner(corner.direction)}
      ></button>
    {/each}
  </div>

  <button
    type="button"
    class="cube-3d-btn"
    aria-label="3D"
    aria-pressed={view.viewMode === "iso"}
    title={view.viewMode === "iso" ? "Reset angled 3D view" : "Switch to angled 3D view"}
    onclick={choose3d}
  >3D</button>
</div>

<style>
  .view-cube {
    --axis-x: #f87171;
    --axis-y: #34d399;
    --axis-z: #60a5fa;
    --cube-face-0: rgb(var(--slate-800) / 0.94);
    --cube-face-1: rgb(var(--slate-900) / 0.94);
    --cube-face-2: rgb(var(--slate-950) / 0.94);
    --cube-face-hover: rgb(var(--slate-700) / 0.96);
    --cube-face-active: rgb(16 185 129 / 0.22);
    --cube-stroke: rgb(var(--slate-600));
    --cube-stroke-active: #34d399;
    --cube-text: rgb(var(--slate-200));
    --cube-text-active: #6ee7b7;
    --cube-chevron: rgb(var(--slate-400));
    --cube-chevron-hover: #34d399;
    --cube-corner: rgb(var(--slate-500) / 0.75);
    --cube-corner-hover: #34d399;
    --cube-focus-halo: rgb(2 6 23 / 0.95);
    --cube-focus-stroke: #34d399;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    width: var(--cube-size);
    pointer-events: none;
    user-select: none;
    touch-action: none;
  }

  :global(:root[data-theme="light"]) .view-cube {
    --axis-x: #b91c1c;
    --axis-y: #047857;
    --axis-z: #1d4ed8;
    --cube-face-0: rgb(255 255 255 / 0.96);
    --cube-face-1: rgb(241 245 249 / 0.96);
    --cube-face-2: rgb(226 232 240 / 0.96);
    --cube-face-hover: rgb(226 232 240 / 0.98);
    --cube-face-active: rgb(16 185 129 / 0.16);
    --cube-stroke: rgb(148 163 184);
    --cube-stroke-active: #047857;
    --cube-text: #0f172a;
    --cube-text-active: #047857;
    --cube-chevron: #64748b;
    --cube-chevron-hover: #047857;
    --cube-corner: rgb(100 116 139 / 0.7);
    --cube-corner-hover: #047857;
    --cube-focus-halo: rgb(255 255 255 / 0.96);
    --cube-focus-stroke: #059669;
  }

  .cube-stage {
    position: relative;
    width: var(--cube-size);
    height: var(--cube-size);
    pointer-events: auto;
    cursor: grab;
  }
  .view-cube.dragging .cube-stage {
    cursor: grabbing;
  }

  .cube-svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .cube-face polygon {
    stroke: var(--cube-stroke);
    stroke-width: 1;
    stroke-linejoin: round;
    transition: fill 120ms ease, stroke 120ms ease;
  }
  .cube-face[data-shade="0"] polygon { fill: var(--cube-face-0); }
  .cube-face[data-shade="1"] polygon { fill: var(--cube-face-1); }
  .cube-face[data-shade="2"] polygon { fill: var(--cube-face-2); }
  .cube-face.hovered polygon {
    fill: var(--cube-face-hover);
    stroke: var(--cube-stroke-active);
  }
  .cube-face.active polygon {
    fill: var(--cube-face-active);
    stroke: var(--cube-stroke-active);
    stroke-width: 1.5;
  }

  .cube-face text {
    fill: var(--cube-text);
    font: 600 10.5px var(--font-sans, sans-serif);
    letter-spacing: 0.01em;
    pointer-events: none;
  }
  .compact .cube-face text {
    font-size: 9px;
  }
  .cube-face.active text {
    fill: var(--cube-text-active);
  }

  .cube-chevron {
    fill: var(--cube-chevron);
    transition: fill 120ms ease;
  }
  .cube-chevron.hovered {
    fill: var(--cube-chevron-hover);
  }

  .cube-corner-dot {
    fill: var(--cube-corner);
    transition: fill 120ms ease;
  }
  .cube-corner-dot.hovered {
    fill: var(--cube-corner-hover);
  }

  .cube-focus-ring {
    pointer-events: none;
  }
  .cube-focus-halo {
    fill: none;
    stroke: var(--cube-focus-halo);
    stroke-width: 5;
    stroke-linejoin: round;
  }
  .cube-focus-stroke {
    fill: none;
    stroke: var(--cube-focus-stroke);
    stroke-width: 2.5;
    stroke-linejoin: round;
  }

  .axis-group {
    fill: currentColor;
    stroke: currentColor;
  }
  .axis-group line {
    stroke-width: 1.4;
    stroke-linecap: round;
  }
  .axis-group text {
    stroke: none;
    text-anchor: middle;
    font: 700 9.5px var(--font-sans, sans-serif);
  }
  .compact .axis-group text {
    font-size: 8.5px;
  }
  .axis-back {
    opacity: 0.55;
  }

  .hit-face,
  .hit-chevron,
  .hit-corner {
    position: absolute;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }
  .hit-face {
    z-index: 1;
  }
  .hit-chevron {
    z-index: 2;
    width: 18px;
    height: 18px;
    border-radius: 4px;
  }
  .hit-corner {
    z-index: 3;
    width: 14px;
    height: 14px;
    border-radius: 9999px;
  }
  .hit-face:focus-visible {
    outline: none;
  }
  .hit-chevron:focus-visible,
  .hit-corner:focus-visible {
    outline: 2px solid #10b981;
    outline-offset: 1px;
  }
  .view-cube.dragging .hit-face,
  .view-cube.dragging .hit-chevron,
  .view-cube.dragging .hit-corner {
    cursor: grabbing;
  }

  .cube-3d-btn {
    pointer-events: auto;
    min-width: 2.5rem;
    padding: 2px 8px;
    border-radius: 6px;
    border: 1px solid var(--cube-stroke);
    background: rgb(var(--slate-900) / 0.94);
    color: var(--cube-text);
    font: 600 11px/1.3 var(--font-sans, sans-serif);
    cursor: pointer;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
    transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
  }
  .cube-3d-btn:hover {
    border-color: var(--cube-stroke-active);
    background: var(--cube-face-hover);
  }
  .cube-3d-btn[aria-pressed="true"] {
    border-color: var(--cube-stroke-active);
    background: var(--cube-face-active);
    color: var(--cube-text-active);
  }
  .cube-3d-btn:focus-visible {
    outline: 2px solid #10b981;
    outline-offset: 1px;
  }

  .occluded-chip {
    pointer-events: auto;
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .occluded-chip:focus-visible {
    position: absolute;
    top: calc(var(--cube-size) + 28px);
    left: 50%;
    transform: translateX(-50%);
    width: auto;
    height: auto;
    margin: 0;
    padding: 2px 6px;
    overflow: visible;
    clip: auto;
    border-radius: 4px;
    border: 1px solid var(--cube-stroke-active);
    background: var(--cube-face-0);
    color: var(--cube-text);
    font: 600 10.5px/1.3 var(--font-sans, sans-serif);
    outline: 2px solid #10b981;
    outline-offset: 1px;
    z-index: 10;
  }

  @media (prefers-reduced-motion: reduce) {
    .cube-face polygon,
    .cube-chevron,
    .cube-corner-dot,
    .cube-3d-btn {
      transition: none;
    }
  }
</style>

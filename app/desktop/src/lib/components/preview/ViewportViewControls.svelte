<script lang="ts">
  import { onDestroy } from "svelte";
  import type { CoilPreviewViewState } from "../../preview/coilPreviewViewState.svelte";
  import {
    DEFAULT_ISO_DIRECTION,
    STRAIGHT_NEIGHBORS,
    TRIAD_ORIGIN,
    VIEW_CORNERS,
    VIEW_FACES,
    computeAxisDirections,
    isFaceFrontFacing,
    type AxisCamera,
    type ChevronEdge,
    type OrthoView,
  } from "../../visualization/viewCube";
  import type { ViewCubeBridge } from "../../visualization/viewCubeBridge.svelte";
  import { VIEW_CUBE_BLEED_PX, type ViewCubeHit, type ViewCubeInspectionState } from "../../visualization/viewCubeScene";

  type InspectableStage = HTMLDivElement & {
    __viewCubeInspect?: () => ViewCubeInspectionState | null;
    __viewCubePick?: (clientX: number, clientY: number) => ViewCubeHit | null;
  };

  let {
    view,
    camera = null,
    compact = false,
    layout = "column",
    onOrbit,
    viewCube = null,
  }: {
    view: CoilPreviewViewState;
    camera?: AxisCamera | null;
    compact?: boolean;
    layout?: "column" | "row";
    onOrbit?: (dTheta: number, dPhi: number) => void;
    viewCube?: ViewCubeBridge | null;
  } = $props();

  const cubeSize = $derived(layout === "row" ? 58 : compact ? 72 : 88);
  const webglActive = $derived(Boolean(viewCube?.webglActive));
  const axes = $derived(computeAxisDirections(view.viewMode, camera));

  // Neighboring straight-view arrows are tied strictly to the six straight views, never to an angle.
  const neighborEdgeByFace = $derived.by(() => {
    const map = new Map<OrthoView, ChevronEdge>();
    if (view.viewMode === "iso") return map;
    const neighbors = STRAIGHT_NEIGHBORS[view.viewMode];
    for (const edge of ["top", "bottom", "left", "right"] as const) {
      map.set(neighbors[edge], edge);
    }
    return map;
  });

  let stageRef = $state.raw<InspectableStage | null>(null);
  let overlayCanvasRef = $state.raw<HTMLCanvasElement | null>(null);
  let hoveredHit = $state<ViewCubeHit | null>(null);
  let hoveredChevron = $state<OrthoView | null>(null);
  let focusedFace = $state<OrthoView | null>(null);
  let dragging = $state(false);
  let dragState: { pointerId: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null = null;

  const focusedFaceVisible = $derived(
    webglActive && focusedFace !== null && isFaceFrontFacing(focusedFace, view.viewMode, camera),
  );

  // Sync stage element, z-20 overlay canvas, and inspection hooks with the shared WebGL pass.
  $effect(() => {
    const stage = stageRef;
    const overlayCanvas = overlayCanvasRef;
    if (stage) {
      stage.__viewCubeInspect = () => viewCube?.getInspectionState() ?? null;
      stage.__viewCubePick = (clientX: number, clientY: number) => viewCube?.pickAtClient(clientX, clientY) ?? null;
    }
    if (!viewCube) return;
    viewCube.stageElement = stage;
    viewCube.overlayCanvas = overlayCanvas;
    viewCube.requestRender();
    return () => {
      if (viewCube.stageElement === stage) viewCube.stageElement = null;
      if (viewCube.overlayCanvas === overlayCanvas) viewCube.overlayCanvas = null;
      if (stage) {
        delete stage.__viewCubeInspect;
        delete stage.__viewCubePick;
      }
    };
  });

  // Sync theme attribute ("light" | "dark") to the WebGL cube textures.
  $effect(() => {
    if (!viewCube || typeof document === "undefined") return;
    const root = document.documentElement;
    const syncTheme = () => {
      viewCube.theme = root.dataset.theme === "light" ? "light" : "dark";
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  });

  // Sync hover and keyboard focus states to the 3D cube.
  $effect(() => {
    if (!viewCube) return;
    viewCube.hoveredFace = hoveredHit?.kind === "face" ? hoveredHit.id : null;
    viewCube.hoveredCorner = hoveredHit?.kind === "corner" ? hoveredHit.id : null;
    viewCube.focusedFace = focusedFaceVisible ? focusedFace : null;
  });

  // Cancel any in-progress orbit drag and clear transient hover/focus when WebGL is lost or unavailable.
  $effect(() => {
    if (!webglActive) {
      endDrag();
      hoveredHit = null;
      hoveredChevron = null;
      focusedFace = null;
    }
  });

  function clearDragListeners(): void {
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", handleWindowPointerUp);
    window.removeEventListener("pointercancel", handleWindowPointerCancel);
  }

  function endDrag(): void {
    if (!dragState) return;
    dragState = null;
    dragging = false;
    clearDragListeners();
  }

  function handleStagePointerMove(event: PointerEvent): void {
    if (dragging || !webglActive || !viewCube) return;
    if ((event.target as HTMLElement | null)?.closest(".cube-chevron-btn")) {
      hoveredHit = null;
      return;
    }
    hoveredHit = viewCube.pickAtClient(event.clientX, event.clientY);
  }

  function handleStagePointerLeave(): void {
    if (!dragging) hoveredHit = null;
  }

  function handleStagePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !webglActive) return;
    if ((event.target as HTMLElement | null)?.closest("button")) return;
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
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerCancel);
  }

  function handleWindowPointerMove(event: PointerEvent): void {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const dxTotal = event.clientX - dragState.startX;
    const dyTotal = event.clientY - dragState.startY;
    if (!dragState.moved) {
      if (Math.hypot(dxTotal, dyTotal) <= 4) return;
      if (!onOrbit) return;
      dragState.moved = true;
      dragging = true;
      hoveredHit = null;
      hoveredChevron = null;
      focusedFace = null;
      if (view.viewMode !== "iso") view.startOrbitFromCurrent();
    }
    const dx = event.clientX - dragState.lastX;
    const dy = event.clientY - dragState.lastY;
    dragState.lastX = event.clientX;
    dragState.lastY = event.clientY;
    onOrbit?.(dx * 0.014, dy * 0.014);
  }

  function handleWindowPointerUp(event: PointerEvent): void {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    endDrag();
    if (!wasMoved && webglActive && viewCube) {
      const hit = viewCube.pickAtClient(event.clientX, event.clientY);
      if (hit?.kind === "face") {
        view.chooseViewMode(hit.id);
      } else if (hit?.kind === "corner") {
        view.chooseIsoView(hit.direction);
      }
    }
  }

  function handleWindowPointerCancel(event: PointerEvent): void {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    endDrag();
  }

  onDestroy(() => {
    endDrag();
  });

  function handleFaceFocus(id: OrthoView, event: FocusEvent & { currentTarget: HTMLButtonElement }): void {
    if (event.currentTarget.matches(":focus-visible")) {
      focusedFace = id;
    }
  }

  function handleFaceBlur(id: OrthoView): void {
    if (focusedFace === id) focusedFace = null;
  }

  function handleFaceKeyDown(id: OrthoView, event: KeyboardEvent & { currentTarget: HTMLButtonElement }): void {
    if (event.currentTarget.matches(":focus-visible")) {
      focusedFace = id;
    }
  }

  function chooseFace(id: OrthoView): void {
    view.chooseViewMode(id);
  }

  function chooseCorner(direction: [number, number, number]): void {
    view.chooseIsoView(direction);
  }

  function choose3d(): void {
    if (view.viewMode === "iso") {
      view.chooseIsoView(DEFAULT_ISO_DIRECTION);
    } else {
      view.chooseViewMode("iso");
    }
  }

  function chevronPoints(edge: ChevronEdge): string {
    if (edge === "top") return "2,8 6,2 10,8";
    if (edge === "bottom") return "2,4 6,10 10,4";
    if (edge === "left") return "8,2 2,6 8,10";
    return "4,2 10,6 4,10";
  }

  const stageTitle = $derived(
    hoveredHit
      ? hoveredHit.kind === "face"
        ? `${hoveredHit.label} view`
        : hoveredHit.label
      : undefined,
  );
</script>

<div
  class="view-cube"
  class:compact={compact || layout === "row"}
  class:row-layout={layout === "row"}
  class:dragging
  class:fallback={!webglActive}
  role="group"
  aria-label="Viewport view"
  data-view={view.viewMode}
  data-cube-renderer={webglActive ? "webgl" : "fallback"}
  style:--cube-size={`${cubeSize}px`}
>
  <div
    bind:this={stageRef}
    class="cube-stage"
    class:pickable={webglActive && hoveredHit !== null}
    role="presentation"
    title={stageTitle}
    data-focused-face={focusedFaceVisible ? focusedFace : undefined}
    onpointermove={handleStagePointerMove}
    onpointerleave={handleStagePointerLeave}
    onpointerdown={handleStagePointerDown}
  >
    {#if webglActive}
      <canvas
        bind:this={overlayCanvasRef}
        class="cube-overlay-canvas"
        aria-hidden="true"
        data-testid="view-cube-canvas"
        style:top={`-${VIEW_CUBE_BLEED_PX}px`}
        style:left={`-${VIEW_CUBE_BLEED_PX}px`}
        style:width={`${cubeSize + VIEW_CUBE_BLEED_PX * 2}px`}
        style:height={`${cubeSize + VIEW_CUBE_BLEED_PX * 2}px`}
      ></canvas>
    {/if}

    <!-- Live camera-aligned axis telemetry for all three fixed board axes (never threshold-dropped). -->
    <div class="axis-telemetry" aria-hidden="true">
      {#each axes as axis (axis.name)}
        <span
          data-axis={axis.name}
          data-origin={JSON.stringify(TRIAD_ORIGIN)}
          data-direction={JSON.stringify([axis.x, axis.y, axis.depth])}
        ></span>
      {/each}
    </div>

    <!-- Stable real buttons for all six orthographic views (never unmounted on view change, so Enter preserves focus). -->
    {#each VIEW_FACES as meta, index (meta.id)}
      {@const chevronEdge = webglActive ? neighborEdgeByFace.get(meta.id) : undefined}
      {@const frontFacing = webglActive && isFaceFrontFacing(meta.id, view.viewMode, camera)}
      <button
        type="button"
        class={webglActive ? (chevronEdge ? `cube-chevron-btn edge-${chevronEdge}` : frontFacing ? "face-a11y-btn" : "face-a11y-btn occluded") : "fallback-face-btn"}
        class:hovered={chevronEdge !== undefined && hoveredChevron === meta.id}
        aria-label={meta.label}
        aria-pressed={view.viewMode === meta.id}
        title={`${meta.label} view`}
        style:right={webglActive && !chevronEdge ? `${index * 2}px` : undefined}
        onmouseenter={() => { if (chevronEdge) hoveredChevron = meta.id; }}
        onmouseleave={() => { if (hoveredChevron === meta.id) hoveredChevron = null; }}
        onfocus={(event) => handleFaceFocus(meta.id, event)}
        onblur={() => handleFaceBlur(meta.id)}
        onkeydown={(event) => handleFaceKeyDown(meta.id, event)}
        onclick={() => chooseFace(meta.id)}
      >
        {#if webglActive && chevronEdge}
          <svg viewBox="0 0 12 12" class="chevron-icon" aria-hidden="true">
            <polygon points={chevronPoints(chevronEdge)} />
          </svg>
        {:else}
          {meta.shortLabel}
        {/if}
      </button>
    {/each}

    <!-- Named corner controls kept reachable alongside direct 3D raycast picking. -->
    {#if webglActive}
      {#each VIEW_CORNERS as corner, index (corner.id)}
        <button
          type="button"
          tabindex="-1"
          class="corner-a11y-btn"
          aria-label={corner.label}
          title={corner.label}
          style:right={`${index * 2}px`}
          onclick={() => chooseCorner(corner.direction)}
        ></button>
      {/each}
    {/if}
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
    --cube-face-0: rgb(var(--slate-800) / 0.94);
    --cube-face-hover: rgb(var(--slate-700) / 0.96);
    --cube-face-active: rgb(16 185 129 / 0.22);
    --cube-stroke: rgb(var(--slate-600));
    --cube-stroke-active: #34d399;
    --cube-text: rgb(var(--slate-200));
    --cube-text-active: #6ee7b7;
    --cube-chevron: rgb(var(--slate-400));
    --cube-chevron-hover: #34d399;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    width: var(--cube-size);
    pointer-events: none;
    user-select: none;
    touch-action: none;
  }
  .view-cube.row-layout {
    flex-direction: row-reverse;
    align-items: center;
    gap: 4px;
    width: auto;
  }

  :global(:root[data-theme="light"]) .view-cube {
    --cube-face-0: rgb(248 250 252 / 0.96);
    --cube-face-hover: rgb(226 232 240 / 0.98);
    --cube-face-active: rgb(16 185 129 / 0.16);
    --cube-stroke: rgb(148 163 184);
    --cube-stroke-active: #047857;
    --cube-text: #0f172a;
    --cube-text-active: #047857;
    --cube-chevron: #64748b;
    --cube-chevron-hover: #047857;
  }

  .cube-stage {
    position: relative;
    width: var(--cube-size);
    height: var(--cube-size);
    pointer-events: auto;
    cursor: grab;
  }
  .cube-stage.pickable {
    cursor: pointer;
  }
  .view-cube.dragging .cube-stage {
    cursor: grabbing;
  }
  .view-cube.fallback .cube-stage {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px;
    align-content: center;
    cursor: default;
  }

  .cube-overlay-canvas {
    position: absolute;
    z-index: 1;
    display: block;
    pointer-events: none;
  }

  .axis-telemetry {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .cube-chevron-btn {
    position: absolute;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--cube-chevron);
    cursor: pointer;
    transition: color 120ms ease;
  }
  .cube-chevron-btn:hover,
  .cube-chevron-btn.hovered {
    color: var(--cube-chevron-hover);
  }
  .cube-chevron-btn:focus-visible {
    outline: 2px solid #10b981;
    outline-offset: 1px;
    color: var(--cube-chevron-hover);
  }
  .cube-chevron-btn.edge-top {
    top: 4px;
    left: 50%;
    transform: translateX(-50%);
  }
  .cube-chevron-btn.edge-bottom {
    bottom: 4px;
    left: 50%;
    transform: translateX(-50%);
  }
  .cube-chevron-btn.edge-left {
    left: 4px;
    top: 50%;
    transform: translateY(-50%);
  }
  .cube-chevron-btn.edge-right {
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
  }
  .compact .cube-chevron-btn {
    width: 14px;
    height: 14px;
  }
  .compact .cube-chevron-btn.edge-top { top: 2px; }
  .compact .cube-chevron-btn.edge-bottom { bottom: 2px; }
  .compact .cube-chevron-btn.edge-left { left: 2px; }
  .compact .cube-chevron-btn.edge-right { right: 2px; }

  .chevron-icon {
    display: block;
    width: 11px;
    height: 11px;
    fill: currentColor;
    pointer-events: none;
  }

  .face-a11y-btn,
  .corner-a11y-btn {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    padding: 0;
    border: 0;
    overflow: hidden;
    opacity: 0;
    white-space: nowrap;
    background: transparent;
    pointer-events: auto;
    z-index: 3;
  }
  .face-a11y-btn {
    top: 0;
  }
  .corner-a11y-btn {
    bottom: 0;
  }
  .face-a11y-btn:focus-visible {
    outline: none;
  }
  .face-a11y-btn.occluded:focus-visible {
    top: calc(var(--cube-size) + 28px);
    left: 50% !important;
    right: auto !important;
    transform: translateX(-50%);
    width: auto;
    height: auto;
    padding: 2px 6px;
    overflow: visible;
    opacity: 1;
    border-radius: 4px;
    border: 1px solid var(--cube-stroke-active);
    background: var(--cube-face-0);
    color: var(--cube-text);
    font: 600 10.5px/1.3 var(--font-sans, sans-serif);
    outline: 2px solid #10b981;
    outline-offset: 1px;
    z-index: 10;
  }
  .row-layout .face-a11y-btn.occluded:focus-visible {
    top: calc(var(--cube-size) + 4px);
  }

  .fallback-face-btn {
    pointer-events: auto;
    padding: 3px 2px;
    border-radius: 4px;
    border: 1px solid var(--cube-stroke);
    background: var(--cube-face-0);
    color: var(--cube-text);
    font: 600 9.5px/1.2 var(--font-sans, sans-serif);
    text-align: center;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
  }
  .compact .fallback-face-btn {
    font-size: 8.5px;
    padding: 2px 1px;
  }
  .fallback-face-btn:hover {
    border-color: var(--cube-stroke-active);
    background: var(--cube-face-hover);
  }
  .fallback-face-btn[aria-pressed="true"] {
    border-color: var(--cube-stroke-active);
    background: var(--cube-face-active);
    color: var(--cube-text-active);
  }
  .fallback-face-btn:focus-visible {
    outline: 2px solid #10b981;
    outline-offset: 1px;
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

  @media (prefers-reduced-motion: reduce) {
    .cube-chevron-btn,
    .fallback-face-btn,
    .cube-3d-btn {
      transition: none;
    }
  }
</style>

<script lang="ts">
  import { useTask, useThrelte } from "@threlte/core";
  import { onDestroy } from "svelte";
  import type { ViewMode } from "../../visualization/viewCube";
  import type { ViewCubeBridge, ViewCubeRenderDelegate } from "../../visualization/viewCubeBridge.svelte";
  import {
    VIEW_CUBE_BLEED_PX,
    ViewCubeSceneController,
    type ViewCubeAppearance,
    type ViewCubeHit,
    type ViewCubeInspectionState,
  } from "../../visualization/viewCubeScene";

  let {
    bridge,
    viewMode,
  }: {
    bridge: ViewCubeBridge;
    viewMode: ViewMode;
  } = $props();

  const { renderer, camera, autoRenderTask, shouldRender, size, invalidate } = useThrelte();
  const controller = new ViewCubeSceneController(renderer.capabilities.getMaxAnisotropy());
  let pendingRaf: number | null = null;
  let needsPaint = true;

  function scheduleRender(): void {
    if (bridge.contextLost) return;
    invalidate();
    if (typeof requestAnimationFrame !== "undefined" && pendingRaf === null) {
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = null;
        if (!bridge.contextLost) invalidate();
      });
    }
  }

  function currentAppearance(): ViewCubeAppearance {
    return {
      theme: bridge.theme,
      activeFace: viewMode === "iso" ? null : viewMode,
      hoveredFace: bridge.hoveredFace,
      hoveredCorner: bridge.hoveredCorner,
      focusedFace: bridge.focusedFace,
    };
  }

  function computeOverlayBox(): { left: number; top: number; width: number; height: number } | null {
    const overlay = bridge.overlayCanvas;
    if (overlay) {
      const rect = overlay.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      }
    }
    const stage = bridge.stageElement;
    if (!stage) return null;
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return null;
    return {
      left: stageRect.left - VIEW_CUBE_BLEED_PX,
      top: stageRect.top - VIEW_CUBE_BLEED_PX,
      width: stageRect.width + VIEW_CUBE_BLEED_PX * 2,
      height: stageRect.height + VIEW_CUBE_BLEED_PX * 2,
    };
  }

  function syncCamera(): void {
    const mainCam = camera.current;
    if (mainCam) {
      mainCam.updateMatrixWorld();
      controller.syncCameraFromQuaternion(mainCam.quaternion);
    }
  }

  function clearOverlay(canvas: HTMLCanvasElement | null): void {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  const delegate: ViewCubeRenderDelegate = {
    pickAtClient(clientX: number, clientY: number): ViewCubeHit | null {
      const box = computeOverlayBox();
      if (!box) return null;
      const ndcX = ((clientX - box.left) / box.width) * 2 - 1;
      const ndcY = 1 - ((clientY - box.top) / box.height) * 2;
      syncCamera();
      return controller.pick(ndcX, ndcY);
    },
    getInspectionState(): ViewCubeInspectionState {
      syncCamera();
      return controller.getInspectionState();
    },
    requestRender(): void {
      scheduleRender();
    },
  };

  $effect(() => {
    bridge.attach(delegate);
    scheduleRender();
    return () => {
      bridge.detach(delegate);
    };
  });

  // Repaint on appearance, view mode, context restore, or stage/overlay changes.
  $effect(() => {
    const next = currentAppearance();
    void $size.width;
    void $size.height;
    void bridge.stageElement;
    void bridge.overlayCanvas;
    controller.updateAppearance(next);
    if (bridge.contextLost) {
      needsPaint = true;
      clearOverlay(bridge.overlayCanvas);
      return;
    }
    needsPaint = true;
    scheduleRender();
  });

  $effect(() => {
    const stage = bridge.stageElement;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      needsPaint = true;
      scheduleRender();
    });
    ro.observe(stage);
    return () => ro.disconnect();
  });

  $effect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      if (!document.hidden && needsPaint && !bridge.contextLost) {
        scheduleRender();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  // Render the cube into a tiny transparent corner of the shared WebGL backbuffer
  // BEFORE autoRenderTask clears and draws the coil scene, then blit it in the
  // exact same frame to the z-20 transparent 2D canvas. This keeps the cube opaque
  // above all Top-down annotations/overlays with zero lag, crisp DPR scaling,
  // zero square cut-out, zero extra WebGL contexts, and no double drawing.
  useTask(
    Symbol("view-cube-3d-render"),
    () => {
      if (!shouldRender()) return;
      if (bridge.contextLost || renderer.getContext().isContextLost()) return;
      const overlay = bridge.overlayCanvas;
      const box = computeOverlayBox();
      if (!overlay || !box) return;
      const glCanvas = renderer.domElement;
      if (glCanvas.width <= 0 || glCanvas.height <= 0) return;

      const dpr = renderer.getPixelRatio();
      const targetW = Math.max(1, Math.round(box.width * dpr));
      const targetH = Math.max(1, Math.round(box.height * dpr));
      const scale = Math.min(1, glCanvas.width / targetW, glCanvas.height / targetH);
      const drawCssW = box.width * scale;
      const drawCssH = box.height * scale;
      const drawDevW = Math.max(1, Math.round(drawCssW * dpr));
      const drawDevH = Math.max(1, Math.round(drawCssH * dpr));

      syncCamera();
      controller.updateAppearance(currentAppearance());
      controller.render(renderer, { x: 0, y: 0, width: drawCssW, height: drawCssH }, true);

      if (overlay.width !== targetW || overlay.height !== targetH) {
        overlay.width = targetW;
        overlay.height = targetH;
      }
      const ctx = overlay.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, targetW, targetH);
        const srcY = Math.max(0, glCanvas.height - drawDevH);
        ctx.drawImage(glCanvas, 0, srcY, drawDevW, drawDevH, 0, 0, targetW, targetH);
        needsPaint = false;
      }
    },
    { autoInvalidate: false, before: autoRenderTask },
  );

  onDestroy(() => {
    if (pendingRaf !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(pendingRaf);
      pendingRaf = null;
    }
    clearOverlay(bridge.overlayCanvas);
    bridge.detach(delegate);
    controller.dispose();
  });
</script>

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
    type ViewCubeViewportRect,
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

  function scheduleRender(): void {
    invalidate();
    if (typeof requestAnimationFrame !== "undefined" && pendingRaf === null) {
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = null;
        invalidate();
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

  function computeStageBox(): { left: number; top: number; width: number; height: number; canvasRect: DOMRect } | null {
    const stage = bridge.stageElement;
    if (!stage) return null;
    const stageRect = stage.getBoundingClientRect();
    const canvasRect = renderer.domElement.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0 || canvasRect.width <= 0 || canvasRect.height <= 0) {
      return null;
    }
    const bleed = Math.max(
      0,
      Math.min(
        VIEW_CUBE_BLEED_PX,
        stageRect.left - canvasRect.left,
        canvasRect.right - stageRect.right,
        stageRect.top - canvasRect.top,
        canvasRect.bottom - stageRect.bottom,
      ),
    );
    return {
      left: stageRect.left - bleed,
      top: stageRect.top - bleed,
      width: stageRect.width + bleed * 2,
      height: stageRect.height + bleed * 2,
      canvasRect,
    };
  }

  function computeViewportRect(): ViewCubeViewportRect | null {
    const box = computeStageBox();
    if (!box) return null;
    return {
      x: box.left - box.canvasRect.left,
      y: box.canvasRect.bottom - (box.top + box.height),
      width: box.width,
      height: box.height,
    };
  }

  function syncCamera(): void {
    const mainCam = camera.current;
    if (mainCam) {
      mainCam.updateMatrixWorld();
      controller.syncCameraFromQuaternion(mainCam.quaternion);
    }
  }

  const delegate: ViewCubeRenderDelegate = {
    pickAtClient(clientX: number, clientY: number): ViewCubeHit | null {
      const box = computeStageBox();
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

  // Repaint on appearance, view mode, or stage resize changes.
  $effect(() => {
    const next = currentAppearance();
    void $size.width;
    void $size.height;
    void bridge.stageElement;
    controller.updateAppearance(next);
    scheduleRender();
  });

  $effect(() => {
    const stage = bridge.stageElement;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => scheduleRender());
    ro.observe(stage);
    return () => ro.disconnect();
  });

  useTask(
    Symbol("view-cube-3d-render"),
    () => {
      if (!shouldRender()) return;
      const rect = computeViewportRect();
      if (!rect) return;
      syncCamera();
      controller.updateAppearance(currentAppearance());
      controller.render(renderer, rect);
    },
    { autoInvalidate: false, after: autoRenderTask },
  );

  onDestroy(() => {
    if (pendingRaf !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(pendingRaf);
      pendingRaf = null;
    }
    bridge.detach(delegate);
    controller.dispose();
  });
</script>

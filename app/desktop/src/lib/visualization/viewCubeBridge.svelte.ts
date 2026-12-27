import type { OrthoView } from "./viewCube";
import type { ViewCubeHit, ViewCubeInspectionState, ViewCubeTheme } from "./viewCubeScene";

export interface ViewCubeRenderDelegate {
  pickAtClient(clientX: number, clientY: number): ViewCubeHit | null;
  getInspectionState(): ViewCubeInspectionState | null;
  requestRender(): void;
}

/**
 * Shared reactive bridge connecting ViewportViewControls (DOM overlay, pointer
 * events, keyboard focus, theme) with ViewCube3DPass (inside the coil view's
 * existing Threlte/Three.js WebGLRenderer).
 */
export class ViewCubeBridge {
  stageElement = $state.raw<HTMLElement | null>(null);
  overlayCanvas = $state.raw<HTMLCanvasElement | null>(null);
  theme = $state<ViewCubeTheme>("dark");
  hoveredFace = $state<OrthoView | null>(null);
  hoveredCorner = $state<string | null>(null);
  focusedFace = $state<OrthoView | null>(null);
  contextLost = $state(false);
  private attached = $state(false);

  private delegate: ViewCubeRenderDelegate | null = null;

  get webglActive(): boolean {
    return this.attached && !this.contextLost;
  }

  attach(delegate: ViewCubeRenderDelegate): void {
    this.delegate = delegate;
    this.attached = true;
  }

  detach(delegate: ViewCubeRenderDelegate): void {
    if (this.delegate !== delegate) return;
    this.delegate = null;
    this.attached = false;
  }

  setContextLost(lost: boolean): void {
    if (lost) {
      const canvas = this.overlayCanvas;
      if (canvas && canvas.width > 0 && canvas.height > 0) {
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      }
      this.hoveredFace = null;
      this.hoveredCorner = null;
      this.focusedFace = null;
    }
    this.contextLost = lost;
    if (!lost) {
      this.delegate?.requestRender();
    }
  }

  pickAtClient(clientX: number, clientY: number): ViewCubeHit | null {
    if (this.contextLost) return null;
    return this.delegate?.pickAtClient(clientX, clientY) ?? null;
  }

  getInspectionState(): ViewCubeInspectionState | null {
    if (this.contextLost) return null;
    return this.delegate?.getInspectionState() ?? null;
  }

  requestRender(): void {
    if (this.contextLost) return;
    this.delegate?.requestRender();
  }
}

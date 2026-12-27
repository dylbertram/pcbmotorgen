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
  webglActive = $state(false);

  private delegate: ViewCubeRenderDelegate | null = null;

  attach(delegate: ViewCubeRenderDelegate): void {
    this.delegate = delegate;
    this.webglActive = true;
  }

  detach(delegate: ViewCubeRenderDelegate): void {
    if (this.delegate !== delegate) return;
    this.delegate = null;
    this.webglActive = false;
  }

  pickAtClient(clientX: number, clientY: number): ViewCubeHit | null {
    return this.delegate?.pickAtClient(clientX, clientY) ?? null;
  }

  getInspectionState(): ViewCubeInspectionState | null {
    return this.delegate?.getInspectionState() ?? null;
  }

  requestRender(): void {
    this.delegate?.requestRender();
  }
}

import { describe, expect, it } from "vitest";
import { CoilPreviewViewState } from "./coilPreviewViewState.svelte";

describe("nested coil/layer visibility", () => {
  it("switches layer organization without changing visibility or camera state", () => {
    const view = new CoilPreviewViewState();
    expect(view.layerSortMode).toBe("phases");
    view.toggleLayer(1); view.toggleCoilLayer("A", 0); view.phaseVisibility[0] = false;
    view.viewMode = "iso"; view.spatialZoom = 3;
    const before = JSON.stringify([view.layerVisibility, view.coilLayerVisibility, view.phaseVisibility, view.viewMode, view.spatialZoom]);
    view.layerSortMode = "layers";
    expect(JSON.stringify([view.layerVisibility, view.coilLayerVisibility, view.phaseVisibility, view.viewMode, view.spatialZoom])).toBe(before);
    view.layerSortMode = "phases";
    expect(JSON.stringify([view.layerVisibility, view.coilLayerVisibility, view.phaseVisibility, view.viewMode, view.spatialZoom])).toBe(before);
  });
  it("defaults to layers on entering coil ends but preserves a manual switch while picking", () => {
    const view = new CoilPreviewViewState();
    expect(view.positionBarMode).toBe("position");
    view.setTerminalPanelOpen(true);
    expect(view.positionBarMode).toBe("layers");
    view.positionBarMode = "position";
    view.setTerminalPanelOpen(true);
    view.requestTerminals("A");
    expect(view.positionBarMode).toBe("position");
    view.setTerminalPanelOpen(false);
    view.setTerminalPanelOpen(true);
    expect(view.positionBarMode).toBe("layers");
  });
  it("keeps detailed diagnostic overlays off until requested", () => {
    const view = new CoilPreviewViewState();
    expect(view.showBandWidths).toBe(false);
    expect(view.showPoleRegions).toBe(false);
    expect(view.showPolePitch).toBe(true);
  });
  it("defaults to visible and hides only the chosen coil/layer", () => {
    const view = new CoilPreviewViewState();
    expect(view.isCoilLayerVisible("A", 0)).toBe(true);
    view.toggleCoilLayer("A", 0);
    expect(view.isCoilLayerVisible("A", 0)).toBe(false);
    expect(view.isCoilLayerVisible("A", 1)).toBe(true);
    expect(view.isCoilLayerVisible("B", 0)).toBe(true);
    expect(view.isLayerVisible(0)).toBe(true);
    expect(view.isPhaseVisible(0)).toBe(true);
    view.showCoilLayer("A", 0);
    expect(view.isCoilLayerVisible("A", 0)).toBe(true);
  });

  it("keeps visibility independent of global toggles and arbitrary coil names", () => {
    const view = new CoilPreviewViewState();
    view.toggleCoilLayer("A:1", 0);
    view.toggleLayer(0);
    expect(view.isCoilLayerVisible("A:1", 0)).toBe(false);
    expect(view.isCoilLayerVisible("A", 1)).toBe(true);
    view.toggleLayer(0);
    expect(view.isCoilLayerVisible("A:1", 0)).toBe(false);
    view.toggleCoilLayer("A:1", 0);
    expect(view.isCoilLayerVisible("A:1", 0)).toBe(true);
  });

  it("switches to 3D with fields on opening a simulation tab until the user chooses a view or overlay manually", () => {
    const view = new CoilPreviewViewState();
    expect(view.viewMode).toBe("top");
    expect(view.overlayMode).toBe("fields");
    expect(view.userChoseViewMode).toBe(false);
    expect(view.userChoseOverlay).toBe(false);
    view.overlayMode = "off";
    view.enterSimulation3D();
    expect(view.viewMode).toBe("iso");
    expect(view.overlayMode).toBe("fields");
    view.chooseOverlayMode("off");
    expect(view.userChoseOverlay).toBe(true);
    expect(view.overlayMode).toBe("off");
    view.enterSimulation3D();
    expect(view.viewMode).toBe("iso");
    expect(view.overlayMode).toBe("off");
    view.chooseViewMode("top");
    expect(view.userChoseViewMode).toBe(true);
    view.enterSimulation3D();
    expect(view.viewMode).toBe("top");
    expect(view.overlayMode).toBe("off");
  });

  it("supports all 6 orthographic faces, corner 3D presets, and cube orbit start", () => {
    const view = new CoilPreviewViewState();
    for (const mode of ["bottom", "front", "back", "left", "right", "top"] as const) {
      view.chooseViewMode(mode);
      expect(view.viewMode).toBe(mode);
      expect(view.userChoseViewMode).toBe(true);
    }
    const beforeId = view.isoPreset.id;
    view.chooseIsoView([-12, 10, 14]);
    expect(view.viewMode).toBe("iso");
    expect(view.isoPreset.id).toBe(beforeId + 1);
    expect(view.isoPreset.direction).toEqual([-12, 10, 14]);
    view.chooseViewMode("front");
    view.startOrbitFromCurrent();
    expect(view.viewMode).toBe("iso");
    expect(view.orbitFromCurrent).toBe(true);
    // Respects a manual cube choice when entering simulation tab.
    const second = new CoilPreviewViewState();
    second.chooseViewMode("right");
    second.enterSimulation3D();
    expect(second.viewMode).toBe("right");
  });
});

export const DESIGN_PANELS = [
  { id: "routing", label: "Routing" },
  { id: "stackup", label: "Stackup" },
  { id: "magnets", label: "Magnets" },
  { id: "drive", label: "Drive & force targets" },
] as const;

export type DesignPanelId = (typeof DESIGN_PANELS)[number]["id"];
export type PreviewPanelId = DesignPanelId | "layers" | "terminals" | "driver" | "fields";

export function isDesignPanel(panel: PreviewPanelId | null): panel is DesignPanelId {
  return DESIGN_PANELS.some(({ id }) => id === panel);
}

export function isLeftPanel(panel: PreviewPanelId | null): boolean {
  return isDesignPanel(panel) || panel === "terminals" || panel === "driver";
}

/** Match PreviewSideRail drawer widths so canvas camera insets stay exact across split panes. */
export function sideDrawerWidth(panel: PreviewPanelId | null, frameWidth: number): number {
  if (!panel) return 0;
  const cap = Math.max(0, frameWidth - 132);
  if (isDesignPanel(panel)) {
    const preferred = Math.min(400, Math.max(260, frameWidth * 0.45));
    return Math.min(preferred, cap);
  }
  return Math.min(panel === "fields" ? 256 : 240, cap);
}

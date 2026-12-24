import { fitWorldToView, type ViewportBBox } from "./viewport";

/**
 * Height to keep free above a fitted drawing so the floating top toolbar and
 * view-preset bar do not cover top annotations (such as the pole-pitch ruler).
 * Zero when the centred drawing already clears the bar, or when reserving it
 * would leave less than half of the view.
 */
export function topInsetFor(bounds: ViewportBBox, viewW: number, viewH: number, pad: number, topBarHeight: number): number {
  const { s, ty } = fitWorldToView(bounds, viewW, viewH, pad);
  const drawingTop = ty - bounds.maxY * s;
  if (drawingTop >= topBarHeight || viewH - topBarHeight < viewH / 2) return 0;
  return topBarHeight;
}

/**
 * Height to keep free under a fitted drawing so a card along the bottom edge
 * does not cover it. Zero when the centred drawing already clears the card, and
 * when clearing it would leave the drawing less than half of the view.
 */
export function bottomInsetFor(bounds: ViewportBBox, viewW: number, viewH: number, pad: number, cardHeight: number): number {
  const { s, ty } = fitWorldToView(bounds, viewW, viewH, pad);
  const drawingBottom = ty - bounds.minY * s;
  if (drawingBottom <= viewH - cardHeight || viewH - cardHeight < viewH / 2) return 0;
  return cardHeight;
}

import { describe, expect, it } from "vitest";
import { sliderStops } from "./sliderStops";

describe("sliderStops", () => {
  it("reaches both ends exactly when they are not multiples of the step", () => {
    expect(sliderStops(35.25, 35.62, 0.1)).toEqual([35.25, 35.3, 35.4, 35.5, 35.6, 35.62]);
  });
  it("keeps plain ranges plain", () => {
    expect(sliderStops(0, 0.3, 0.1)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(sliderStops(-1, 1, 1)).toEqual([-1, 0, 1]);
  });
  it("does not add a second stop next to an end that is only rounding error away", () => {
    expect(sliderStops(35.99999999999999, 36.2, 0.1)).toEqual([35.99999999999999, 36.1, 36.2]);
  });
  it("collapses an empty range to one stop", () => {
    expect(sliderStops(5, 5, 0.1)).toEqual([5]);
  });
});

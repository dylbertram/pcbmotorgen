import { describe, expect, it } from "vitest";
import { PointIndex } from "./pointIndex";

describe("PointIndex", () => {
  it("finds everything within reach, across square edges and below zero", () => {
    const index = new PointIndex<string>(0.5, 1);
    index.add("A", 0.9, -0.1, "p");
    expect(index.near("A", 1.3, 0.2)).toEqual(["p"]);
    expect(index.near("A", 0.6, -0.4)).toEqual(["p"]);
    expect(index.near("A", 5, 5)).toEqual([]);
    expect(index.near("B", 0.9, -0.1)).toEqual([]);
  });
});

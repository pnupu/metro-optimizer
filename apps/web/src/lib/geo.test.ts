import { describe, expect, test } from "bun:test";

import { turns } from "./geo";
import type { LngLat } from "./station-types";

/** A point `east` and `north` meters from a fixed origin. */
const at = (east: number, north: number): LngLat => [
  24.93 + east / (111_195 * Math.cos((60.17 * Math.PI) / 180)),
  60.17 + north / 111_195,
];

describe("turns", () => {
  test("a straight line with a small jog has no turn", () => {
    expect(turns([at(0, 0), at(20, 0), at(22, 2), at(40, 2)])).toEqual([]);
  });
  test("names the side and the distance of a real turn", () => {
    const [turn, ...rest] = turns([at(0, 0), at(30, 0), at(30, 20)]);
    expect(rest).toEqual([]);
    expect(turn?.side).toBe("left");
    expect(turn?.at).toBeCloseTo(30, 0);
    expect(turns([at(0, 0), at(30, 0), at(30, -20)])[0]?.side).toBe("right");
  });
  test("a corner drawn as two short bends is one turn", () => {
    const found = turns([at(0, 0), at(30, 0), at(34, 4), at(34, 30)]);
    expect(found.map((t) => t.side)).toEqual(["left"]);
  });
  test("a gentle bend is not a turn", () => {
    expect(turns([at(0, 0), at(30, 0), at(60, 12)])).toEqual([]);
  });
});

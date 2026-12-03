import { describe, expect, test } from "bun:test";

import { buildStation, type GtfsStation, type OsmElement, parseLevels } from "./station-graph";
import { pathTo, search, UNKNOWN_LEVEL_SECONDS, type WalkGraph } from "./walk-graph";

// A made-up station: platform at level -1 running west to east, entrance A at street level.
// Stairs reach the west end of the platform; an elevator reaches its middle.
const node = (id: number, lat: number, lon: number, tags?: Record<string, string>): OsmElement => ({
  type: "node",
  id,
  lat,
  lon,
  ...(tags ? { tags } : {}),
});
const way = (id: number, nodes: number[], tags: Record<string, string>): OsmElement => ({
  type: "way",
  id,
  nodes,
  tags,
});

const elements: OsmElement[] = [
  node(1, 60.17, 24.93), // platform west end
  node(2, 60.17, 24.9309), // platform middle
  node(3, 60.17, 24.9318), // platform east end
  node(10, 60.1702, 24.9295, { railway: "subway_entrance", ref: "A", wheelchair: "yes" }),
  node(11, 60.1701, 24.9298),
  node(12, 60.1702, 24.9309, { highway: "elevator", level: "-1;0" }),
  node(13, 60.1701, 24.9309),
  way(100, [1, 2, 3], {
    railway: "platform",
    public_transport: "platform",
    ref: "H9001",
    level: "-1",
  }),
  way(101, [10, 11], { highway: "footway", level: "0" }),
  way(102, [11, 1], { highway: "steps", level: "-1;0" }),
  way(103, [10, 12], { highway: "footway", level: "0" }),
  way(104, [12, 13, 2], { highway: "footway", level: "-1" }),
];
const station: GtfsStation = {
  id: "9000",
  name: "Testi",
  lat: 60.17,
  lon: 24.9309,
  platforms: [{ stopId: "9001", code: "H9001", lat: 60.17, lon: 24.9309 }],
};

describe("parseLevels", () => {
  test("lists, ranges and negatives", () => {
    expect(parseLevels("-2;-1;0")).toEqual([-2, -1, 0]);
    expect(parseLevels("0-2")).toEqual([0, 1, 2]);
    expect(parseLevels("-3--1")).toEqual([-3, -2, -1]);
    expect(parseLevels(undefined)).toEqual([]);
  });
});

describe("buildStation", () => {
  const data = buildStation(station, elements, "2026-11-24T00:00:00Z");
  const path = (profile: string) => data.paths.find((p) => p.profile === profile);

  test("matches the GTFS platform to the OSM platform by stop code", () => {
    expect(data.platforms[0]?.mapped).toBe(true);
    expect(data.platforms[0]?.level).toBe(-1);
  });

  test("the fastest path takes the stairs to the west end", () => {
    const p = path("fastest");
    expect(p?.steps.map((s) => s.mode)).toEqual(["walk", "stairs"]);
    expect(p?.position).toBeLessThan(0.1);
  });

  test("the step-free path takes the elevator to the middle", () => {
    const p = path("stepFree");
    expect(p?.steps.some((s) => s.mode === "stairs")).toBe(false);
    expect(p?.steps.find((s) => s.mode === "elevator")).toMatchObject({
      fromLevel: 0,
      toLevel: -1,
    });
    expect(p?.position).toBeCloseTo(0.5, 1);
  });

  test("indoor features carry their level range", () => {
    const platform = data.indoor.features.find((f) => f.properties.kind === "platform");
    expect(platform?.properties).toMatchObject({ lmin: -1, lmax: -1 });
    expect(data.levels).toContain(-1);
  });
});

describe("unmapped level changes", () => {
  // Kamppi east end: a street-level footway meets a level -2 footway with nothing vertical mapped.
  const deep: OsmElement[] = [
    node(1, 60.17, 24.93),
    node(3, 60.17, 24.9318),
    node(10, 60.1702, 24.9295, { railway: "subway_entrance", ref: "A" }),
    node(11, 60.1701, 24.9298),
    way(100, [1, 3], {
      railway: "platform",
      public_transport: "platform",
      ref: "H9001",
      level: "-2",
    }),
    way(101, [10, 11], { highway: "footway", level: "0" }),
    way(102, [11, 1], { highway: "footway", level: "-2" }),
  ];
  const p = buildStation(station, deep, "").paths.find((x) => x.profile === "fastest");

  test("cost each floor, so two floors cost twice one floor", () => {
    expect(p?.steps.find((s) => s.mode === "level")).toMatchObject({
      fromLevel: 0,
      toLevel: -2,
      seconds: 2 * UNKNOWN_LEVEL_SECONDS,
    });
    // The search cost and the steps count the change the same way.
    const steps = p?.steps.reduce((sum, s) => sum + s.seconds, 0) ?? 0;
    expect(Math.abs((p?.seconds ?? 0) - steps)).toBeLessThanOrEqual(1);
  });

  // Node 1 is a jump: a level -2 corridor runs through it, and a level 0 footway ends there. OSM
  // order decides which of the two floors the jump node itself stores.
  test.each([-2, 0])("passing a junction (stored floor %d) on one floor costs nothing", (at) => {
    const g: WalkGraph = {
      nodes: [
        [24.93, 60.17, -2],
        [24.931, 60.17, at],
        [24.932, 60.17, -2],
        [24.931, 60.171, 0],
      ],
      edges: [
        [0, 1, 550, 0, 0],
        [1, 2, 550, 0, 0],
        [1, 3, 550, 0, 0],
      ],
      elevators: [],
      jumps: [1],
      platforms: [],
      pois: [],
    };
    const found = search(g, [0], "fastest");
    expect(found.cost[2]).toBeCloseTo(110 / 1.3);
    expect(found.cost[3]).toBeCloseTo(110 / 1.3 + 2 * UNKNOWN_LEVEL_SECONDS);
    // The steps show no change on the corridor, and one change of two floors to the footway.
    const levels = (t: number) => pathTo(found, t, -2).steps.filter((s) => s.mode === "level");
    expect(levels(2)).toEqual([]);
    expect(levels(3)).toMatchObject([{ fromLevel: -2, toLevel: 0 }]);
  });
});

describe("lift entrances", () => {
  // Entrance C is a lift from level -1 to the street, mapped as one node on a level 0 footway.
  const lift: OsmElement[] = [
    ...elements.filter((e) => e.type !== "node" || e.id !== 10),
    node(10, 60.1702, 24.9295, {
      railway: "subway_entrance",
      ref: "C",
      highway: "elevator",
      level: "-1;0",
    }),
    node(20, 60.1701, 24.93),
    way(105, [10, 20], { highway: "footway", level: "0" }),
    way(106, [10, 1], { highway: "footway", level: "-1" }),
  ];
  const data = buildStation(station, lift, "");

  test("takes both lift ends from the entrance's own level tag", () => {
    expect(data.entrances[0]).toMatchObject({ ref: "C", level: -1, liftTo: 0 });
  });

  test("counts the lift ride in the path time", () => {
    const p = data.paths.find((x) => x.profile === "fastest");
    expect(p?.seconds).toBeGreaterThanOrEqual(45);
  });
});

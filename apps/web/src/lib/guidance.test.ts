import { describe, expect, test } from "bun:test";

import {
  chooseEntrance,
  describeStep,
  describeWalk,
  endOf,
  guideItinerary,
  levelName,
  reverseSteps,
  stepChip,
  stepFloors,
  stepTexts,
  tidySteps,
  trainPosition,
  walkthrough,
} from "./guidance";
import type { PathStep, Platform, StationData, StationPath } from "./station-types";

const platform: Platform = {
  code: "H1",
  stopId: "1",
  axis: [
    [24.93, 60.17],
    [24.932, 60.17],
  ], // west → east
  meters: 110,
  level: -1,
  mapped: true,
};

const path = (entrance: string, position: number, seconds: number): StationPath => ({
  entrance,
  platform: "H1",
  profile: "fastest",
  meters: seconds,
  seconds,
  position,
  steps: [],
  line: [],
});

const station: StationData = {
  id: "s",
  name: "Test",
  lng: 24.931,
  lat: 60.17,
  levels: [0, -1],
  entrances: [
    { id: "west", ref: "A", lng: 24.929, lat: 60.1702, level: 0 },
    { id: "east", ref: "B", lng: 24.933, lat: 60.1702, level: 0 },
  ],
  platforms: [platform],
  paths: [path("west", 0.05, 60), path("east", 0.95, 60)],
  indoor: { type: "FeatureCollection", features: [] },
  osmTimestamp: "",
};

describe("trainPosition", () => {
  test("keeps the axis position when the train runs along the axis", () => {
    expect(trainPosition(platform, 90, 0.9)).toBe(0.9);
  });
  test("flips it when the train runs against the axis", () => {
    expect(trainPosition(platform, 270, 0.9)).toBeCloseTo(0.1);
  });
});

describe("endOf", () => {
  test("splits the train in three", () => {
    expect(endOf(0.8)).toBe("front");
    expect(endOf(0.5)).toBe("middle");
    expect(endOf(0.2)).toBe("back");
  });
});

describe("chooseEntrance", () => {
  test("picks the entrance nearest the street route", () => {
    const fromEast: [number, number][] = [
      [24.95, 60.171],
      [24.934, 60.1703],
    ];
    expect(chooseEntrance(station, "H1", "fastest", fromEast, "in")?.path.entrance).toBe("east");
  });
  test("for an exit, measures toward the destination", () => {
    const toWest: [number, number][] = [
      [24.928, 60.1703],
      [24.91, 60.171],
    ];
    expect(chooseEntrance(station, "H1", "fastest", toWest, "out")?.path.entrance).toBe("west");
  });
  test("falls back to the fastest path when the profile has none", () => {
    expect(chooseEntrance(station, "H1", "stepFree", [], "in")?.fallback).toBe(true);
  });
});

describe("steps", () => {
  test("an exit walks the path backwards", () => {
    const steps = reverseSteps(
      [
        { mode: "walk", fromLevel: 0, toLevel: 0, meters: 40, seconds: 30, a: 0, b: 1 },
        { mode: "escalator", fromLevel: 0, toLevel: -2, meters: 30, seconds: 33, a: 1, b: 2 },
      ],
      3,
    );
    expect(steps.map((s) => describeStep(s))).toEqual([
      "Take the escalator up to street level",
      "Walk 40 m",
    ]);
  });

  const flight = (mode: PathStep["mode"], fromLevel: number, toLevel: number, at: number) => ({
    mode,
    fromLevel,
    toLevel,
    meters: 6,
    seconds: 10,
    a: at,
    b: at,
  });
  const walk = (level: number, meters: number, a: number, b: number): PathStep => ({
    mode: "walk",
    fromLevel: level,
    toLevel: level,
    meters,
    seconds: meters,
    a,
    b,
  });

  test("the flights of one stairwell are one step, and short walks are no step", () => {
    // Keilaniemi entrance G: three flights with landings, then the hall and one escalator.
    const tidy = tidySteps([
      walk(0, 5, 0, 1),
      flight("stairs", 0, -1, 1),
      walk(-1, 5, 1, 2),
      flight("stairs", -1, -2, 2),
      walk(-2, 5, 2, 3),
      flight("stairs", -2, -3, 3),
      walk(-3, 60, 3, 6),
      flight("escalator", -3, -4, 6),
      walk(-4, 5, 6, 7),
    ]);
    expect(tidy.map((s) => describeStep(s, { platform: -4 }))).toEqual([
      "Take the stairs down 3 floors",
      "Walk 60 m",
      "Take the escalator down to the platform",
    ]);
    expect(tidy[0]).toMatchObject({ fromLevel: 0, toLevel: -3, a: 1, b: 3, meters: 28 });
  });

  test("stairs then an escalator, a long walk, or a change of direction stay apart", () => {
    const kept = tidySteps([
      flight("stairs", 0, -1, 0),
      flight("escalator", -1, -2, 0),
      walk(-2, 30, 0, 1),
      flight("escalator", -2, -3, 1),
      flight("escalator", -3, -2, 1),
    ]);
    expect(kept.map((s) => s.mode)).toEqual([
      "stairs",
      "escalator",
      "walk",
      "escalator",
      "escalator",
    ]);
  });

  test("two lifts a few metres apart are two rides; one lift through a floor is one", () => {
    const two = tidySteps([
      flight("elevator", 0, -1, 0),
      walk(-1, 6, 0, 1),
      flight("elevator", -1, -2, 1),
    ]);
    expect(two.filter((s) => s.mode === "elevator")).toHaveLength(2);
    const one = tidySteps([flight("elevator", 0, -1, 0), flight("elevator", -1, -2, 0)]);
    expect(one.map((s) => describeStep(s))).toEqual(["Take the lift down 2 floors"]);
  });

  test("a floor is the street, the platform, a sign name, or a count from the street", () => {
    const names = new Map([[1, "K1"]]);
    expect(levelName(0)).toBe("street level");
    expect(levelName(-4, { platform: -4 })).toBe("the platform level");
    expect(levelName(-2, { platform: -4 })).toBe("2 floors below street");
    expect(levelName(1)).toBe("1 floor above street");
    expect(levelName(0.5)).toBe("half a floor above street");
    expect(levelName(-1.5)).toBe("1 and a half floors below street");
    // A surface station: the platform is on level 0, and the rider looks for the train.
    expect(levelName(0, { platform: 0 })).toBe("the platform level");
    expect(describeStep(flight("escalator", 1, 0, 0), { platform: 0 })).toBe(
      "Take the escalator down to the platform",
    );
    expect(levelName(1, { names })).toBe("floor K1");
    expect(describeStep(flight("escalator", 0, 1, 0), { names })).toBe(
      "Take the escalator up to floor K1",
    );
    expect(stepChip(flight("stairs", 0, -3, 0), { platform: -4 })).toBe("Stairs ↓ 3 floors");
    expect(stepChip(flight("escalator", -2, 0, 0))).toBe("Escalator ↑ street");
    expect(describeStep({ ...flight("level", -2, 0, 0) })).toBe(
      "Go up to street level (the map does not show how)",
    );
  });

  test("a walk names its turns", () => {
    const at = (east: number, north: number): [number, number] => [
      24.93 + east / (111_195 * Math.cos((60.17 * Math.PI) / 180)),
      60.17 + north / 111_195,
    ];
    expect(describeWalk([at(0, 0), at(60, 0)], 60, "the escalator")).toBe(
      "Walk 60 m to the escalator",
    );
    expect(describeWalk([at(0, 0), at(45, 0), at(45, 15)], 60, "the escalator")).toBe(
      "Walk 45 m, turn left, then walk 15 m to the escalator",
    );
    expect(describeWalk([at(0, 0), at(20, 0), at(20, -20), at(40, -20)], 60, "exit A")).toBe(
      "Walk 20 m, turn right, walk 20 m, turn left, then walk 20 m to exit A",
    );
    expect(describeWalk([at(0, 0), at(20, 0), at(20, 20), at(40, 20), at(40, 0)], 80, "")).toBe(
      "Walk 80 m: turn left after 20 m, then follow the line on the map",
    );
  });
});

describe("guideItinerary", () => {
  const encode = (pts: [number, number][]) => {
    let out = "";
    let plat = 0;
    let plng = 0;
    const enc = (v: number) => {
      let n = v < 0 ? ~(v << 1) : v << 1;
      while (n >= 0x20) {
        out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
        n >>= 5;
      }
      out += String.fromCharCode(n + 63);
    };
    for (const [lng, lat] of pts) {
      const la = Math.round(lat * 1e6);
      const ln = Math.round(lng * 1e6);
      enc(la - plat);
      enc(ln - plng);
      plat = la;
      plng = ln;
    }
    return out;
  };
  const place = (stopId: string) => ({
    name: "x",
    lat: 60.17,
    lon: 24.931,
    stopId: `fi-hsl_${stopId}`,
    parentId: "fi-hsl_s",
  });
  const leg = (stopId: string) =>
    ({
      mode: "SUBWAY",
      from: { name: "far", lat: 60.17, lon: 24.9, stopId: "fi-hsl_other", parentId: "fi-hsl_far" },
      to: place(stopId),
      legGeometry: {
        points: encode([
          [24.9, 60.17],
          [24.931, 60.17],
        ]),
        precision: 6,
        length: 2,
      },
    }) as unknown as Parameters<typeof guideItinerary>[0][number];
  const lookup = (id: string) => (id === "s" ? station : undefined);

  test("matches the platform by stop id and gives the train end", () => {
    const [g] = guideItinerary([leg("1")], "fastest", lookup);
    expect(g?.alight?.platform.code).toBe("H1");
    expect(g?.trainEnd).toBeDefined();
  });

  test("gives no guide for an unknown platform instead of guessing", () => {
    const [g] = guideItinerary([leg("999")], "fastest", lookup);
    expect(g?.alight).toBeUndefined();
    expect(g?.trainEnd).toBeUndefined();
  });
});

describe("stepFloors", () => {
  test("only the platform end of a path says platform: a mall floor can reuse the level", () => {
    // Out of a platform on −1: up to the street, then down to a shop floor that is also −1.
    const steps: PathStep[] = [
      { mode: "walk", fromLevel: -1, toLevel: -1, meters: 20, seconds: 15, a: 0, b: 1 },
      { mode: "escalator", fromLevel: -1, toLevel: 0, meters: 10, seconds: 12, a: 1, b: 2 },
      { mode: "walk", fromLevel: 0, toLevel: 0, meters: 40, seconds: 30, a: 2, b: 3 },
      { mode: "escalator", fromLevel: 0, toLevel: -1, meters: 10, seconds: 12, a: 3, b: 4 },
    ];
    const guide = {
      station,
      platform,
      entrance: station.entrances[0] as StationData["entrances"][number],
      path: { ...path("west", 0.05, 60), steps, line: [] },
      steps,
      line: [],
      direction: "out" as const,
      trainPosition: 0.1,
      alongAxis: true,
      profile: "fastest" as const,
      fallback: false,
      uncertain: false,
    };
    expect(stepFloors(guide, 0).platform).toBe(-1);
    expect(stepFloors(guide, 1).platform).toBe(-1);
    expect(stepFloors(guide, 3).platform).toBeNull();
    expect(
      stepFloors({ ...guide, direction: "in", steps: reverseSteps(steps, 5) }, 0).platform,
    ).toBeNull();
    expect(stepTexts(guide)).toEqual([
      "Walk 20 m to the escalator",
      "Take the escalator up to street level",
      "Walk 40 m to the escalator",
      "Take the escalator down 1 floor",
    ]);
    // Into the station the same floors read the other way: the last change reaches the platform.
    const into = { ...guide, direction: "in" as const, steps: reverseSteps(steps, 5) };
    expect(stepTexts(into).filter((t) => t.startsWith("Take"))).toEqual([
      "Take the escalator up to street level",
      "Take the escalator down to the platform",
    ]);
  });
});

describe("walkthrough", () => {
  test("an exit starts on the platform, follows the steps floor by floor, ends at the exit", () => {
    const pathSteps = [
      { mode: "walk" as const, fromLevel: 0, toLevel: 0, meters: 40, seconds: 30, a: 0, b: 1 },
      {
        mode: "escalator" as const,
        fromLevel: 0,
        toLevel: -2,
        meters: 30,
        seconds: 33,
        a: 1,
        b: 2,
      },
      { mode: "walk" as const, fromLevel: -2, toLevel: -2, meters: 10, seconds: 8, a: 2, b: 3 },
    ];
    const line: [number, number, number][] = [
      [24.929, 60.1702, 0],
      [24.9295, 60.1701, 0],
      [24.93, 60.17, -2],
      [24.9305, 60.17, -2],
    ];
    const reversed = [...line].reverse();
    const steps = reverseSteps(pathSteps, line.length);
    const items = walkthrough(
      {
        station,
        platform,
        entrance: station.entrances[0] as StationData["entrances"][number],
        path: { ...path("west", 0.05, 60), steps: pathSteps, line },
        steps,
        line: reversed,
        direction: "out",
        trainPosition: 0.1,
        alongAxis: true,
        profile: "fastest",
        fallback: false,
        uncertain: false,
      },
      "back",
    );
    expect(items.map((i) => i.kind)).toEqual(["platform", "walk", "escalator", "walk", "entrance"]);
    expect(items[3]?.text).toBe("Walk 40 m to exit A");
    expect(items[1]?.text).toBe("Walk 10 m to the escalator");
    expect(items.map((i) => i.level)).toEqual([-1, -2, -2, 0, 0]);
    // The first walk out is the platform end of the path: reversed vertices 0..1.
    expect(items[1]?.points).toEqual([
      [24.9305, 60.17],
      [24.93, 60.17],
    ]);
  });
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildZone, scenario, verdictFor, K, type DayType } from "../src/lib/traffic/model.ts";
import type { ClosureType } from "../src/lib/traffic/types.ts";
import { bridge, highAdt, lowAdt } from "./helpers.ts";

const CLOSURES: ClosureType[] = ["none", "shoulder", "one-lane", "half-width", "full"];
const DAYS: DayType[] = ["weekday", "saturday", "sunday"];

describe("verdict bands", () => {
  test("holds at or below 0.85", () => {
    assert.equal(verdictFor(0), "holds");
    assert.equal(verdictFor(0.85), "holds");
  });
  test("strained above 0.85 up to 1.0", () => {
    assert.equal(verdictFor(0.8501), "strained");
    assert.equal(verdictFor(1.0), "strained");
  });
  test("fails above 1.0", () => {
    assert.equal(verdictFor(1.0001), "fails");
    assert.equal(verdictFor(9.99), "fails");
  });
  test("thresholds match K", () => {
    assert.equal(K.vcHolds, 0.85);
    assert.equal(K.vcStrained, 1.0);
  });
});

for (const [name, make] of [["high-ADT", highAdt], ["low-ADT", lowAdt]] as const) {
  describe(`${name} bridge, every closure`, () => {
    for (const closure of CLOSURES) {
      for (const day of DAYS) {
        test(`${closure} / ${day}: 24 hours, invariants hold`, () => {
          const g = make();
          const r = scenario(g, buildZone(g, closure), day);
          assert.equal(r.hours.length, 24);
          assert.deepEqual(r.hours.map((h) => h.hour), [...Array(24).keys()]);
          let prevQ = r.hours[23].queueVeh; // two-pass model: hour 0 starts from hour 23's queue
          for (const h of r.hours) {
            assert.ok(h.queueVeh >= 0, `queue >= 0 at hour ${h.hour}`);
            assert.ok(h.servedVph >= 0 && h.divertedVph >= 0);
            assert.ok(h.servedVph <= h.capacityVph + 1, `served <= capacity at hour ${h.hour}`);
            assert.ok(h.divertedVph <= h.demandVph + 1, `diverted <= demand at hour ${h.hour}`);
            // Conservation: demand = served + diverted + change in queue (each value rounded to 1 veh).
            const balance = h.servedVph + h.divertedVph + (h.queueVeh - prevQ);
            assert.ok(Math.abs(balance - h.demandVph) <= 4, `conservation at hour ${h.hour}: ${balance} vs ${h.demandVph}`);
            prevQ = h.queueVeh;
            assert.ok(Number.isFinite(h.vc) && Number.isFinite(h.delayMinPerVeh));
          }
          const t = r.threshold;
          assert.equal(t.verdict, verdictFor(t.peakVc));
          assert.ok(t.roadUserCostPerDay >= 0);
          assert.ok(t.maxQueueKm >= 0 && t.maxQueueVeh >= 0);
          assert.ok(t.peakHour >= 0 && t.peakHour < 24);
        });
      }
    }
  });
}

describe("closure behaviour", () => {
  test("no closure on a low-ADT bridge: holds, nothing diverted, no cost", () => {
    const g = lowAdt();
    const r = scenario(g, buildZone(g, "none"), "weekday");
    assert.equal(r.threshold.verdict, "holds");
    assert.equal(r.threshold.divertedPerDay, 0);
    assert.equal(r.threshold.maxQueueVeh, 0);
    assert.equal(r.threshold.roadUserCostPerDay, 0);
  });

  test("full closure sends all demand to the detour", () => {
    for (const g of [highAdt(), lowAdt()]) {
      const r = scenario(g, buildZone(g, "full"), "weekday");
      for (const h of r.hours) {
        assert.equal(h.capacityVph, 0);
        assert.equal(h.servedVph, 0);
        assert.equal(h.queueVeh, 0);
        assert.ok(Math.abs(h.divertedVph - h.demandVph) <= 1);
      }
      assert.ok(r.threshold.roadUserCostPerDay > 0);
    }
  });

  test("high-ADT bridge: closing more lanes never lowers the bridge v/c", () => {
    const g = highAdt();
    const vc = (c: ClosureType) => Math.max(...scenario(g, buildZone(g, c), "weekday").hours.map((h) => h.vc));
    assert.ok(vc("none") <= vc("shoulder"));
    assert.ok(vc("shoulder") <= vc("one-lane"));
    assert.ok(vc("one-lane") <= vc("half-width"));
  });

  test("high-ADT half-width closure on a 120k interstate does not hold", () => {
    const g = highAdt();
    const r = scenario(g, buildZone(g, "half-width"), "weekday");
    assert.notEqual(r.threshold.verdict, "holds");
    assert.ok(r.threshold.hoursOverCapacity > 0);
  });

  test("two-lane one-lane closure becomes alternating one-lane operation", () => {
    const g = lowAdt();
    const z = buildZone(g, "one-lane");
    assert.equal(z.lanesOpen, 1);
    const r = scenario(g, z, "weekday");
    assert.ok(r.threshold.notes.some((n) => /both directions/.test(n)));
  });

  test("one-lane bridge: any lane closure is a full closure", () => {
    const g = bridge(1, { trafficDirection: 3 });
    assert.equal(buildZone(g, "one-lane").lanesOpen, 0);
  });

  test("buildZone counts open lanes", () => {
    const g = highAdt();
    assert.equal(buildZone(g, "none").lanesOpen, 6);
    assert.equal(buildZone(g, "shoulder").lanesOpen, 6);
    assert.equal(buildZone(g, "one-lane").lanesOpen, 5);
    assert.equal(buildZone(g, "half-width").lanesOpen, 3);
    assert.equal(buildZone(g, "full").lanesOpen, 0);
    assert.equal(buildZone(g, "full", "Simulated").source, "Simulated");
  });
});

describe("unknown inputs fall back to medians and are flagged", () => {
  const fallbackDetour = (detourKm: number | null) => {
    const g = bridge(2, { detourKm, detourKmFallback: 4.2 });
    return scenario(g, buildZone(g, "full"), "weekday");
  };

  for (const det of [null, 0, 199]) {
    test(`detour ${det} uses the district median`, () => {
      const r = fallbackDetour(det);
      assert.equal(r.detourKm, 4.2);
      assert.ok(r.threshold.notes.some((n) => /Detour length unknown/.test(n)));
    });
  }

  test("a valid detour is used as is, with no note", () => {
    const r = fallbackDetour(7);
    assert.equal(r.detourKm, 7);
    assert.ok(!r.threshold.notes.some((n) => /Detour length unknown/.test(n)));
  });

  for (const adt of [null, 0]) {
    test(`ADT ${adt} uses the class median`, () => {
      const g = bridge(2, { adt, adtFallback: 2500 });
      const fb = bridge(2, { adt: 2500 });
      const r = scenario(g, buildZone(g, "one-lane"), "weekday");
      const ref = scenario(fb, buildZone(fb, "one-lane"), "weekday");
      assert.ok(r.threshold.notes.some((n) => /ADT unknown/.test(n)));
      assert.deepEqual(r.hours, ref.hours);
    });
  }

  test("blank truck share defaults to 5% and is flagged", () => {
    const g = bridge(2, { truckPct: null });
    const r = scenario(g, buildZone(g, "one-lane"), "weekday");
    assert.ok(r.threshold.notes.some((n) => /Truck share blank/.test(n)));
  });

  test("TomTom detour override wins and negative values clamp to 0", () => {
    const g = bridge(2, {});
    const r = scenario(g, buildZone(g, "full"), "weekday", { extraKm: -3, extraMin: -1, source: "Live · TomTom" });
    assert.equal(r.detourKm, 0);
    assert.equal(r.threshold.detourAddedMin, 0);
  });
});

describe("monotonic road-user cost", () => {
  const cost = (adt: number, detourKm: number, closure: ClosureType = "full") => {
    const g = bridge(2, { adt, detourKm });
    return scenario(g, buildZone(g, closure), "weekday").threshold.roadUserCostPerDay;
  };

  test("cost rises with ADT", () => {
    let prev = -1;
    for (const adt of [100, 1000, 5000, 15000, 40000]) {
      const c = cost(adt, 5);
      assert.ok(c >= prev, `ADT ${adt}: ${c} < ${prev}`);
      prev = c;
    }
  });

  test("cost rises with ADT under a one-lane closure", () => {
    let prev = -1;
    for (const adt of [100, 1000, 5000, 15000, 40000]) {
      const c = cost(adt, 5, "one-lane");
      assert.ok(c >= prev, `ADT ${adt}: ${c} < ${prev}`);
      prev = c;
    }
  });

  test("cost rises with detour length", () => {
    let prev = -1;
    for (const det of [0.5, 1, 3, 10, 40]) {
      const c = cost(8000, det);
      assert.ok(c >= prev, `detour ${det}: ${c} < ${prev}`);
      prev = c;
    }
  });
});

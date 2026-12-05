import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { roadUserCostPerDay } from "../src/lib/traffic/cost.ts";
import { mixRates, rucFromFlows, RUC } from "../src/lib/traffic/cost-core.ts";
import type { ClosureType } from "../src/lib/traffic/types.ts";

describe("cost-core", () => {
  test("mixRates: all cars and all trucks hit the published rates", () => {
    assert.equal(mixRates(0).votPerVehHour, RUC.votPersonHour * RUC.carOccupancy);
    assert.equal(mixRates(1).votPerVehHour, RUC.votTruckHour);
    assert.equal(mixRates(0).vocPerVehKm, RUC.vocCarPerKm);
    assert.equal(mixRates(1).vocPerVehKm, RUC.vocTruckPerKm);
  });

  test("mixRates clamps truck share to 0-1", () => {
    assert.deepEqual(mixRates(-2), mixRates(0));
    assert.deepEqual(mixRates(5), mixRates(1));
  });

  test("rucFromFlows is zero with no queue and no diversion", () => {
    assert.equal(rucFromFlows({ queueVehHours: 0, divertedPerDay: 0, detourKm: 10, detourMin: 15, truckShare: 0.1 }), 0);
  });

  test("rucFromFlows matches the hand calculation", () => {
    const { votPerVehHour, vocPerVehKm } = mixRates(0);
    const got = rucFromFlows({ queueVehHours: 10, divertedPerDay: 100, detourKm: 2, detourMin: 6, truckShare: 0 });
    const want = 10 * votPerVehHour + 100 * (2 * vocPerVehKm + 0.1 * votPerVehHour);
    assert.ok(Math.abs(got - want) < 1e-9);
  });

  test("rucFromFlows is monotonic in each flow input", () => {
    const base = { queueVehHours: 50, divertedPerDay: 500, detourKm: 4, detourMin: 8, truckShare: 0.05 };
    const b = rucFromFlows(base);
    for (const k of ["queueVehHours", "divertedPerDay", "detourKm", "detourMin", "truckShare"] as const) {
      assert.ok(rucFromFlows({ ...base, [k]: base[k] * 2 }) >= b, k);
    }
  });
});

describe("roadUserCostPerDay", () => {
  const base = { adt: 12000, detourKm: 5, closure: "full" as ClosureType, functionalClass: "16", lanes: 2, truckPct: 5 };

  test("no closure costs nothing", () => {
    assert.equal(roadUserCostPerDay({ ...base, closure: "none" }).usd, 0);
  });

  for (const adt of [0, null, -5]) {
    test(`ADT ${adt} is flagged and left out`, () => {
      const r = roadUserCostPerDay({ ...base, adt });
      assert.equal(r.usd, 0);
      assert.ok(r.notes.some((n) => /ADT 0 or unknown/.test(n)));
    });
  }

  for (const detourKm of [0, 199, null]) {
    test(`detour ${detourKm} is flagged and uses the fallback`, () => {
      const r = roadUserCostPerDay({ ...base, detourKm, detourKmFallback: 3 });
      const ref = roadUserCostPerDay({ ...base, detourKm: 3 });
      assert.ok(r.notes.some((n) => /Detour length unknown/.test(n)));
      assert.equal(r.usd, ref.usd);
    });
  }

  test("missing class and lanes are flagged", () => {
    const r = roadUserCostPerDay({ adt: 5000, detourKm: 4, closure: "one-lane" });
    assert.ok(r.notes.some((n) => /Functional class not given/.test(n)));
    assert.ok(r.notes.some((n) => /Lanes not given/.test(n)));
  });

  test("single-digit functional class is zero-padded", () => {
    assert.equal(roadUserCostPerDay({ ...base, functionalClass: "9" }).usd, roadUserCostPerDay({ ...base, functionalClass: "09" }).usd);
  });

  for (const closure of ["shoulder", "one-lane", "half-width", "full"] as ClosureType[]) {
    test(`${closure}: monotonic in ADT`, () => {
      let prev = -1;
      for (const adt of [50, 500, 3000, 12000, 30000, 80000]) {
        const usd = roadUserCostPerDay({ ...base, closure, adt, lanes: 4 }).usd;
        assert.ok(usd >= prev, `ADT ${adt}: ${usd} < ${prev}`);
        prev = usd;
      }
    });
  }

  test("full closure: monotonic in detour length", () => {
    let prev = -1;
    for (const detourKm of [0.5, 2, 5, 20, 80]) {
      const usd = roadUserCostPerDay({ ...base, detourKm }).usd;
      assert.ok(usd >= prev, `detour ${detourKm}: ${usd} < ${prev}`);
      prev = usd;
    }
  });

  test("full closure costs more than a shoulder closure", () => {
    assert.ok(roadUserCostPerDay(base).usd > roadUserCostPerDay({ ...base, closure: "shoulder" }).usd);
  });
});

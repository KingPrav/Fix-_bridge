import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { actionBand, urgentFlags, ACTION_BANDS } from "../src/lib/actions.ts";

describe("actionBand", () => {
  test("ratings map to FHWA bands", () => {
    for (const r of [0, 1, 2, 3, 4]) assert.equal(actionBand({ lowestRating: r, condition: "P" }), "rehab");
    for (const r of [5, 6]) assert.equal(actionBand({ lowestRating: r, condition: "F" }), "condition");
    for (const r of [7, 8, 9]) assert.equal(actionBand({ lowestRating: r, condition: "G" }), "cyclical");
  });

  test("rating wins over the condition letter", () => {
    assert.equal(actionBand({ lowestRating: 8, condition: "P" }), "cyclical");
  });

  test("no rating falls back to the condition letter", () => {
    assert.equal(actionBand({ lowestRating: null, condition: "P" }), "rehab");
    assert.equal(actionBand({ lowestRating: null, condition: "F" }), "condition");
    assert.equal(actionBand({ lowestRating: null, condition: "G" }), "cyclical");
  });

  test("every band has a label", () => {
    for (const k of ["cyclical", "condition", "rehab"] as const) assert.ok(ACTION_BANDS[k].label.length > 0);
  });
});

describe("urgentFlags", () => {
  const ok = { postingStatus: "A", postingLabel: "Open", scourCritical: false, structuralEval: 6 };

  test("an open, sound bridge has no flags", () => {
    assert.deepEqual(urgentFlags(ok), []);
  });

  test("closed bridge", () => {
    assert.deepEqual(urgentFlags({ ...ok, postingStatus: "K", postingLabel: "Closed" }), ["Closed to traffic"]);
  });

  for (const code of ["B", "D", "E", "P", "R"]) {
    test(`posting code ${code} uses the decoded label`, () => {
      assert.deepEqual(urgentFlags({ ...ok, postingStatus: code, postingLabel: `Label ${code}` }), [`Label ${code}`]);
    });
  }

  test("scour critical", () => {
    assert.deepEqual(urgentFlags({ ...ok, scourCritical: true }), ["Scour critical (Item 113 ≤ 3)"]);
  });

  test("structural evaluation threshold is <= 2", () => {
    assert.deepEqual(urgentFlags({ ...ok, structuralEval: 2 }), ["Structural evaluation ≤ 2 (Item 67)"]);
    assert.deepEqual(urgentFlags({ ...ok, structuralEval: 0 }), ["Structural evaluation ≤ 2 (Item 67)"]);
    assert.deepEqual(urgentFlags({ ...ok, structuralEval: 3 }), []);
    assert.deepEqual(urgentFlags({ ...ok, structuralEval: null }), []);
  });

  test("flags stack in order", () => {
    assert.deepEqual(
      urgentFlags({ postingStatus: "K", postingLabel: "Closed", scourCritical: true, structuralEval: 1 }),
      ["Closed to traffic", "Scour critical (Item 113 ≤ 3)", "Structural evaluation ≤ 2 (Item 67)"],
    );
  });
});

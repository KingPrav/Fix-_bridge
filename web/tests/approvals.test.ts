import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashOf } from "../src/lib/approvals/canonical.ts";
import {
  approvalsFor,
  closeApprovalsDb,
  latestStatus,
  recordDecision,
  verifyChain,
  type DecisionInput,
} from "../src/lib/approvals/store.ts";
import { intentText } from "../src/lib/approvals/types.ts";

let dir: string;
const use = (name: string) => {
  closeApprovalsDb();
  process.env.APPROVALS_DB = path.join(dir, name);
  return process.env.APPROVALS_DB;
};

const snap = { kind: "job", jobId: "J1", crew: "D6-BRG2", start: "2027-01-05", end: "2027-01-06", params: { seed: 42 } };

function sign(over: Partial<DecisionInput> = {}): DecisionInput {
  return {
    subjectType: "job",
    subjectId: "J1",
    subjectHash: hashOf(snap),
    decision: "approved",
    signerName: "Test Engineer",
    signerTitle: "District Bridge Engineer",
    signatureMethod: "typed",
    intentText: intentText("Test Engineer", over.decision ?? "approved"),
    consentGiven: true,
    ...over,
  };
}

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), "approvals-test-"));
});
after(() => {
  closeApprovalsDb();
  delete process.env.APPROVALS_DB;
  rmSync(dir, { recursive: true, force: true });
});

describe("canonical hash", () => {
  test("key order does not change the hash", () => {
    assert.equal(hashOf({ a: 1, b: [1, { y: 2, x: 1 }] }), hashOf({ b: [1, { x: 1, y: 2 }], a: 1 }));
  });
});

describe("approvals store", () => {
  test("creates the file and starts pending", () => {
    use("a.sqlite");
    assert.equal(latestStatus({ type: "job", id: "J1", currentHash: hashOf(snap) }).state, "pending");
    assert.deepEqual(verifyChain(), { ok: true, count: 0, brokenAt: null, reason: null, head: null });
  });

  test("append-only: decisions add rows, the database refuses UPDATE and DELETE", () => {
    const file = use("b.sqlite");
    const a = recordDecision(sign());
    const r = recordDecision(sign({ decision: "rejected", comment: "Wrong crew" }));
    assert.equal(approvalsFor("job", "J1").length, 2);
    assert.equal(r.prev_hash, a.record_hash);
    closeApprovalsDb();
    const raw = new DatabaseSync(file);
    assert.throws(() => raw.prepare("UPDATE approvals SET signer_name = 'X'").run(), /append-only/);
    assert.throws(() => raw.prepare("DELETE FROM approvals").run(), /append-only/);
    raw.close();
    assert.equal(approvalsFor("job", "J1").length, 2);
  });

  test("consent, name and a reject comment are required", () => {
    use("c.sqlite");
    assert.throws(() => recordDecision(sign({ consentGiven: false })), /Consent/);
    assert.throws(() => recordDecision(sign({ signerName: " " })), /name/);
    assert.throws(() => recordDecision(sign({ decision: "rejected" })), /comment/);
    assert.equal(approvalsFor("job", "J1").length, 0);
  });

  test("stale: a changed snapshot no longer matches the approval", () => {
    use("d.sqlite");
    recordDecision(sign());
    const same = latestStatus({ type: "job", id: "J1", currentHash: hashOf(snap) });
    assert.equal(same.state, "approved");
    assert.equal(same.stale, false);
    const moved = latestStatus({ type: "job", id: "J1", currentHash: hashOf({ ...snap, start: "2027-01-12" }) });
    assert.equal(moved.state, "approved");
    assert.equal(moved.stale, true);
  });

  test("revocation is a new record pointing at the approval", () => {
    use("e.sqlite");
    const a = recordDecision(sign());
    assert.throws(() => recordDecision(sign({ decision: "revoked", comment: "x" })), /revocation/);
    const v = recordDecision(sign({ decision: "revoked", refId: a.id, comment: "Crew reassigned" }));
    const rows = approvalsFor("job", "J1");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].decision, "approved");
    assert.equal(rows[1].ref_id, a.id);
    assert.equal(v.prev_hash, a.record_hash);
    assert.equal(latestStatus({ type: "job", id: "J1", currentHash: hashOf(snap) }).state, "revoked");
    assert.equal(verifyChain().ok, true);
    assert.throws(() => recordDecision(sign({ decision: "revoked", refId: a.id, comment: "again" })), /current approval/);
  });

  test("chain verify catches a tampered row in a copy of the file", () => {
    const file = use("f.sqlite");
    recordDecision(sign());
    recordDecision(sign({ subjectId: "J2" }));
    recordDecision(sign({ subjectId: "J3", signatureMethod: "drawn", signatureSvg: "M10 10 L50 60" }));
    assert.deepEqual({ ok: verifyChain().ok, count: verifyChain().count }, { ok: true, count: 3 });
    closeApprovalsDb();

    const copy = path.join(dir, "f-tampered.sqlite");
    copyFileSync(file, copy);
    const raw = new DatabaseSync(copy);
    raw.exec("DROP TRIGGER approvals_no_update");
    raw.prepare("UPDATE approvals SET signer_name = 'Someone Else' WHERE id = 2").run();
    raw.close();

    use("f-tampered.sqlite");
    const bad = verifyChain();
    assert.equal(bad.ok, false);
    assert.equal(bad.brokenAt, 2);
    assert.match(bad.reason ?? "", /changed/);

    use("f.sqlite");
    assert.equal(verifyChain().ok, true);
  });

  test("chain verify catches a removed row", () => {
    const file = use("g.sqlite");
    recordDecision(sign());
    recordDecision(sign({ subjectId: "J2" }));
    recordDecision(sign({ subjectId: "J3" }));
    closeApprovalsDb();
    const raw = new DatabaseSync(file);
    raw.exec("DROP TRIGGER approvals_no_delete");
    raw.prepare("DELETE FROM approvals WHERE id = 2").run();
    raw.close();
    use("g.sqlite");
    const bad = verifyChain();
    assert.equal(bad.ok, false);
    assert.equal(bad.brokenAt, 3);
  });
});

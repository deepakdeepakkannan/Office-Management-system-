import assert from "node:assert/strict";
import test from "node:test";
import { formatResourceId, resourceCodeFromId } from "./resource-id";

test("formats resource IDs with a fixed prefix and three-digit minimum", () => {
  assert.equal(formatResourceId(1n), "RES-001");
  assert.equal(formatResourceId("10"), "RES-010");
  assert.equal(formatResourceId("999"), "RES-999");
  assert.equal(formatResourceId("1000"), "RES-1000");
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((sequence) => formatResourceId(BigInt(sequence))),
    ["RES-001", "RES-002", "RES-003", "RES-004", "RES-005"],
  );
});

test("rejects non-positive resource ID sequences", () => {
  assert.throws(() => formatResourceId(0n), /positive integer/);
});

test("derives the matching RES code from the persisted organization resource ID", () => {
  assert.equal(resourceCodeFromId("RES-001"), "RES-001");
  assert.equal(resourceCodeFromId("RES-1000"), "RES-1000");
  assert.equal(resourceCodeFromId("CCGHTS-RES-017"), "RES-017");
  assert.throws(() => resourceCodeFromId("EMP001"), /RES/);
});

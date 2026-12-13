import assert from "node:assert/strict";
import test from "node:test";
import { canReturnToLobby, getMatchStage } from "./stage-ui.js";

test("allows leaving a timed-out match unless this wallet has a confirmed deposit", () => {
  assert.equal(canReturnToLobby({ phase: "cancelled", done: false }, false), true);
  assert.equal(canReturnToLobby({ phase: "cancelled", done: false }, undefined), true);
  assert.equal(canReturnToLobby({ phase: "cancelled", done: false }, true), false);
  assert.equal(canReturnToLobby({ phase: "funding", done: false }, false), false);
  assert.equal(canReturnToLobby({ phase: "combat", done: true }, true), true);
});

test("maps on-chain phases to their visible UX stage", () => {
  for (const [phase, expected] of [["funding", "funding"], ["preparation", "preparation"], ["countdown", "countdown"], ["combat", "combat"], ["cancelled", "cancelled"]]) {
    assert.equal(getMatchStage({ mode: "onchain", phase }).name, expected);
  }
  assert.equal(getMatchStage({ mode: "onchain", phase: "combat", done: true }).name, "result");
});

test("keeps casual matches outside the on-chain stage flow", () => {
  assert.equal(getMatchStage({ mode: "casual", phase: "combat" }).onchain, false);
  assert.equal(getMatchStage({ mode: "casual", done: true }).name, "result");
  assert.equal(getMatchStage(null), null);
});

import assert from "node:assert/strict";
import test from "node:test";
import { getMatchStage } from "./stage-ui.js";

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

import assert from "node:assert/strict";
import test from "node:test";

import { getCameraFrame } from "./stage.js";

test("camera keeps the arena and a double-jumping fighter in frame", () => {
  const { y, halfHeight } = getCameraFrame([{ y: 9_000 }, { y: 0 }]);
  assert.ok(y - halfHeight <= 0, "main platform should remain visible");
  assert.ok(y + halfHeight >= 11.5, "fighter and headroom should remain visible");
});

test("camera keeps its normal framing when fighters are on the stage", () => {
  assert.deepEqual(getCameraFrame([{ y: 0 }, { y: 2_000 }]), { y: 2, halfHeight: 4.5 });
});

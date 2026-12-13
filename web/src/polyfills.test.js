import assert from "node:assert/strict";
import test from "node:test";

test("installs browser shims before app dependencies load", async () => {
  const previousProcess = globalThis.process;
  const previousBuffer = globalThis.Buffer;
  globalThis.process = undefined;
  globalThis.Buffer = undefined;
  try {
    await import("./polyfills.js");
    assert.equal(globalThis.process.browser, true);
    assert.equal(globalThis.Buffer.from("ok").toString(), "ok");
  } finally {
    globalThis.process = previousProcess;
    globalThis.Buffer = previousBuffer;
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LOADOUT, createAppearanceSelector, normalizeLoadout } from "./appearance.js";

const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const store = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
});

test("loadout normalization allowlists each slot and falls back safely", () => {
  assert.deepEqual(normalizeLoadout({ body: "feminine", head: "unknown", torso: null, legs: "invalid" }), {
    ...DEFAULT_LOADOUT, body: "feminine", torso: null,
  });
  assert.deepEqual(normalizeLoadout("ember"), { ...DEFAULT_LOADOUT, head: "horns" });
  assert.deepEqual(normalizeLoadout({ ...DEFAULT_LOADOUT, accessory: "wings", weapon: "sunblade", jewelry: "moon-pendant" }), {
    ...DEFAULT_LOADOUT, accessory: "wings", weapon: "sunblade", jewelry: "moon-pendant",
  });
  assert.deepEqual(normalizeLoadout({ ...DEFAULT_LOADOUT, weapon: "untrusted-model" }), DEFAULT_LOADOUT);
  assert.deepEqual(normalizeLoadout(null), DEFAULT_LOADOUT);
});

test("wardrobe restores, applies, persists and resets a valid local loadout", () => {
  store.set("crypto-fighter.appearance", JSON.stringify({ ...DEFAULT_LOADOUT, body: "feminine", head: "horns" }));
  const slots = ["body", "head", "torso", "legs", "accessory"].map((slot) => ({
    dataset: { wardrobeSlot: slot },
    value: "",
  }));
  const listeners = new Map();
  const reset = { addEventListener: (name, callback) => listeners.set(`reset:${name}`, callback) };
  const root = {
    querySelectorAll: () => slots,
    querySelector: () => reset,
    addEventListener: (name, callback) => listeners.set(name, callback),
    contains: (control) => slots.includes(control),
  };
  const applied = [];
  const preview = { setLoadout: (loadout) => applied.push({ ...loadout }) };
  const selector = createAppearanceSelector([{ setLoadout: (loadout) => applied.push({ ...loadout }) }], root, preview);
  assert.deepEqual(slots.map(({ value }) => value), ["feminine", "horns", "tunic", "pants", "cape"]);
  selector.setPlayer(0);
  assert.deepEqual(applied.at(-2), { ...DEFAULT_LOADOUT, body: "feminine", head: "horns" });

  const changed = slots[2];
  changed.value = "jacket";
  listeners.get("change")({ target: { closest: () => changed } });
  assert.equal(JSON.parse(store.get("crypto-fighter.appearance")).torso, "jacket");
  assert.equal(applied.at(-1).torso, "jacket");

  listeners.get("reset:click")();
  assert.deepEqual(JSON.parse(store.get("crypto-fighter.appearance")), DEFAULT_LOADOUT);
  assert.deepEqual(slots.map(({ value }) => value), ["masculine", "crest", "tunic", "pants", "cape"]);
  assert.deepEqual(selector.getLoadout(), DEFAULT_LOADOUT);
  selector.setLoadout({ ...DEFAULT_LOADOUT, body: "feminine" });
  assert.deepEqual(JSON.parse(store.get("crypto-fighter.appearance")), { ...DEFAULT_LOADOUT, body: "feminine" });
  selector.setLocked(true);
  assert.ok(slots.every(({ disabled }) => disabled));
  assert.equal(reset.disabled, true);
  selector.setLocked(false);
});

test("wardrobe remains usable when browser storage is unavailable", () => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
  const root = {
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener() {}, contains: () => false,
  };
  assert.doesNotThrow(() => createAppearanceSelector([], root));
});

test.after(() => {
  if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
  else delete globalThis.localStorage;
});

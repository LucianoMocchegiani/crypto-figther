import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LOADOUT } from "./visuals/appearance.js";
import { equipItem, getEquipped, HISTORY_KEY, makeMatchRecord, readMatchHistory, saveMatchRecord, unequipSlot } from "./hub.js";

const match = { matchId: "room-1", mode: "casual", done: true, tick: 3600, result: { winner: 0 }, players: [{ stocks: 2, damage: 80 }, { stocks: 0, damage: 145 }] };

test("equipment only applies catalog items to compatible slots and preserves body presentation", () => {
  const feminine = { ...DEFAULT_LOADOUT, body: "feminine" };
  assert.equal(equipItem(feminine, "weapon", "armor-guardian"), null);
  assert.deepEqual(equipItem(feminine, "armor", "armor-scout"), {
    ...feminine, head: "horns", torso: "jacket", legs: "greaves",
  });
  assert.deepEqual(unequipSlot({ ...feminine, accessory: "cape" }, "cape"), { ...feminine, accessory: null });
  assert.equal(equipItem(feminine, "cape", "wings").accessory, "wings");
  assert.equal(equipItem(feminine, "weapon", "sunblade").weapon, "sunblade");
  assert.equal(equipItem(feminine, "jewelry", "moon-pendant").jewelry, "moon-pendant");
  assert.equal(equipItem(feminine, "jewelry", "sunblade"), null);
  assert.equal(unequipSlot({ ...feminine, weapon: "sunblade" }, "weapon").weapon, null);
  assert.equal(unequipSlot({ ...feminine, jewelry: "moon-pendant" }, "jewelry").jewelry, null);
});

test("both read-only and editable inventories resolve the same equipped items", () => {
  assert.deepEqual(getEquipped(DEFAULT_LOADOUT), { armor: "armor-guardian", cape: "cape", weapon: null, jewelry: null });
  assert.deepEqual(getEquipped({ ...DEFAULT_LOADOUT, head: "horns", torso: "jacket", legs: "greaves", accessory: "wings", weapon: "sunblade", jewelry: "moon-pendant" }), {
    armor: "armor-scout", cape: "wings", weapon: "sunblade", jewelry: "moon-pendant",
  });
});

test("completed match record stores only local result details and is capped to 50 entries", () => {
  assert.equal(makeMatchRecord({ ...match, done: false }, 0), null);
  assert.deepEqual(makeMatchRecord(match, 0, 123), {
    id: "room-1", at: 123, mode: "casual", outcome: "win", duration: 60,
    players: [{ stocks: 2, damage: 80 }, { stocks: 0, damage: 145 }],
  });
  const store = new Map([[HISTORY_KEY, "[]"]]);
  const storage = { getItem: (key) => store.get(key), setItem: (key, value) => store.set(key, value) };
  for (let i = 0; i < 52; i++) saveMatchRecord({ ...makeMatchRecord(match, 0, i), id: `room-${i}` }, storage);
  assert.equal(readMatchHistory(storage).length, 50);
});

test("malformed or unavailable local history fails closed without throwing", () => {
  const malformed = { getItem: () => "not json" };
  assert.deepEqual(readMatchHistory(malformed), []);
  assert.equal(saveMatchRecord(makeMatchRecord(match, 0), { getItem: () => { throw Error(); }, setItem: () => { throw Error(); } }), false);
  const invalidEntry = { ...makeMatchRecord(match, 0), players: [null, { stocks: 1, damage: 0 }] };
  const invalidStore = { getItem: () => JSON.stringify([invalidEntry]) };
  assert.deepEqual(readMatchHistory(invalidStore), []);
});

import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createFighter } from "./fighter.js";

globalThis.window = { matchMedia: () => ({ matches: false }) };

test("fighter renders, follows combat state, and disposes its scene objects", () => {
  const scene = new THREE.Scene();
  const fighter = createFighter(scene, { base: "#25b7d2", accent: "#59efff", skin: "#f0bd8f", variant: "sky" });
  const [model, shadow] = fighter.root.children;
  assert.ok(model.children.length >= 19);

  fighter.update({ id: 0, x: -2_000, y: 1_000, facing: -1, grounded: false, defending: true }, 0.05, 1);
  assert.ok(fighter.root.position.x < 0);
  assert.ok(fighter.root.position.y > 0);
  assert.equal(model.scale.x, -1);
  assert.ok(model.children.some((object) => object.geometry?.type === "CircleGeometry" && object.visible));
  assert.ok(Math.abs(shadow.getWorldPosition(new THREE.Vector3()).y - 0.015) < 0.001);

  fighter.update({ id: 0, x: -2_000, y: 0, facing: -1, grounded: true, defending: false }, 0.05, 1.1);
  assert.ok(model.children.filter((object) => object.geometry?.type === "CircleGeometry").every((object) => !object.visible));
  fighter.dispose();
  assert.equal(scene.children.length, 0);
});

test("fighter animates attacks, heavy charge, and crouching from authoritative state", () => {
  const scene = new THREE.Scene();
  const fighter = createFighter(scene, { base: "#25b7d2", accent: "#59efff", skin: "#f0bd8f", variant: "sky" });
  const model = fighter.root.getObjectByName("fighter-model");
  const weapon = fighter.root.getObjectByName("weapon");
  const chargeRing = fighter.root.getObjectByName("charge-ring");

  fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: true, crouching: true, attack: "heavy", attackTick: 7 }, 0.05, 1);
  assert.equal(model.scale.y, 0.72);
  assert.equal(weapon.rotation.z, -1.55);

  fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: true, charging: true, charge: 30 }, 0.05, 1.1);
  assert.equal(chargeRing.visible, true);
  assert.ok(weapon.rotation.z < 0);
  fighter.dispose();
});

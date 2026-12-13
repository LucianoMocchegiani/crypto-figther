import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createFighter } from "./fighter.js";

globalThis.window = { matchMedia: () => ({ matches: false }) };

test("fighter renders, follows combat state, and disposes its scene objects", () => {
  const scene = new THREE.Scene();
  const fighter = createFighter(scene, { base: "#54365f", accent: "#ff9acb", skin: "#f5c6ba", variant: "sky" });
  const [model, shadow] = fighter.root.children;
  assert.ok(model.children.length >= 19);
  const horns = fighter.root.getObjectByName("fighter-horns");
  const crest = fighter.root.getObjectByName("fighter-crest");
  assert.ok(fighter.root.getObjectByName("fighter-blush-left"));
  assert.ok(fighter.root.getObjectByName("fighter-blush-right"));
  assert.equal(fighter.root.getObjectByName("fighter-head").geometry.parameters.radius, 0.32);
  assert.equal(fighter.root.getObjectByName("fighter-ears").children.length, 2);
  const clothes = fighter.root.getObjectByName("wardrobe-clothes");
  const rootScale = fighter.root.scale.clone();
  fighter.setLoadout({ body: "feminine", head: "horns", torso: "jacket", legs: "greaves", accessory: "wings", weapon: "sunblade", jewelry: "moon-pendant" });
  assert.equal(horns.visible, true);
  assert.equal(crest.visible, false);
  assert.equal(clothes.getObjectByName("wardrobe-jacket").visible, true);
  assert.equal(clothes.getObjectByName("wardrobe-tunic").visible, false);
  assert.equal(clothes.getObjectByName("wardrobe-greaves").visible, true);
  assert.equal(fighter.root.getObjectByName("wardrobe-wings").visible, true);
  assert.equal(fighter.root.getObjectByName("wardrobe-sunblade").visible, true);
  assert.equal(fighter.root.getObjectByName("wardrobe-moon-pendant").visible, true);
  assert.deepEqual(fighter.root.scale.toArray(), rootScale.toArray());
  fighter.setLoadout({ body: "masculine", head: "crest", torso: null, legs: null, accessory: null });
  assert.equal(horns.visible, false);
  assert.equal(crest.visible, true);
  assert.equal(clothes.getObjectByName("wardrobe-jacket").visible, false);
  assert.equal(clothes.getObjectByName("wardrobe-pants").visible, false);
  assert.equal(fighter.root.getObjectByName("wardrobe-cape").visible, false);
  assert.equal(fighter.root.getObjectByName("wardrobe-wings").visible, false);
  assert.equal(fighter.root.getObjectByName("wardrobe-moon-pendant").visible, false);
  assert.equal(fighter.root.getObjectByName("wardrobe-sunblade").visible, false);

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
  const fighter = createFighter(scene, { base: "#54365f", accent: "#ff9acb", skin: "#f5c6ba", variant: "sky" });
  const model = fighter.root.getObjectByName("fighter-model");
  const torso = fighter.root.getObjectByName("fighter-torso");
  const head = fighter.root.getObjectByName("fighter-head");
  const weapon = fighter.root.getObjectByName("weapon");
  const chargeRing = fighter.root.getObjectByName("charge-ring");
  const attackSlash = fighter.root.getObjectByName("attack-slash");

  fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: true, crouching: true, attack: "heavy", attackVariant: "down-ground", attackTick: 7 }, 0.05, 1);
  assert.equal(model.scale.y, 1);
  assert.ok(torso.position.y < 0.76 && torso.position.y > 0.58);
  assert.ok(head.position.y < 1.24);
  assert.equal(weapon.rotation.z, -1.9);
  assert.equal(attackSlash.visible, true);
  assert.ok(attackSlash.scale.y > attackSlash.scale.x);
  assert.equal(attackSlash.material.color.getHex(), 0xffd166);

  fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: false, attack: "light", attackVariant: "side-air", attackTick: 3 }, 0.05, 1.05);
  assert.ok(torso.position.y > 0.65 && torso.position.y < 0.76);
  assert.ok(attackSlash.scale.x > attackSlash.scale.y);
  assert.ok(attackSlash.position.y > 0.9);

  fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: true, charging: true, charge: 30 }, 0.05, 1.1);
  assert.equal(chargeRing.visible, true);
  assert.ok(weapon.rotation.z < 0);
  fighter.dispose();
});

test("keeps the attack cue readable without animation for reduced-motion users", () => {
  const matchMedia = window.matchMedia;
  window.matchMedia = () => ({ matches: true });
  const scene = new THREE.Scene();
  const fighter = createFighter(scene, { base: "#54365f", accent: "#ff9acb", skin: "#f5c6ba", variant: "sky" });
  const slash = fighter.root.getObjectByName("attack-slash");
  const weapon = fighter.root.getObjectByName("weapon");
  try {
    fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: false, attack: "light", attackVariant: "side-air", attackTick: 3 }, 0.05, 1);
    const pose = weapon.rotation.z;
    fighter.update({ id: 0, x: 0, y: 0, facing: 1, grounded: false, attack: "light", attackVariant: "side-air", attackTick: 5 }, 0.05, 1.1);
    assert.equal(slash.visible, true);
    assert.equal(slash.material.opacity, 0.78);
    assert.equal(weapon.rotation.z, pose);
  } finally {
    fighter.dispose();
    window.matchMedia = matchMedia;
  }
});

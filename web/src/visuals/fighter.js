import * as THREE from "three";
import { normalizeLoadout } from "./appearance.js";

const capsule = (radius, length, material) => new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 8), material);

export function createFighter(scene, palette) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  model.name = "fighter-model";
  root.add(model);
  scene.add(root);

  const armor = new THREE.MeshStandardMaterial({ color: palette.base, roughness: 0.58, metalness: 0.12, flatShading: true });
  const trim = new THREE.MeshStandardMaterial({ color: palette.accent, emissive: palette.accent, emissiveIntensity: 0.12, roughness: 0.4, metalness: 0.18, flatShading: true });
  const skin = new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.8, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: "#21152d", roughness: 0.65, flatShading: true });
  const light = new THREE.MeshStandardMaterial({ color: "#fff1f7", roughness: 0.48 });
  const blush = new THREE.MeshStandardMaterial({ color: "#dc709a", roughness: 0.8 });

  const torso = capsule(0.25, 0.26, armor);
  torso.name = "fighter-torso";
  torso.position.set(0, 0.76, 0);
  torso.scale.set(1.12, 1, 0.9);
  model.add(torso);

  const chest = new THREE.Mesh(new THREE.OctahedronGeometry(0.23, 0), trim);
  chest.scale.set(0.9, 0.76, 0.62);
  chest.position.set(0, 0.8, 0.19);
  model.add(chest);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.12, 0.3), dark);
  belt.position.set(0, 0.52, 0.04);
  model.add(belt);
  const buckle = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), trim);
  buckle.position.set(0, 0.52, 0.21);
  model.add(buckle);

  const cape = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.78, 5), dark);
  cape.position.set(0, 0.48, -0.17);
  cape.rotation.z = Math.PI;
  cape.name = "wardrobe-cape";
  model.add(cape);
  const wings = new THREE.Group();
  wings.name = "wardrobe-wings";
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.7, 4), trim);
    wing.position.set(side * 0.28, 0.72, -0.19);
    wing.rotation.z = side * 0.58;
    wings.add(wing);
  }
  model.add(wings);

  const clothes = new THREE.Group();
  clothes.name = "wardrobe-clothes";
  const fabric = new THREE.MeshStandardMaterial({ color: palette.base, roughness: 0.75, flatShading: true });
  const fabricDark = new THREE.MeshStandardMaterial({ color: palette.base, roughness: 0.8, flatShading: true });
  fabricDark.color.multiplyScalar(0.62);
  const tunic = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.36, 0.09), fabric);
  tunic.position.set(0, 0.75, 0.22);
  tunic.name = "wardrobe-tunic";
  clothes.add(tunic);
  const jacket = new THREE.Group();
  jacket.name = "wardrobe-jacket";
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.37, 0.1), fabricDark);
    panel.position.set(side * 0.1, 0.75, 0.24);
    jacket.add(panel);
  }
  clothes.add(jacket);
  const pants = new THREE.Group();
  pants.name = "wardrobe-pants";
  const greaves = new THREE.Group();
  greaves.name = "wardrobe-greaves";
  for (const side of [-1, 1]) {
    const pantsLeg = new THREE.Group();
    pantsLeg.position.set(side * 0.13, 0.39, 0.02);
    const trouser = capsule(0.125, 0.28, fabricDark);
    trouser.position.y = -0.14;
    pantsLeg.add(trouser);
    pants.add(pantsLeg);
    const greaveLeg = new THREE.Group();
    greaveLeg.position.copy(pantsLeg.position);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.13), armor);
    plate.position.set(0, -0.14, 0.11);
    greaveLeg.add(plate);
    greaves.add(greaveLeg);
  }
  clothes.add(pants, greaves);
  model.add(clothes);

  const pauldron = new THREE.Group();
  pauldron.name = "wardrobe-pauldron";
  const shoulderPlate = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), trim);
  shoulderPlate.position.set(-0.31, 0.94, 0.04);
  pauldron.add(shoulderPlate);
  model.add(pauldron);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 9), skin);
  head.name = "fighter-head";
  head.position.set(0, 1.24, 0.03);
  model.add(head);
  const headPieces = [head];
  const ears = new THREE.Group();
  ears.name = "fighter-ears";
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 5), skin);
    ear.position.set(side * 0.27, 1.25, 0.02);
    ear.rotation.z = -side * Math.PI / 2;
    ears.add(ear);
  }
  model.add(ears);
  headPieces.push(ears);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.54), armor);
  helmet.position.set(0, 1.29, 0.02);
  model.add(helmet);
  headPieces.push(helmet);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.075, 0.13), trim);
  brow.position.set(0, 1.25, 0.29);
  model.add(brow);
  headPieces.push(brow);
  for (const x of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), light);
    eye.position.set(x * 0.09, 1.205, 0.305);
    model.add(eye);
    headPieces.push(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.021, 6, 5), dark);
    pupil.position.set(x * 0.09, 1.205, 0.346);
    model.add(pupil);
    headPieces.push(pupil);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), blush);
    cheek.name = `fighter-blush-${x < 0 ? "left" : "right"}`;
    cheek.position.set(x * 0.155, 1.14, 0.275);
    model.add(cheek);
    headPieces.push(cheek);
  }
  const jewelry = new THREE.Group();
  jewelry.name = "wardrobe-moon-pendant";
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 12), trim);
  chain.position.set(0, 1.03, 0.19);
  chain.rotation.x = Math.PI / 2;
  jewelry.add(chain);
  const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), trim);
  pendant.position.set(0, 0.94, 0.22);
  jewelry.add(pendant);
  jewelry.visible = false;
  model.add(jewelry);

  const crest = new THREE.Group();
  crest.name = "fighter-crest";
  const crestPiece = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 5), trim);
  crestPiece.position.set(0, 1.53, -0.01);
  crest.add(crestPiece);
  model.add(crest);
  const horns = new THREE.Group();
  horns.name = "fighter-horns";
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.37, 5), trim);
    horn.position.set(side * 0.22, 1.49, 0.01);
    horn.rotation.z = -side * 0.58;
    horns.add(horn);
  }
  model.add(horns);
  headPieces.push(crest, horns);
  const headRest = headPieces.map((piece) => [piece, piece.position.y]);
  const setLoadout = (value) => {
    const loadout = normalizeLoadout(value);
    crest.visible = loadout.head === "crest";
    horns.visible = loadout.head === "horns";
    const feminine = loadout.body === "feminine";
    torso.scale.x = feminine ? 1.02 : 1.12;
    chest.scale.x = feminine ? 0.82 : 0.9;
    belt.scale.x = feminine ? 1.08 : 1;
    arms?.forEach((arm, index) => { arm.position.x = (index === 0 ? -1 : 1) * (feminine ? 0.26 : 0.28); });
    clothes.getObjectByName("wardrobe-tunic").visible = loadout.torso === "tunic";
    clothes.getObjectByName("wardrobe-jacket").visible = loadout.torso === "jacket";
    clothes.getObjectByName("wardrobe-pants").visible = loadout.legs === "pants";
    clothes.getObjectByName("wardrobe-greaves").visible = loadout.legs === "greaves";
    cape.visible = loadout.accessory === "cape";
    wings.visible = loadout.accessory === "wings";
    pauldron.visible = loadout.accessory === "pauldron";
    jewelry.visible = loadout.jewelry === "moon-pendant";
    blade.visible = loadout.weapon !== "sunblade";
    relicBlade.visible = loadout.weapon === "sunblade";
  };

  const legs = [];
  for (const x of [-0.13, 0.13]) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.39, 0.02);
    const shin = capsule(0.11, 0.25, armor);
    shin.position.y = -0.13;
    leg.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.34), dark);
    boot.position.set(0.025, -0.29, 0.08);
    leg.add(boot);
    model.add(leg);
    legs.push(leg);
  }

  const arms = [];
  for (const x of [-0.28, 0.28]) {
    const arm = new THREE.Group();
    if (x > 0) arm.name = "weapon-arm";
    arm.position.set(x, 0.94, 0.02);
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.17, 9, 7), armor);
    shoulder.position.set(0, -0.045, 0);
    arm.add(shoulder);
    const upper = capsule(0.09, 0.2, armor);
    upper.position.y = -0.17;
    arm.add(upper);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.12, 9, 7), trim);
    glove.position.set(0, -0.31, 0.04);
    arm.add(glove);
    model.add(arm);
    arms.push(arm);
  }

  const weapon = new THREE.Group();
  weapon.name = "weapon";
  weapon.position.set(0.02, -0.31, 0.19);
  arms[1].add(weapon);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.72, 0.07), trim);
  blade.position.set(0.16, 0.37, 0);
  blade.rotation.z = -0.42;
  weapon.add(blade);
  const relicBlade = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), trim);
  relicBlade.name = "wardrobe-sunblade";
  relicBlade.position.set(0.16, 0.37, 0);
  relicBlade.scale.set(0.6, 3.5, 0.42);
  relicBlade.visible = false;
  weapon.add(relicBlade);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.12), dark);
  guard.position.set(0, 0.04, 0);
  weapon.add(guard);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.25, 6), dark);
  grip.position.set(0, -0.09, 0);
  weapon.add(grip);
  const chargeRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 20), new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  chargeRing.name = "charge-ring";
  chargeRing.position.set(0.16, 0.37, 0.05);
  chargeRing.visible = false;
  weapon.add(chargeRing);
  const attackSlash = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.76, 32, 1, -Math.PI * 0.72, Math.PI * 1.35),
    new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  attackSlash.name = "attack-slash";
  attackSlash.visible = false;
  model.add(attackSlash);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), new THREE.MeshBasicMaterial({ color: "#050a12", transparent: true, opacity: 0.42, depthWrite: false }));
  shadow.position.z = -0.2;
  root.add(shadow);

  const shieldMaterial = new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  const shield = new THREE.Mesh(new THREE.CircleGeometry(0.78, 24), shieldMaterial);
  shield.position.set(0, 0.78, 0.42);
  shield.visible = false;
  model.add(shield);
  const shieldEdge = new THREE.Mesh(new THREE.RingGeometry(0.74, 0.81, 24), new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }));
  shieldEdge.position.copy(shield.position);
  shieldEdge.visible = false;
  model.add(shieldEdge);
  setLoadout({ body: "masculine", head: palette.variant === "ember" ? "horns" : "crest" });

  let x = 0;
  let y = 0;
  let crouchAmount = 0;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    root,
    setLoadout,
    update(player, delta, elapsed) {
      const targetX = player.x / 1000;
      const targetY = player.y / 1000;
      const blend = 1 - Math.exp(-delta * 18);
      const velocityX = (targetX - x) / Math.max(delta, 0.001);
      x += (targetX - x) * blend;
      y += (targetY - y) * blend;
      root.position.set(x, y, 0);
      model.scale.x = player.facing < 0 ? -1 : 1;
      const airborne = !player.grounded;
      const crouchTarget = Boolean(player.crouching && !airborne) ? 1 : 0;
      crouchAmount = reduceMotion ? crouchTarget : crouchAmount + (crouchTarget - crouchAmount) * (1 - Math.exp(-delta * 18));
      const crouch = crouchAmount;
      const run = Math.min(Math.abs(velocityX) / 5, 1);
      const bob = airborne || reduceMotion ? 0 : Math.sin(elapsed * 7 + player.id) * 0.025;
      torso.position.y = 0.76 + bob + (airborne && !reduceMotion ? 0.04 : 0) - 0.18 * crouch;
      torso.rotation.z = -0.16 * crouch;
      chest.position.y = 0.8 + bob - 0.18 * crouch;
      chest.rotation.z = -0.16 * crouch;
      belt.position.y = 0.52 - 0.15 * crouch;
      buckle.position.y = belt.position.y;
      cape.position.y = 0.48 - 0.15 * crouch;
      pauldron.position.y = -0.15 * crouch;
      tunic.position.y = 0.75 - 0.15 * crouch;
      jacket.position.y = -0.15 * crouch;
      headRest.forEach(([piece, restY]) => { piece.position.y = restY + bob + (airborne && !reduceMotion ? 0.06 : 0) - 0.21 * crouch; });
      const attackTick = player.attackTick ?? 0;
      const heavy = player.attack === "heavy";
      const attackStartup = heavy ? 6 : 3;
      const attackDuration = heavy ? 18 : 10;
      const variant = player.attackVariant ?? (airborne ? "neutral-air" : "neutral-ground");
      const direction = variant.startsWith("down") ? "down" : variant.startsWith("side") ? "side" : "neutral";
      const attackPose = !player.attack ? 0 : reduceMotion ? 0.35 : attackTick < attackStartup ? (direction === "down" ? -1.05 : direction === "side" ? -0.25 : -0.8) : attackTick < attackStartup + 2 ? (direction === "down" ? 1.35 : direction === "side" ? 0.85 : 1.05) : 0.2;
      const leftLegRest = airborne && !reduceMotion ? -0.32 : reduceMotion ? 0 : Math.sin(elapsed * 11) * 0.4 * run;
      const rightLegRest = airborne && !reduceMotion ? 0.35 : reduceMotion ? 0 : Math.sin(elapsed * 11 + Math.PI) * 0.4 * run;
      legs[0].position.y = legs[1].position.y = 0.39 - 0.04 * crouch;
      legs[0].rotation.z = 0.55 * crouch + leftLegRest * (1 - crouch);
      legs[1].rotation.z = -0.55 * crouch + rightLegRest * (1 - crouch);
      pants.children.forEach((leg, index) => { leg.rotation.z = index === 0 ? legs[0].rotation.z : legs[1].rotation.z; leg.position.y = legs[0].position.y; });
      greaves.children.forEach((leg, index) => { leg.rotation.z = index === 0 ? legs[0].rotation.z : legs[1].rotation.z; leg.position.y = legs[0].position.y; });
      arms[0].position.y = arms[1].position.y = 0.94 - 0.15 * crouch;
      const leftArmRest = airborne && !reduceMotion ? 0.38 : reduceMotion ? 0 : Math.sin(elapsed * 11 + Math.PI) * 0.24 * run;
      arms[0].rotation.z = 0.25 * crouch + leftArmRest * (1 - crouch);
      arms[1].rotation.z = player.charging ? -0.75 - Math.min(player.charge ?? 0, 60) / 200 : attackPose || (airborne && !reduceMotion ? -0.38 : reduceMotion ? 0 : Math.sin(elapsed * 11) * 0.18 * run);
      weapon.rotation.z = player.charging ? -0.35 : player.attack ? reduceMotion ? -1 : attackTick < attackStartup ? -0.2 : attackTick < attackStartup + 2 ? (direction === "down" ? -1.9 : heavy ? -1.55 : -1.2) : -0.15 : 0;
      chargeRing.visible = Boolean(player.charging);
      chargeRing.material.opacity = 0.25 + Math.min(player.charge ?? 0, 60) / 60 * 0.65;
      chargeRing.rotation.z = reduceMotion ? 0 : elapsed * 2;
      chargeRing.scale.setScalar(0.8 + Math.min(player.charge ?? 0, 60) / 60 * 0.6);
      attackSlash.visible = Boolean(player.attack);
      if (player.attack) {
        const airborneAttack = variant.endsWith("air");
        const chargeScale = heavy ? 1 + Math.min(player.charge ?? 0, 60) / 150 : 1;
        attackSlash.position.set(direction === "side" ? 0.78 : 0.54, direction === "down" ? 0.42 : airborneAttack ? 1.02 : 0.84, 0.46);
        attackSlash.scale.set(
          (direction === "side" ? 1.4 : direction === "down" ? 0.78 : 1) * chargeScale,
          (direction === "side" ? 0.58 : direction === "down" ? 1.28 : 0.9) * chargeScale,
          1,
        );
        attackSlash.rotation.z = (direction === "side" ? -0.2 : direction === "down" ? -0.55 : 0.25) + (reduceMotion ? 0 : Math.max(0, Math.min(1, (attackTick - attackStartup) / 2)) * 0.3);
        attackSlash.material.color.set(heavy ? 0xffd166 : palette.accent);
        const fade = Math.max(0, 1 - (attackTick - attackStartup - 2) / (attackDuration - attackStartup - 2));
        attackSlash.material.opacity = reduceMotion ? 0.78 : attackTick < attackStartup ? 0.4 : attackTick < attackStartup + 2 ? 0.95 : fade * 0.8;
      }
      shield.visible = shieldEdge.visible = player.defending;
      shield.rotation.z = reduceMotion ? 0 : Math.sin(elapsed * 4) * 0.04;
      shieldEdge.rotation.z = shield.rotation.z;
      shieldMaterial.opacity = reduceMotion ? 0.2 : 0.16 + (Math.sin(elapsed * 12) + 1) * 0.06;
      shadow.position.y = (player.grounded ? targetY : 0) + 0.015 - y;
      shadow.scale.setScalar(Math.max(0.45, 1 - Math.abs(targetY) * 0.1));
      shadow.material.opacity = Math.max(0.12, 0.42 - Math.abs(targetY) * 0.06);
    },
    dispose() {
      scene.remove(root);
      root.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      });
    },
  };
}

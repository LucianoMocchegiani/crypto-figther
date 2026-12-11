import * as THREE from "three";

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
  const dark = new THREE.MeshStandardMaterial({ color: "#182237", roughness: 0.65, flatShading: true });
  const light = new THREE.MeshStandardMaterial({ color: "#f7f4e9", roughness: 0.48 });

  const torso = capsule(0.25, 0.26, armor);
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
  model.add(cape);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 9), skin);
  head.position.set(0, 1.24, 0.03);
  model.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.54), armor);
  helmet.position.set(0, 1.29, 0.02);
  model.add(helmet);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.075, 0.13), trim);
  brow.position.set(0, 1.25, 0.25);
  model.add(brow);
  for (const x of [-0.085, 0.085]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), light);
    eye.position.set(x, 1.205, 0.248);
    model.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 5), dark);
    pupil.position.set(x, 1.205, 0.278);
    model.add(pupil);
  }

  if (palette.variant === "ember") {
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.37, 5), trim);
      horn.position.set(side * 0.22, 1.49, 0.01);
      horn.rotation.z = -side * 0.58;
      model.add(horn);
    }
  } else {
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 5), trim);
    crest.position.set(0, 1.53, -0.01);
    model.add(crest);
  }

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

  let x = 0;
  let y = 0;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    root,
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
      const crouching = Boolean(player.crouching && !airborne);
      model.scale.y = crouching ? 0.72 : 1;
      const run = Math.min(Math.abs(velocityX) / 5, 1);
      const bob = airborne || reduceMotion ? 0 : Math.sin(elapsed * 7 + player.id) * 0.025;
      torso.position.y = 0.76 + bob + (airborne && !reduceMotion ? 0.04 : 0);
      head.position.y = 1.24 + bob + (airborne && !reduceMotion ? 0.06 : 0);
      const attackTick = player.attackTick ?? 0;
      const attackStartup = player.attack === "heavy" ? 6 : 3;
      const attackPose = !player.attack ? 0 : attackTick < attackStartup ? -0.8 : attackTick < attackStartup + 2 ? 1.05 : 0.2;
      legs[0].rotation.z = crouching ? 0.55 : airborne && !reduceMotion ? -0.32 : reduceMotion ? 0 : Math.sin(elapsed * 11) * 0.4 * run;
      legs[1].rotation.z = crouching ? -0.55 : airborne && !reduceMotion ? 0.35 : reduceMotion ? 0 : Math.sin(elapsed * 11 + Math.PI) * 0.4 * run;
      arms[0].rotation.z = crouching ? 0.25 : airborne && !reduceMotion ? 0.38 : reduceMotion ? 0 : Math.sin(elapsed * 11 + Math.PI) * 0.24 * run;
      arms[1].rotation.z = player.charging ? -0.75 - Math.min(player.charge ?? 0, 60) / 200 : attackPose || (airborne && !reduceMotion ? -0.38 : reduceMotion ? 0 : Math.sin(elapsed * 11) * 0.18 * run);
      weapon.rotation.z = player.charging ? -0.35 : player.attack ? attackTick < attackStartup ? -0.2 : attackTick < attackStartup + 2 ? (player.attack === "heavy" ? -1.55 : -1.2) : -0.15 : 0;
      chargeRing.visible = Boolean(player.charging);
      chargeRing.material.opacity = 0.25 + Math.min(player.charge ?? 0, 60) / 60 * 0.65;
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

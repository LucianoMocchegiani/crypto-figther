import * as THREE from "three";

const standard = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, ...options });

function addBox(scene, geometry, material, position) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  scene.add(mesh);
  return mesh;
}

export function createArena(scene) {
  const stone = standard("#263451", { metalness: 0.18 });
  const darkStone = standard("#121d33", { metalness: 0.24 });
  const cyan = standard("#48e6ff", { emissive: "#08788a", emissiveIntensity: 1.4, metalness: 0.35 });
  const gold = standard("#f7bd62", { emissive: "#8c4b1b", emissiveIntensity: 0.6, metalness: 0.32 });
  const portal = new THREE.MeshBasicMaterial({ color: "#8ac9ff", transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });

  // Distant floating islands frame the fighting lane without obscuring silhouettes.
  for (const [x, y, width, height] of [[-7.3, -1.6, 3.8, 2.5], [7.1, -1.25, 4.2, 3.1]]) {
    const island = addBox(scene, new THREE.BoxGeometry(width, height, 1.4), darkStone, [x, y, -2.5]);
    island.rotation.z = x < 0 ? -0.1 : 0.1;
    addBox(scene, new THREE.BoxGeometry(width * 0.8, 0.05, 1.45), stone, [x, y + height / 2, -1.65]);
  }

  const portalRing = new THREE.Mesh(new THREE.RingGeometry(2.06, 2.14, 48), portal);
  portalRing.position.set(0, 1.55, -2.25);
  scene.add(portalRing);
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(1.73, 1.77, 48), gold);
  innerRing.position.set(0, 1.55, -2.2);
  scene.add(innerRing);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), i % 2 ? cyan : gold);
    rune.position.set(Math.cos(angle) * 1.91, 1.55 + Math.sin(angle) * 1.91, -2.05);
    scene.add(rune);
  }

  const island = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 2.5, 1.55, 6), darkStone);
  island.position.set(0, -1.12, -0.16);
  island.rotation.y = Math.PI / 6;
  island.castShadow = true;
  scene.add(island);
  for (const [x, scale] of [[-2.6, 1], [0, 0.75], [2.6, 1]]) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.18 * scale, 0.52 * scale, 5), x < 0 ? cyan : gold);
    shard.position.set(x, -2.02, -0.1);
    shard.rotation.x = Math.PI;
    scene.add(shard);
  }

  const main = addBox(scene, new THREE.BoxGeometry(12, 0.38, 1.2), stone, [0, -0.19, 0]);
  main.castShadow = true;
  addBox(scene, new THREE.BoxGeometry(12.05, 0.055, 1.25), cyan, [0, 0.025, 0.06]);
  addBox(scene, new THREE.BoxGeometry(11.65, 0.018, 1.26), gold, [0, -0.04, 0.08]);

  for (const x of [-5.35, -3.5, 3.5, 5.35]) {
    addBox(scene, new THREE.BoxGeometry(0.18, 1.5, 0.24), darkStone, [x, -1.03, -0.3]);
    addBox(scene, new THREE.BoxGeometry(0.34, 0.12, 0.38), stone, [x, -0.35, -0.12]);
  }

  const upper = addBox(scene, new THREE.BoxGeometry(2.15, 0.22, 0.86), stone, [0, 2, 0.12]);
  upper.castShadow = true;
  addBox(scene, new THREE.BoxGeometry(2.18, 0.045, 0.9), gold, [0, 2.13, 0.16]);
  addBox(scene, new THREE.BoxGeometry(1.9, 0.018, 0.92), cyan, [0, 2.09, 0.18]);

  // Floating lights and small ruins add depth while keeping the playfield readable.
  for (const [x, y, scale] of [[-7, 3.1, 1], [-5.6, 4, 0.65], [6.7, 3.8, 0.8], [8, 2.8, 0.55]]) {
    const pillar = addBox(scene, new THREE.BoxGeometry(0.2 * scale, 1.25 * scale, 0.28), stone, [x, y, -1.1]);
    pillar.rotation.z = x < 0 ? 0.08 : -0.08;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13 * scale), x < 0 ? cyan : gold);
    gem.position.set(x, y + 0.75 * scale, -0.75);
    scene.add(gem);
  }

  const floorGlow = new THREE.PointLight(0x276bff, 22, 13, 2);
  floorGlow.position.set(0, -1.6, 1.5);
  scene.add(floorGlow);
  return { main, upper };
}

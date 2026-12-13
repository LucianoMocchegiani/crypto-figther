import * as THREE from "three";
import { createArena } from "./arena.js";

export function getCameraFrame(players) {
  const playerY = players.map(({ y }) => y / 1_000);
  const minY = Math.min(0, ...playerY);
  const maxY = Math.max(2, ...playerY.map((y) => y + 2));
  return { y: (minY + maxY) / 2, halfHeight: Math.max(4.5, (maxY - minY) / 2 + 0.5) };
}

export function createStage(viewport) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#080d1b");
  scene.fog = new THREE.Fog("#10172c", 18, 42);
  const camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 100);
  let cameraY = 1;
  let halfHeight = 4.5;
  camera.position.set(0, cameraY, 20);
  camera.lookAt(0, cameraY, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.setAttribute("aria-label", "Vista 3D de la arena de combate");
  viewport.append(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xb8d8ff, 0x11182b, 2.1));
  const key = new THREE.DirectionalLight(0xffe1ae, 3.1);
  key.position.set(-4, 8, 10);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x438cff, 1.5);
  rim.position.set(5, 2, -3);
  scene.add(rim);

  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 48),
    new THREE.MeshBasicMaterial({ color: "#253b69", transparent: true, opacity: 0.54, depthWrite: false }),
  );
  moon.position.set(0, 3.4, -5);
  scene.add(moon);
  const moonCore = new THREE.Mesh(new THREE.CircleGeometry(1.25, 48), new THREE.MeshBasicMaterial({ color: "#18294c", transparent: true, opacity: 0.7, depthWrite: false }));
  moonCore.position.set(0, 3.4, -4.9);
  scene.add(moonCore);

  const starsGeometry = new THREE.BufferGeometry();
  const positions = [];
  let seed = 4271;
  const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 140; i++) positions.push((random() - 0.5) * 24, random() * 10 - 1, -7 + random() * 2);
  starsGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const stars = new THREE.Points(starsGeometry, new THREE.PointsMaterial({ color: "#c8ddff", size: 0.035, transparent: true, opacity: 0.72, sizeAttenuation: true }));
  scene.add(stars);

  const arena = createArena(scene);
  function resize() {
    const width = Math.max(viewport.clientWidth, 1);
    const height = Math.max(viewport.clientHeight, 1);
    const aspect = width / height;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  resize();

  return {
    scene, camera, renderer, arena,
    render(players = [], delta = 1 / 60) {
      const frame = getCameraFrame(players);
      const blend = 1 - Math.exp(-8 * delta);
      cameraY += (frame.y - cameraY) * blend;
      halfHeight += (frame.halfHeight - halfHeight) * blend;
      camera.position.y = cameraY;
      camera.lookAt(0, cameraY, 0);
      const aspect = Math.max(viewport.clientWidth, 1) / Math.max(viewport.clientHeight, 1);
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    },
    dispose() {
      observer.disconnect();
      scene.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

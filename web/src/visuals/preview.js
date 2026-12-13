import * as THREE from "three";
import { createFighter } from "./fighter.js";

export function createWardrobePreview(viewport, palette) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1.2, -1.2, 0.1, 20);
  camera.position.set(0, 0.88, 6);
  camera.lookAt(0, 0.88, 0);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute("aria-hidden", "true");
  viewport.append(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xc7ddff, 0x17213a, 2));
  const key = new THREE.DirectionalLight(0xffe1ae, 2.5);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const fighter = createFighter(scene, palette);

  function resize() {
    const width = Math.max(viewport.clientWidth, 1);
    const height = Math.max(viewport.clientHeight, 1);
    const halfHeight = 1.15;
    camera.left = -halfHeight * width / height;
    camera.right = halfHeight * width / height;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  resize();

  return {
    setLoadout(loadout) {
      fighter.setLoadout(loadout);
      renderer.render(scene, camera);
    },
    dispose() {
      observer.disconnect();
      fighter.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

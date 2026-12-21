import * as THREE from "three/webgpu";
import { abs, color, min, positionLocal, smoothstep } from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { lighting } from "./cockpit/lighting.js";

function glassMaterial(width, height) {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });
  // The upper corners of the ship's octagonal opening are cut more deeply.
  const p = positionLocal.xy;
  const dx = abs(p.x)
    .negate()
    .add(width / 2);
  const dy = abs(p.y)
    .negate()
    .add(height / 2);
  const cut = p.y.greaterThan(0).select(1.025, 0.59);
  const distance = min(min(dx, dy), dx.add(dy).sub(cut).mul(Math.SQRT1_2));
  const edge = smoothstep(0, 0.16, distance).oneMinus();
  const reflection = abs(
    p.y.sub(height / 2 - 0.22).add(p.x.mul(p.x).mul(0.02)),
  );
  const strip = smoothstep(0.01, 0.06, reflection)
    .oneMinus()
    .mul(smoothstep(0.52, 0.78, abs(p.x)).oneMinus());
  material.colorNode = color(0x8eb6cf).add(edge.mul(0.25)).add(strip.mul(0.5));
  material.opacityNode = edge.mul(0.105).add(strip.mul(0.06)).add(0.026);
  return material;
}

export async function loadCabin(scene) {
  const url = new URL("./spaceship.glb", import.meta.url);
  const { scene: ship } = await new GLTFLoader().loadAsync(url.href);
  const glass = ship.getObjectByName("WindowGlass");
  if (!glass?.isMesh || !ship.getObjectByName("WindowFrame")) {
    throw new Error("spaceship.glb must contain WindowGlass and WindowFrame.");
  }
  const bounds = new THREE.Box3().setFromObject(glass);
  const size = bounds.getSize(new THREE.Vector3());
  glass.material.dispose();
  glass.material = glassMaterial(size.x, size.y);
  scene.add(ship);
  lighting(scene);
  return glass;
}

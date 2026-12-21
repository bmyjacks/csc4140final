import * as THREE from "three/webgpu";
import { abs, color, min, mix, positionLocal, smoothstep } from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { lighting } from "./cockpit/lighting.js";

export function glassMaterial(glass, exterior, outside) {
  const { x: width, y: height } = new THREE.Box3()
    .setFromObject(glass)
    .getSize(new THREE.Vector3());
  const material = new THREE.MeshBasicNodeMaterial();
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
  const tint = color(0x8eb6cf).add(edge.mul(0.25)).add(strip.mul(0.5));
  const opacity = edge.mul(0.105).add(strip.mul(0.06)).add(0.026);
  material.colorNode = outside.select(
    color(0xff00ff),
    mix(exterior.rgb, tint, opacity),
  );
  return material;
}

export async function loadCabin(scene) {
  const url = new URL("./spaceship.glb", import.meta.url);
  const { scene: ship } = await new GLTFLoader().loadAsync(url.href);
  const glass = ship.getObjectByName("WindowGlass");
  if (!glass?.isMesh || !ship.getObjectByName("WindowFrame")) {
    throw new Error("spaceship.glb must contain WindowGlass and WindowFrame.");
  }
  scene.add(ship);
  lighting(scene);
  return { ship, glass };
}

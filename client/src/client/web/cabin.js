import * as THREE from "three/webgpu";
import {
  abs,
  cameraPosition,
  color,
  float,
  min,
  mix,
  modelPosition,
  positionGeometry,
  smoothstep,
} from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { lighting } from "./cockpit/lighting.js?v=p2";

function bridgeTint(glass, exterior) {
  const { x: width, y: height } = new THREE.Box3()
    .setFromObject(glass)
    .getSize(new THREE.Vector3());
  // The upper corners of the ship's octagonal opening are cut more deeply.
  const p = positionGeometry.xy;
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
  return mix(exterior, tint, opacity);
}

export function setBridgeGlass(glass, { exterior, coverage, overlay }) {
  const material = new THREE.MeshBasicNodeMaterial();
  // The GLB pane is translated, with local axes aligned to the ship. Push
  // the opaque image behind the wings along each ray, preserving the outline.
  const sight = positionGeometry.add(modelPosition).sub(cameraPosition);
  material.positionNode = positionGeometry.add(
    sight.mul(float(1.1).div(sight.z.negate().max(0.01))),
  );
  const view = bridgeTint(glass, exterior);
  const pane = overlay ? overlay(view, positionGeometry.xy) : view;
  material.colorNode = pane.mul(coverage);
  glass.material.dispose();
  glass.material = material;
}

export function setLoungeGlass(glass, { exterior, coverage, overlay }) {
  const material = new THREE.MeshBasicNodeMaterial();
  // The round opening has a 54 cm radius in the local ZY plane.
  const rim = smoothstep(0.43, 0.54, positionGeometry.zy.length());
  const tinted = mix(exterior, color(0x8eb6cf), rim.mul(0.105).add(0.026));
  const pane = overlay ? overlay(tinted, positionGeometry.zy.mul(4)) : tinted;
  material.colorNode = pane.mul(coverage);
  glass.material.dispose();
  glass.material = material;
}

export async function loadCabin(scene) {
  const url = new URL("./spaceship.glb?v=152ea3b", import.meta.url);
  const { scene: ship } = await new GLTFLoader().loadAsync(url.href);
  function pane(name, frame) {
    const glass = ship.getObjectByName(name);
    if (!glass?.isMesh || !ship.getObjectByName(frame)) {
      throw new Error(`spaceship.glb must contain ${name} and ${frame}.`);
    }
    return glass;
  }
  const bridge = pane("WindowGlass", "WindowFrame");
  const lounge = pane("LoungeGlass", "LoungeWindowFrame");
  scene.add(ship);
  const lights = lighting(scene, bridge, lounge);
  return { ship, bridge, lounge, lights };
}

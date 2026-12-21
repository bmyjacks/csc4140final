import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  bindAlice,
  bridgeHeading,
  inReach,
} from "../src/client/web/cockpit/alice.js";

const bytes = readFileSync(new URL("../art/spaceship.glb", import.meta.url));
const { nodes } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
const shared = {
  emissiveIntensity: 1,
  clone() {
    return { ...this };
  },
};

// Exercise the shipped pivots without importing Three.js in Node.
function rig(node) {
  const children = (node.children ?? []).map((i) => rig(nodes[i]));
  const [x, y, z] = node.translation ?? [0, 0, 0];
  return {
    position: {
      x,
      y,
      z,
      clone() {
        return { ...this };
      },
    },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { y: 1 },
    material: shared,
    getObjectByName(name) {
      if (node.name === name) return this;
      for (const child of children) {
        const found = child.getObjectByName(name);
        if (found) return found;
      }
    },
  };
}

const spawn = { x: 0, y: 1.81, z: 3.12 };
const robot = nodes.find((node) => node.name === "ARC-07");

test("Alice is visible from narrow and wide starts and interaction checks height", () => {
  const berth = rig(robot).getObjectByName("Chassis").position;
  assert.ok(inReach(spawn, berth));
  assert.ok(!inReach({ ...spawn, y: 4.45 }, berth));
  assert.ok(!inReach({ x: 0, y: 1.54, z: -3 }, berth));
  assert.equal(bridgeHeading(16 / 9), 0);
  const yaw = Math.atan2(spawn.x - berth.x, spawn.z - berth.z);
  for (const aspect of [390 / 844, 1, 16 / 9]) {
    const halfFov = Math.atan(Math.tan((27 * Math.PI) / 180) * aspect);
    assert.ok(Math.abs(yaw - bridgeHeading(aspect)) < halfFov);
  }
});

test("the embedded rig tracks the player and isolates the speaking light", () => {
  const root = rig(robot);
  const body = root.getObjectByName("Chassis");
  const head = root.getObjectByName("Cranium");
  const eye = root.getObjectByName("PortEye");
  const arm = root.getObjectByName("StarboardArm");
  const beacon = root.getObjectByName("Telemetry_beacon004");
  const camera = { position: { ...spawn } };
  const alice = bindAlice(root, camera, { matches: false });
  alice.update(0.1, 1400);
  assert.ok(eye.scale.y < 0.1);
  assert.notEqual(body.position.y, 1.54);
  const idle = arm.rotation.z;
  alice.speaking = true;
  alice.update(0.1, 1400);
  assert.ok(arm.rotation.z > idle);
  assert.notEqual(beacon.material.emissiveIntensity, 1);
  assert.equal(shared.emissiveIntensity, 1);
  camera.position = { ...body.position, y: 4 };
  alice.speaking = false;
  alice.update(0.1, 2000);
  assert.ok(head.rotation.x < 0 && head.rotation.x > -1);
  assert.equal(eye.scale.y, 1);
  assert.equal(beacon.material.emissiveIntensity, 1);
});

test("reduced motion keeps the gaze but suppresses idle and speaking effects", () => {
  const root = rig(robot);
  const alice = bindAlice(root, { position: spawn }, { matches: true });
  alice.update(0.1, 0);
  const pose = () => [
    root.getObjectByName("Chassis").position.y,
    root.getObjectByName("Cranium").rotation.x,
    root.getObjectByName("PortEye").scale.y,
    root.getObjectByName("PortArm").rotation.z,
    root.getObjectByName("Telemetry_beacon002").material.emissiveIntensity,
  ];
  const still = pose();
  alice.speaking = true;
  alice.update(0.1, 1400);
  assert.deepEqual(pose(), still);
});

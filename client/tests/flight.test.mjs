import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  bindDoors,
  move,
  tickDoors,
} from "../src/client/web/cockpit/layout.js";

// Read the actual node names and local translations without loading textures.
const bytes = readFileSync(new URL("../art/spaceship.glb", import.meta.url));
const { nodes } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
function object(node) {
  const [x, y, z] = node.translation;
  return {
    position: { x, y, z },
    getObjectByName(name) {
      return object(nodes[node.children.find((i) => nodes[i].name === name)]);
    },
  };
}

function setup() {
  const doors = bindDoors({
    getObjectByName: (name) => object(nodes.find((n) => n.name === name)),
  });
  const p = { x: 0, y: 1.81, z: 3.12 };
  function travel(x, y, z) {
    const n = Math.ceil(Math.hypot(x, y, z) / 0.05);
    for (let i = 0; i < n; i++) {
      tickDoors(doors, p, 0.05 / 3.2);
      move(p, { x: x / n, y: y / n, z: z / n }, doors);
    }
  }
  return { doors, p, travel };
}

test("closed panels stop the player; both leaves and the collider open together", () => {
  const { doors, p } = setup();
  const hatch = doors[0];
  move(p, { x: 0, y: 0, z: 5 }, doors);
  assert.ok(p.z < hatch.center.z);
  tickDoors(doors, p, 0.05);
  assert.ok(hatch.right.position.x > 0);
  assert.equal(hatch.left.position.x, -hatch.right.position.x);
  move(p, { x: 0, y: 0, z: 1 }, doors);
  assert.ok(p.z < hatch.center.z);
  tickDoors(doors, p, 1);
  assert.equal(hatch.right.position.x, 1.1);
  move(p, { x: 0, y: 0, z: 1 }, doors);
  assert.ok(p.z > hatch.center.z);
});

test("all rooms are reachable, and hatches close behind the player", () => {
  const { doors, p, travel } = setup();
  travel(0, 0, 14 - p.z);
  assert.ok(Math.abs(p.z - 14) < 0.001);
  assert.equal(doors[0].fraction, 0);
  travel(5, 0, 0);
  assert.ok(p.x > 4.99);
  travel(-10, 0, 0);
  assert.ok(p.x < -4.99);
  assert.equal(doors[1].fraction, 0);
  travel(0, 0, 10);
  assert.ok(p.z < 17.6);
});

test("floor, ceiling and lintel bound vertical motion", () => {
  const { p, travel } = setup();
  travel(0, -6, 0);
  assert.ok(p.y >= 0.32);
  travel(0, 8, 0);
  assert.ok(p.y > 4 && p.y < 5);
  travel(0, 0, 5);
  assert.ok(p.z < 5.6);
  travel(0, -2.6, 0);
  travel(0, 0, 5);
  assert.ok(p.z > 9);
  travel(0, 4, 0);
  assert.ok(p.y > 2.6 && p.y < 3.2);
});

test("a seat blocks forward travel but can be flown over; glass permits sliding", () => {
  const { p, travel } = setup();
  travel(0, -0.4, 0);
  travel(0, 0, -8);
  assert.ok(p.z > -2 && p.z < -1.5);
  travel(0, 1, 0);
  travel(0, 0, -8);
  assert.ok(p.z < -4 && p.z > -4.8);
  const z = p.z;
  travel(1.2, 0, -1.2);
  assert.ok(p.x > 1.19);
  assert.ok(Math.abs(p.z - z) < 0.001);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  bindDoors,
  radius,
  tickDoors,
} from "../src/client/web/cockpit/layout.js";
import { advance, maxSpeed } from "../src/client/web/cockpit/motion.js";

const idle = { x: 0, y: 0, z: 0 };
const right = { x: 1, y: 0, z: 0 };

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
}

function move(p, delta, doors) {
  const seconds = Math.hypot(delta.x, delta.z) / maxSpeed;
  advance(p, { ...idle }, delta, doors, seconds);
}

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

test("bridge and lounge hatches never open together at maximum speed", () => {
  // Give each sensor its closest possible X at every Z. This lets the
  // first door stay open as long as possible and the second open early.
  for (const direction of [1, -1]) {
    for (const dt of [0.1, 1 / 60]) {
      const { doors } = setup();
      const pair = doors.slice(0, 2);
      if (direction < 0) pair.reverse();
      const [from, to] = pair;
      const eye = { x: from.center.x, y: 1.81, z: from.center.z };
      tickDoors(pair, eye, 1);
      assert.equal(from.fraction, 1);
      while ((to.center.z - eye.z) * direction > 0) {
        eye.z += direction * maxSpeed * dt;
        for (const door of pair) {
          eye.x = door.center.x;
          tickDoors([door], eye, dt);
        }
        assert.ok(from.fraction === 0 || to.fraction === 0);
      }
      assert.equal(to.fraction, 1);
    }
  }
});

test("walk around the lounge table to the sofa facing the porthole", () => {
  const { p, travel } = setup();
  const [x, , z] = nodes.find((n) => n.name === "LoungeGlass").translation;
  travel(0, 0, z - p.z);
  travel(9, 0, 0);
  near(p.x, 6.53 - radius);
  travel(0, 0, 1.8);
  travel(8 - p.x, 0, 0);
  travel(0, 0, -1.8);
  travel(2, 0, 0);
  near(p.x, 8.61 - radius);
  assert.ok(p.x < x);
  near(p.y, 1.81);
  near(p.z, z);
});

test("low cabinets block the player even below eye level", () => {
  for (const side of [-1, 1]) {
    const { doors } = setup();
    const p = { x: side * 1.59, y: 1.81, z: -3.1 };
    move(p, { x: 0, z: -1 }, doors);
    assert.ok(p.z >= -3.57 + radius - 1e-8);
    near(p.y, 1.81);
  }
});

test("walking follows heading and ignores vertical input", () => {
  const { p, doors } = setup();
  const v = { ...idle, y: 2 };
  advance(p, v, { x: 0, y: 10, z: -1 }, doors, 0.5, Math.PI / 2);
  near(p.x, -1.6);
  near(p.z, 3.12);
  near(p.y, 1.81);
  near(v.y, 0);
});

test("vertical input alone cannot lift the player or carry momentum", () => {
  const { p, doors } = setup();
  const v = { x: 1, y: 3, z: 1 };
  const start = { ...p };
  advance(p, v, { x: 0, y: 1, z: 0 }, doors, 1);
  assert.deepEqual(p, start);
  assert.deepEqual(v, idle);
});

test("the seat blocks forward travel and allows sliding sideways", () => {
  const { p, travel } = setup();
  travel(0, 0, -8);
  assert.ok(p.z > -2 && p.z < -1.5);
  const z = p.z;
  travel(0.3, 0, -0.3);
  near(p.x, 0.3);
  near(p.z, z);
  near(p.y, 1.81);
});

test("walking speed and immediate stop are independent of frame rate", () => {
  for (const fps of [16, 30, 60, 120]) {
    const { p, doors } = setup();
    const v = { ...idle };
    for (let i = 0; i < fps; i++) advance(p, v, right, doors, 1 / fps);
    near(v.x, 3.2);
    near(p.x, 3.2);
    advance(p, v, idle, doors, 1 / fps);
    near(v.x, 0);
    near(p.x, 3.2);
  }
});

test("diagonal walking shares one speed budget", () => {
  const { p, doors } = setup();
  const v = { ...idle };
  const diagonal = { x: 1, y: 1, z: -1 };
  advance(p, v, diagonal, doors, 0.5);
  near(Math.hypot(v.x, v.y, v.z), 3.2);
  near(v.y, 0);
  near(v.x, -v.z);
});

test("reversing direction takes effect immediately", () => {
  const { p, doors } = setup();
  const v = { ...idle, x: -1.6 };
  advance(p, v, right, doors, 0.5);
  near(v.x, 3.2);
  near(p.x, 1.6);
  advance(p, v, { x: -1, z: 0 }, doors, 0.5);
  near(v.x, -3.2);
  near(p.x, 0);
});

test("opening a hatch after key release leaves the player stationary", () => {
  const { p, doors } = setup();
  const v = { ...idle, z: 3.2 };
  advance(p, v, { x: 0, z: 1 }, doors, 1);
  near(v.z, 0);
  const stoppedAt = p.z;
  tickDoors(doors, p, 1);
  advance(p, v, idle, doors, 1);
  near(p.z, stoppedAt);
});

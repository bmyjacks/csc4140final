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

// Drive geometry checks with a fresh velocity for each requested displacement.
function move(p, delta, doors) {
  const seconds = Math.hypot(delta.x, delta.y, delta.z) / 3.2;
  const velocity = {
    x: delta.x / seconds,
    y: delta.y / seconds,
    z: delta.z / seconds,
  };
  advance(p, velocity, idle, false, doors, seconds);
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

test("the lounge porthole stops flight above the sofa", () => {
  const { p, travel } = setup();
  const [x, y, z] = nodes.find((n) => n.name === "LoungeGlass").translation;
  travel(0, y - p.y, z - p.z);
  travel(x + 1, 0, 0);
  assert.ok(p.x > x - 0.5 && p.x <= x - radius);
  near(p.y, y);
  near(p.z, z);
});

test("both instrument cabinets support the player below the bridge window", () => {
  for (const side of [-1, 1]) {
    const { p, travel } = setup();
    travel(0, 0.6, 0);
    travel(side * 2.17, 0, 0);
    travel(0, 0, -4.03 - p.z);
    near(p.z, -4.03);
    travel(0, -3, 0);
    near(p.y, 0.763 + radius);
  }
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

test("thrust, drift and braking distances are independent of frame rate", () => {
  for (const fps of [16, 30, 60, 120]) {
    const { p, doors } = setup();
    const v = { ...idle };
    for (let i = 0; i < fps; i++) advance(p, v, right, false, doors, 1 / fps);
    near(v.x, 3.2);
    near(p.x, 1.6);
    for (let i = 0; i < fps / 2; i++)
      advance(p, v, idle, false, doors, 1 / fps);
    near(v.x, 3.2);
    near(p.x, 3.2);
    for (let i = 0; i < fps / 2; i++)
      advance(p, v, right, true, doors, 1 / fps);
    near(v.x, 0);
    near(p.x, 4);
  }
});

test("braking stops within a step, never reverses or applies held thrust", () => {
  for (const speed of [0.8, 1.6, 3.2, 0.023]) {
    const { p, doors } = setup();
    const v = { ...idle, x: speed };
    advance(p, v, right, true, doors, 0.57);
    near(v.x, 0);
    near(p.x, speed ** 2 / (2 * 6.4));
  }
});

test("diagonal thrust shares one acceleration and speed budget", () => {
  const { p, doors } = setup();
  const v = { ...idle };
  const diagonal = { x: 1, y: 1, z: -1 };
  advance(p, v, diagonal, false, doors, 0.5);
  near(Math.hypot(v.x, v.y, v.z), 1.6);
  advance(p, v, diagonal, false, doors, 0.7);
  near(Math.hypot(v.x, v.y, v.z), 3.2);
  near(v.x, v.y);
  near(v.x, -v.z);
});

test("opposing thrust crosses zero and reverses direction", () => {
  const { p, doors } = setup();
  const v = { ...idle, x: -1.6 };
  advance(p, v, right, false, doors, 0.5);
  near(v.x, 0);
  near(p.x, -0.4);
  advance(p, v, right, false, doors, 0.5);
  near(v.x, 1.6);
  near(p.x, 0);
});

test("impacts cancel inward velocity and preserve sliding after contact", () => {
  const { doors } = setup();
  const p = { x: 0, y: 2.8, z: -4 };
  const v = { x: 1, y: 0, z: -2 };
  advance(p, v, idle, false, doors, 0.5);
  near(v.z, 0);
  near(v.x, 1);
  advance(p, v, idle, false, doors, 0.5);
  near(p.x, 1);
  near(p.z, -4.28);
  advance(p, v, { ...idle, z: 1 }, false, doors, 0.1);
  near(v.z, 0.32);
  v.y = 2;
  advance(p, v, idle, false, doors, 1);
  near(v.y, 0);
  near(v.x, 1);
});

test("drift into a closed hatch does not resume when the panels open", () => {
  const { p, doors } = setup();
  const v = { ...idle, z: 3.2 };
  advance(p, v, idle, false, doors, 1);
  near(v.z, 0);
  const stoppedAt = p.z;
  tickDoors(doors, p, 1);
  advance(p, v, idle, false, doors, 1);
  near(p.z, stoppedAt);
});

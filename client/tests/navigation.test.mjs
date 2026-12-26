import assert from "node:assert/strict";
import test from "node:test";
import {
  bindHelm,
  canSteer,
  nearHelm,
  steering,
} from "../src/client/web/cockpit/helm.js";
import { navigation } from "../src/client/web/cockpit/navigation.js";
import { jumpDrive } from "../src/client/web/cockpit/jump.js";
import { voyage } from "../src/client/web/cockpit/voyage.js";
import { canDeploy, waypoint } from "../src/client/web/cockpit/storm.js";
import { tickDoors } from "../src/client/web/cockpit/layout.js";
import { advance } from "../src/client/web/cockpit/motion.js";

const west = { x: -1, y: 0, z: 0 };
const consoleView = { x: -5, y: 1.582, z: 14 };

test("LingBot keeps held keys and accepts changes between frame batches", (t) => {
  globalThis.window = new EventTarget();
  globalThis.document = { querySelector: () => ({ style: {} }) };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const messages = [];
  const stations = { seated: true, moving: true, stick: { update() {} } };
  const nav = navigation(voyage, () => {});
  nav.connect((raw) => messages.push(JSON.parse(raw)), {
    firstSector: "pelagos",
  });
  const helm = bindHelm(stations, new AbortController().signal, nav.steer);
  const sky = { live: true };
  const update = (status) => helm.enable(canSteer(stations, nav, sky, status));
  update("STREAMING");
  helm.press("KeyW");
  stations.moving = false;
  update("PENDING");
  helm.press("KeyD");
  window.dispatchEvent(Object.assign(new Event("keyup"), { code: "KeyW" }));
  update("STREAMING");
  assert.deepEqual(
    messages.map((m) => m.actions),
    [[], ["W"], ["W", "D"], ["D"]],
  );
  assert.ok(messages.every((m) => m.active));
  sky.paused = true;
  update("PENDING");
  assert.equal(messages.at(-1).active, false);
  sky.paused = false;
  stations.seated = false;
  assert.equal(canSteer(stations, nav, sky, "PENDING"), false);
  stations.seated = true;
  nav.disconnect();
  assert.equal(canSteer(stations, nav, sky, "PENDING"), false);
});

test("navigation switches under cover, restores the visit on reconnect and resets on restart", () => {
  let trip = voyage({ jumpPreview: true });
  const nav = navigation(
    () => trip,
    () => {},
  );
  const messages = [];
  const connect = () =>
    nav.connect(
      (raw) => {
        messages.push(JSON.parse(raw));
        return true;
      },
      { firstSector: "ember-rift" },
    );
  connect();
  assert.equal(trip.current.name, "Ember Rift");
  nav.steer(true, ["A"]);
  nav.steer(false, []);
  trip.update(0, true);
  trip.update(8100, true);
  nav.update();
  assert.equal(messages.length, 2);
  trip.update(9000, true);
  nav.update();
  nav.update();
  assert.equal(trip.current.name, "Pelagos");
  assert.equal(nav.waiting, true);
  assert.deepEqual(messages, [
    { type: "helm", active: true, actions: ["A"] },
    { type: "helm", active: false, actions: [] },
    { type: "sector", number: 2 },
  ]);
  nav.receive({ type: "sector-loading" });
  assert.equal(nav.waiting, false);
  nav.disconnect();
  nav.steer(true, ["W"]);
  connect();
  assert.equal(messages.length, 4);
  assert.equal(messages.at(-1).number, 2);
  trip = voyage();
  nav.restart();
  assert.equal(trip.current.name, "Ember Rift");
  assert.equal(messages.at(-1).number, 1);
});

test("only nearby pilots can engage the helm; input has a circular limit and dead zone", () => {
  assert.equal(nearHelm({ x: 0, y: 1.81, z: 3.12 }), false);
  assert.equal(nearHelm({ x: 0, y: 1.81, z: -1.38 }), true);
  assert.equal(nearHelm({ x: 0, y: 4, z: -2.49 }), false);
  assert.deepEqual(steering(0, 0), { x: 0, y: 0, magnitude: 0, actions: [] });
  assert.deepEqual(steering(0.05, -0.09).actions, []);
  assert.deepEqual(steering(-1, -1).actions, ["S", "A"]);
  const diagonal = steering(1, 1);
  assert.deepEqual(diagonal.actions, ["W", "D"]);
  assert.equal(diagonal.magnitude, 1);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.y) - 1) < 1e-6);
  assert.deepEqual(steering(4, 4), diagonal);
  assert.equal(steering(0.3, 0.4).magnitude, 0.5);
});

test("the jump accelerates, covers both panes, then releases without reversing", () => {
  assert.equal(jumpDrive(-1).active, false);
  assert.equal(jumpDrive(0).speed, 0);
  assert.equal(jumpDrive(0.8).veil, 1);
  assert.equal(jumpDrive(2.4).veil, 1);
  assert.ok(jumpDrive(3).veil > 0 && jumpDrive(3).veil < 1);
  let distance = 0;
  for (let i = 1; i < 340; i++) {
    const fx = jumpDrive(i / 100);
    assert.ok(fx.active && fx.distance > distance);
    distance = fx.distance;
  }
  assert.equal(jumpDrive(3.4).active, false);
  assert.equal(jumpDrive(3.4).veil, 0);
});

test("a hold freezes the jump and the subsequent alarm counts jump time", () => {
  const trip = voyage();
  trip.update(0, true);
  const previous = trip.current;
  assert.equal(trip.update(90000, true), "jump");
  assert.equal(trip.departure, previous);
  trip.update(91200, false);
  const distance = trip.drive.distance;
  trip.update(191200, true);
  assert.equal(trip.drive.distance, distance);
  assert.equal(trip.update(193400, true), "next");
  assert.equal(trip.current.remaining, 90);
  assert.equal(trip.update(220000, true), "warning");
  assert.equal(trip.storm.remaining, 20);
  assert.equal(trip.current.remaining, 63.4);
  trip.update(223000, false);
  trip.update(323000, true);
  assert.equal(trip.storm.remaining, 17);
  assert.equal(trip.update(340000, true), "impact");
  assert.equal(trip.storm.deploy(consoleView, west), false);
  assert.equal(trip.update(341400, true), "failed");
  trip.update(900000, true);
  assert.equal(trip.storm.state, "failed");
  assert.equal(trip.current.remaining, 63.4);
});

test("the console checks side, height, distance, orientation and exact deadline", () => {
  const trip = voyage();
  trip.update(0, true);
  const storm = trip.storm;
  assert.equal(storm.deploy(consoleView, west), false);
  trip.update(120000, true);
  for (const position of [
    { ...consoleView, y: 4 },
    { ...consoleView, x: -3 },
    { ...consoleView, z: 17 },
  ]) {
    assert.equal(storm.deploy(position, west), false);
  }
  const east = { x: 1, y: 0, z: 0 };
  assert.equal(storm.deploy(consoleView, east), false);
  assert.equal(storm.deploy({ ...consoleView, x: -7 }, east), false);
  trip.update(139999, true);
  assert.ok(storm.deploy(consoleView, west));
  assert.equal(storm.deploy(consoleView, west), false);
  assert.equal(trip.update(140000, true), "impact");
  assert.equal(trip.update(141400, true), "recovery");
  assert.equal(trip.update(144800, true), "clear");
  assert.equal(trip.current.remaining, 63.4);
  trip.update(145800, true);
  assert.equal(trip.current.remaining, 62.4);
  trip.update(500000, true);
  assert.equal(storm.state, "clear");
  assert.equal(storm.active, false);
});

test("shield directions lead a standing player around the lounge table", () => {
  const p = { x: 8, y: 1.81, z: 14 };
  const [, , aisle, label] = waypoint(p);
  assert.equal(label, "Around table");
  assert.equal(waypoint({ ...p, z: aisle })[3], "Lounge exit");
});

test("walking from the pilot aisle reaches the shield through both hatches within 20 seconds", () => {
  const position = { x: 0, y: 1.81, z: -1.38 };
  const velocity = { x: 0, y: 0, z: 0 };
  const doors = [
    [0, 5.81, "x", "z"],
    [2.44, 14, "z", "x"],
    [-2.44, 14, "z", "x"],
  ].map(([x, z, along, normal]) => ({
    center: { x, z },
    along,
    normal,
    left: { position: {} },
    right: { position: {} },
    target: 0,
    fraction: 0,
  }));
  const trip = voyage({ stormPreview: true });
  trip.update(0, true);
  assert.equal(trip.update(4000, true), "warning");
  let frames = 0;
  const walk = (direction, seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      tickDoors(doors, position, 1 / 60);
      advance(position, velocity, direction, doors, 1 / 60);
      trip.update(4000 + (++frames * 1000) / 60, true);
    }
  };
  assert.equal(waypoint(position)[3], "Aft hatch");
  walk({ x: 0, z: 1 }, 4.8);
  assert.equal(waypoint(position)[3], "Equipment Room");
  assert.equal(canDeploy(position, west), false);
  walk(west, 1.6);
  assert.ok(trip.storm.deploy(position, west));
  assert.ok(trip.storm.remaining > 10);
});

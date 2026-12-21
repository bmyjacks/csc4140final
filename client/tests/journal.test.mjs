import test from "node:test";
import assert from "node:assert/strict";
import { captureQueue, exposure } from "../src/client/web/cockpit/survey.js";
import { compartmentAt } from "../src/client/web/cockpit/layout.js";
import { voyage, clockText } from "../src/client/web/cockpit/voyage.js";
import { spreadStart } from "../src/client/web/journal/book.js";

test("the HUD follows the player through each hatch", () => {
  assert.equal(compartmentAt({ x: 0, z: 3.12 }), "Bridge");
  assert.equal(compartmentAt({ x: 0, z: 6 }), "Central Passage");
  assert.equal(compartmentAt({ x: -3, z: 14 }), "Equipment Room");
  assert.equal(compartmentAt({ x: 8, z: 14 }), "Crew Lounge");
  const sector = voyage().current;
  const record = exposure(sector, "Lounge", "test", 1);
  assert.equal(record.viewpoint, "Lounge");
  assert.equal(record.sector, sector.number);
});

test("the journal opens to the last pair, including incomplete spreads", () => {
  for (const [count, last] of [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 2],
    [4, 2],
    [5, 4],
  ]) {
    assert.equal(spreadStart(Infinity, count), last);
    assert.equal(spreadStart(-2, count), 0);
    assert.equal(spreadStart(95, count), last);
  }
  assert.equal(spreadStart(3, 10), 2);
  assert.equal(spreadStart(4, 10), 4);
});

test("an exposure freezes the leg and viewpoint when the shutter is pressed", async () => {
  const trip = voyage();
  trip.update(0, true);
  trip.update(89400, true);
  const sector = trip.current;
  const record = exposure(sector, "Bridge", "test", 1);
  let saved, complete;
  const saving = new Promise((resolve) => {
    complete = resolve;
  });
  const queue = captureQueue(
    async (photo) => {
      saved = photo;
      await saving;
    },
    () => {},
    assert.fail,
  );
  const write = queue.enqueue({ record, sector }, () => new Blob(["1"]));
  trip.update(90400, true);
  assert.equal(sector.saving, 1);
  assert.equal(trip.current.saving, 0);
  assert.equal(sector.photos, 0);
  assert.equal(queue.count, 1);
  complete();
  await write;
  assert.equal(queue.count, 0);
  assert.equal(sector.photos, 1);
  assert.equal(trip.current.photos, 0);
  assert.equal(saved.name, "Pelagos");
  assert.equal(saved.remaining, 1);
  assert.equal(saved.sector, 1);
  assert.equal(saved.viewpoint, "Bridge");
  assert.equal(saved.flight, "test");
  assert.equal(saved.sequence, 1);
  assert.equal(await saved.image.text(), "1");
});

test("burst saves preserve order, skip failed writes and recover on the next photo", async () => {
  const sector = voyage().current;
  const saved = [],
    completed = [],
    failed = [];
  const queue = captureQueue(
    async (photo) => {
      if (photo.sequence === 2) throw new Error("quota");
      saved.push(photo.sequence);
    },
    (record) => completed.push(record.sequence),
    (error) => failed.push(error.message),
  );
  let finish;
  const slow = new Promise((resolve) => {
    finish = resolve;
  });
  const batch = [1, 2, 3, 4].map((sequence) =>
    queue.enqueue(
      { sector, record: exposure(sector, "Bridge", "flight", sequence) },
      () => {
        if (sequence === 1) return slow;
        if (sequence === 3) throw new Error("encode");
        return new Blob(["webp"]);
      },
    ),
  );
  await Promise.resolve();
  assert.equal(queue.count, 4);
  assert.deepEqual(saved, []);
  finish(new Blob(["webp"]));
  await Promise.all(batch);
  assert.deepEqual(saved, [1, 4]);
  assert.deepEqual(completed, [1, 4]);
  assert.deepEqual(failed, ["quota", "encode"]);
  assert.equal(sector.photos, 2);
  assert.equal(sector.saving, 0);
  assert.equal(queue.count, 0);
});

test("only active time counts and warnings fire once per threshold", () => {
  const trip = voyage();
  trip.update(0, false);
  trip.update(90000, true);
  assert.equal(clockText(trip.current.remaining), "01:30");
  trip.update(100000, false);
  trip.update(110000, false);
  trip.update(300000, true);
  assert.equal(clockText(trip.current.remaining), "01:20");
  assert.equal(trip.update(365000, true), "remind");
  assert.equal(trip.update(365100, true), undefined);
  assert.equal(trip.update(375001, true), "countdown");
  assert.equal(clockText(trip.current.remaining), "00:05");
  assert.equal(trip.update(380100, true), "jump");
  assert.equal(trip.current.name, "Lumen Shoal");
  assert.equal(trip.current.remaining, 90);
  assert.equal(trip.update(383500, true), "next");
  assert.ok(Math.abs(trip.current.remaining - 89.9) < 1e-6);
});

test("saved and pending photos suppress reminders; revisits start fresh", () => {
  const trip = voyage();
  trip.update(0, true);
  trip.current.photos = 2;
  assert.equal(trip.update(75000, true), undefined);
  assert.equal(trip.update(85000, true), "countdown");
  assert.equal(trip.update(90000, true), "jump");
  assert.equal(trip.update(93400, true), "next");
  trip.current.saving = 1;
  assert.equal(trip.update(120000, true), "warning");
  assert.ok(
    trip.storm.deploy({ x: -5, y: 1.582, z: 14 }, { x: -1, y: 0, z: 0 }),
  );
  assert.equal(trip.update(144800, true), "clear");
  assert.equal(trip.update(193200, true), undefined);
  assert.equal(trip.current.remaining, 15);
  trip.update(208200, true);
  assert.equal(trip.current.name, "Ember Rift");
  trip.update(301600, true);
  assert.equal(trip.current.number, 4);
  assert.equal(trip.current.name, "Pelagos");
  assert.equal(trip.current.photos, 0);
  assert.equal(trip.current.saving, 0);
});

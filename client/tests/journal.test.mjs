import test from "node:test";
import assert from "node:assert/strict";
import { captureQueue, exposure } from "../src/client/web/cockpit/survey.js";
import { compartmentAt } from "../src/client/web/cockpit/layout.js";
import { voyage, clockText } from "../src/client/web/cockpit/voyage.js";
import { createBook, spreadStart } from "../src/client/web/journal/book.js";

test("saved photos get captions automatically with the journal closed", async (t) => {
  const dialog = {
    open: false,
    querySelector: () => ({}),
    addEventListener() {},
  };
  globalThis.document = { querySelector: () => dialog };
  t.after(() => delete globalThis.document);
  const photos = new Map();
  const db = {
    save(photo) {
      if (photo.sequence === 2) throw new Error("quota");
      const id = photo.sequence + 10;
      photos.set(id, { ...photo, id });
      return id;
    },
    read: ([id]) => [photos.get(id)],
    caption: (record, text) => (record.caption = text),
  };
  const captions = [];
  const book = createBook(
    db,
    (record) => captions.push(record.caption),
    async (image) => `Caption ${image}`,
  );
  const failures = [];
  const queue = captureQueue(db.save, book.saved, (e) =>
    failures.push(e.message),
  );
  const sector = voyage().current;
  for (const sequence of [1, 2, 3]) {
    const record = exposure(sector, "Bridge", "flight", sequence);
    await queue.enqueue({ record, sector }, () => `photo ${sequence}`);
  }
  await new Promise(setImmediate);
  assert.deepEqual(failures, ["quota"]);
  assert.deepEqual(captions, ["Caption photo 1", "Caption photo 3"]);
});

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
  trip.update(29400, true);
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
  trip.update(30400, true);
  assert.equal(sector.saving, 1);
  assert.equal(trip.settling, true);
  assert.equal(trip.current, sector);
  assert.equal(sector.photos, 0);
  assert.equal(queue.count, 1);
  complete();
  await write;
  assert.equal(queue.count, 0);
  assert.equal(sector.photos, 1);
  assert.equal(trip.update(35000, true), "jump");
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
  assert.equal(clockText(trip.current.remaining), "00:30");
  trip.update(100000, false);
  trip.update(110000, false);
  trip.update(300000, true);
  assert.equal(clockText(trip.current.remaining), "00:20");
  assert.equal(trip.update(305000, true), "remind");
  assert.equal(trip.update(305100, true), undefined);
  assert.equal(trip.update(315001, true), "countdown");
  assert.equal(clockText(trip.current.remaining), "00:05");
  trip.current.photos = 1;
  assert.equal(trip.update(320100, true), "jump");
  assert.equal(trip.current.name, "Lumen Shoal");
  assert.equal(trip.current.remaining, 30);
  assert.equal(trip.update(323500, true), "next");
  assert.ok(Math.abs(trip.current.remaining - 29.9) < 1e-6);
});

test("three photographed sectors end at the last deadline after exactly two jumps", () => {
  const trip = voyage();
  trip.update(0, true);
  trip.current.photos = 2;
  assert.equal(trip.update(15000, true), undefined);
  assert.equal(trip.update(25000, true), "countdown");
  assert.equal(trip.update(30000, true), "jump");
  assert.equal(trip.update(33400, true), "next");
  trip.current.photos = 1;
  assert.equal(trip.update(48400, true), "warning");
  assert.equal(trip.current.remaining, 15);
  assert.ok(
    trip.storm.deploy({ x: -5, y: 1.582, z: 14 }, { x: -1, y: 0, z: 0 }),
  );
  assert.equal(trip.update(73200, true), "clear");
  assert.equal(trip.update(88200, true), "jump");
  assert.equal(trip.current.name, "Ember Rift");
  assert.equal(trip.update(91600, true), "next");
  assert.equal(trip.finalSector, true);
  trip.current.photos = 1;
  assert.equal(trip.update(121599, true), "countdown");
  assert.equal(trip.result, null);
  assert.equal(trip.update(121600, true), "complete");
  assert.equal(trip.update(200000, true), undefined);
  assert.equal(trip.result, "success");
  assert.equal(trip.current.number, 3);
  assert.equal(trip.drive.active, false);
});

test("a missed sector ends the survey before another jump, even after a failed save", () => {
  for (const missed of [1, 2, 3]) {
    const trip = voyage();
    trip.update(0, true);
    if (missed > 1) {
      trip.current.photos = 3;
      trip.update(30000, true);
      trip.update(48400, true);
      trip.storm.deploy({ x: -5, y: 1.582, z: 14 }, { x: -1, y: 0, z: 0 });
      trip.update(73200, true);
    }
    if (missed === 3) {
      trip.current.photos = 1;
      trip.update(88200, true);
      trip.update(91600, true);
    }
    const deadline = [30000, 88200, 121600][missed - 1];
    if (missed === 3) {
      trip.current.saving = 1;
      trip.update(deadline, true);
      assert.equal(trip.result, null);
      trip.current.saving = 0;
    }
    assert.equal(trip.update(deadline, true), "failed");
    assert.equal(trip.result, "photos");
    assert.equal(trip.current.number, missed);
    assert.equal(trip.drive.active, false);
    assert.equal(trip.update(deadline + 30000, true), undefined);
  }
});

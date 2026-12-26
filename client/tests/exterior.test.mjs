import test from "node:test";
import assert from "node:assert/strict";
import {
  exterior,
  irradiance,
  lightMeter,
} from "../src/client/web/cockpit/exterior.js";
import { voyage } from "../src/client/web/cockpit/voyage.js";
import { photoAnalysis } from "../src/client/web/journal/analysis.js";

test("pause acknowledges AV1 without uploading; only a fresh upload restarts the jump", () => {
  const sky = exterior();
  const trip = voyage();
  const frames = [];
  const upload = (frame, time) => frames.push([frame, time]);
  assert.equal(sky.live, false);
  sky.present("first", 0, upload);
  trip.update(0, sky.live);
  trip.current.photos = 1;
  trip.update(31000, sky.live);
  const progress = trip.drive.progress;
  assert.ok(progress > 0);
  sky.toggle();
  trip.update(31000, sky.live);
  assert.equal(sky.present("delta", 32000, upload), true);
  trip.update(150000, sky.live);
  assert.equal(trip.drive.progress, progress);
  sky.toggle();
  assert.equal(
    sky.present("invalid", 151000, () => false),
    false,
  );
  assert.equal(sky.live, false);
  assert.equal(sky.present("latest", 153000, upload), true);
  trip.update(153000, sky.live);
  assert.equal(trip.drive.progress, progress);
  trip.update(155400, sky.live);
  assert.equal(trip.current.remaining, 30);
  assert.equal(trip.storm.active, false);
  assert.deepEqual(frames, [
    ["first", 0],
    ["latest", 153000],
  ]);
});

test("linear light retains exterior hue and exposure without a bright-star spike", () => {
  const black = new Uint8ClampedArray(96 * 54 * 4);
  assert.deepEqual(irradiance(black), [0, 0, 0]);
  black.fill(255, 0, 4);
  assert.ok(Math.max(...irradiance(black)) < 0.1);
  const [r, g, b] = irradiance([22, 31, 240, 255]);
  assert.ok(b > 4 * g && g > r && b <= 1.72);
  assert.ok(irradiance([8, 8, 8, 255])[0] < irradiance([60, 60, 60, 255])[0]);
});

test("the meter samples the source center at most eight times per second and smooths after a hold", (t) => {
  let pixels = [255, 0, 0, 255];
  const calls = [];
  const ctx = {
    drawImage: (...args) => calls.push(args),
    getImageData: () => ({ data: pixels }),
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => {
    delete globalThis.document;
  });
  const frame = { displayWidth: 832, displayHeight: 480 };
  const sample = lightMeter();
  const [red] = sample(frame, 0);
  assert.equal(sample(frame, 80), undefined);
  pixels = [0, 0, 255, 255];
  const [r, , b] = sample(frame, 60000);
  assert.ok(r > 0 && r < red && b > 0 && b < red);
  assert.equal(calls.length, 2);
  const [image, x, y, w, h] = calls[0];
  assert.equal(image, frame);
  assert.equal(x + w / 2, 416);
  assert.equal(y + h / 2, 240);
});

test("analysis serializes requests, ignores duplicates and announces only committed captions", async () => {
  const sent = [],
    saved = [],
    announcements = [];
  const records = [1, 2].map((id) => ({
    id,
    flight: "flight",
    sequence: id,
    image: `photo-${id}`,
  }));
  const db = {
    read: async ([id]) => [records[id - 1]],
    caption: async (record, text) => saved.push([record.id, text]),
  };
  const analysis = photoAnalysis(
    db,
    () => {},
    (record, text) => {
      assert.deepEqual(saved.at(-1), [record.id, text]);
      announcements.push(text);
    },
    async (image) => {
      sent.push(image);
      if (sent.length === 1) throw new Error("offline");
      return `Caption for ${image}`;
    },
  );
  assert.deepEqual(sent, []);
  analysis.analyze(records[0]);
  analysis.analyze(records[0]);
  await analysis.analyze(records[1]);
  assert.deepEqual(sent, ["photo-1", "photo-2"]);
  assert.equal(analysis.state(1).label, "Retry");
  assert.deepEqual(announcements, ["Caption for photo-2"]);
  await analysis.analyze(records[0]);
  assert.equal(analysis.state(1), undefined);
  assert.deepEqual(saved, [
    [2, "Caption for photo-2"],
    [1, "Caption for photo-1"],
  ]);
  await analysis.analyze({ ...records[0], flight: "different flight" });
  assert.equal(sent.length, 3);
});

test("Play Again discards queued captions and ignores late responses", async () => {
  const sent = [];
  const saved = [];
  let finish;
  const response = new Promise((resolve) => (finish = resolve));
  const record = (id) => ({ id, flight: "old", sequence: id, image: id });
  const analysis = photoAnalysis(
    {
      read: ([id]) => [record(id)],
      caption: (photo) => saved.push(photo.id),
    },
    () => {},
    () => {},
    (image) => {
      sent.push(image);
      return response;
    },
  );
  analysis.analyze(record(1));
  const queued = analysis.analyze(record(2));
  await new Promise(setImmediate);
  analysis.reset();
  finish("Old caption");
  await queued;
  assert.deepEqual(sent, [1]);
  assert.deepEqual(saved, []);
  assert.equal(analysis.state(1), undefined);
});

import assert from "node:assert/strict";
import test from "node:test";
import { connectFrames } from "../src/client/web/frame-feed.js";

const header = {
  type: "av1-v2",
  source: "Test camera",
  features: ["keys", "unknown"],
  firstFrameTimeoutMs: 12000,
  frameTimeoutMs: 700,
};

function packet(timestamp, key = true) {
  const data = new ArrayBuffer(10);
  const view = new DataView(data);
  view.setUint8(0, Number(key));
  view.setBigUint64(1, BigInt(timestamp), true);
  return data;
}

async function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = new AbortController();
  const sockets = [];
  const decoded = [];
  const statuses = [];
  const frames = [];
  const sources = [];
  const timings = [];
  const channels = {
    keys: { connect: t.mock.fn(), disconnect: t.mock.fn() },
    audio: { connect: t.mock.fn(), disconnect: t.mock.fn() },
    navigation: {
      connect: t.mock.fn(),
      receive: t.mock.fn(),
      disconnect: t.mock.fn(),
    },
  };
  class Socket extends EventTarget {
    static OPEN = 1;
    readyState = Socket.OPEN;
    constructor() {
      super();
      sockets.push(this);
    }
    message(data) {
      this.dispatchEvent(new MessageEvent("message", { data }));
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new Event("close"));
    }
  }
  class Decoder {
    static async isConfigSupported() {
      return { supported: true };
    }
    constructor({ output }) {
      this.output = output;
    }
    configure() {}
    decode({ timestamp }) {
      decoded.push(() => this.output({ timestamp, close() {} }));
    }
    close() {}
  }
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  globalThis.VideoDecoder = Decoder;
  globalThis.EncodedVideoChunk = class {
    constructor(chunk) {
      Object.assign(this, chunk);
    }
  };
  t.after(() => {
    controller.abort();
    globalThis.WebSocket = original;
    delete globalThis.VideoDecoder;
    delete globalThis.EncodedVideoChunk;
  });
  await connectFrames("ws://localhost/frames", {
    signal: controller.signal,
    channels,
    onSource: (name) => sources.push(name),
    onGeneration: (ms) => timings.push(ms),
    onStatus: (status) => statuses.push(status),
    onFrame: (frame) => frames.push(frame.timestamp),
    onBytes() {},
  });
  return { sockets, decoded, statuses, frames, sources, channels, timings };
}

test("generation timings clear on sector changes and disconnect", async (t) => {
  const { sockets, timings } = await setup(t);
  const [socket] = sockets;
  socket.message(JSON.stringify({ ...header, features: ["navigation"] }));
  for (const generationMs of [823, "invalid", -1, null])
    socket.message(JSON.stringify({ type: "chunk-stats", generationMs }));
  assert.deepEqual(timings, [823]);
  socket.message('{"type":"sector-loading"}');
  socket.message('{"type":"chunk-stats","generationMs":710}');
  socket.close();
  assert.deepEqual(timings, [823, null, 710, null]);
});

test("sector loading drops queued old frames and renews the first-frame deadline", async (t) => {
  const { sockets, decoded, statuses, frames, channels } = await setup(t);
  const [socket] = sockets;
  socket.message(
    JSON.stringify({
      ...header,
      features: ["navigation"],
      firstSector: "ember-rift",
    }),
  );
  socket.message(packet(0));
  decoded.shift()();
  socket.message(packet(1, false));
  socket.message('{"type":"sector-loading"}');
  assert.equal(channels.navigation.receive.mock.callCount(), 1);
  decoded.shift()();
  t.mock.timers.tick(5000);
  assert.equal(statuses.at(-1), "PENDING");
  socket.message(packet(2, false));
  decoded.shift()();
  assert.equal(statuses.at(-1), "STREAMING");
  assert.deepEqual(frames, [0, 2]);
});

test("a new source can use the same feed, including gaps and optional features", async (t) => {
  const { sockets, decoded, statuses, frames, sources, channels } =
    await setup(t);
  const [socket] = sockets;
  socket.message(JSON.stringify(header));
  assert.deepEqual(sources, ["Test camera"]);
  assert.equal(channels.keys.connect.mock.callCount(), 1);
  assert.equal(channels.audio.connect.mock.callCount(), 0);
  socket.message(packet(0, false));
  assert.equal(decoded.length, 0);
  socket.message(packet(1));
  decoded.shift()();
  socket.message(packet(2, false));
  socket.message('{"type":"pending"}');
  assert.equal(statuses.at(-1), "STREAMING");
  decoded.shift()();
  assert.equal(statuses.at(-1), "PENDING");
  socket.message(packet(3, false));
  decoded.shift()();
  assert.deepEqual(frames, [1, 2, 3]);
  assert.deepEqual(statuses, ["PENDING", "STREAMING", "PENDING", "STREAMING"]);
});

test("advertised deadlines govern reconnects; stale frames and features are dropped", async (t) => {
  const { sockets, decoded, statuses, frames, channels } = await setup(t);
  sockets[0].message(JSON.stringify(header));
  t.mock.timers.tick(11999);
  assert.equal(statuses.at(-1), "PENDING");
  sockets[0].message(packet(1));
  decoded.shift()();
  t.mock.timers.tick(699);
  sockets[0].message('{"type":"pending"}');
  t.mock.timers.tick(1);
  assert.equal(statuses.at(-1), "DISCONNECTED");
  assert.equal(channels.keys.disconnect.mock.callCount(), 1);
  t.mock.timers.tick(0);
  sockets[1].message(JSON.stringify({ ...header, features: [] }));
  assert.equal(channels.keys.connect.mock.callCount(), 1);
  sockets[1].message(packet(2));
  t.mock.timers.tick(12000);
  assert.equal(statuses.at(-1), "DISCONNECTED");
  decoded.shift()();
  assert.deepEqual(frames, [1]);
});

for (const [name, messages] of [
  ["video before the header", [packet(0)]],
  ["invalid timeout", [JSON.stringify({ ...header, frameTimeoutMs: 0 })]],
  ["duplicate header", [JSON.stringify(header), JSON.stringify(header)]],
]) {
  test(`disconnect on ${name}`, async (t) => {
    const { sockets, statuses } = await setup(t);
    for (const data of messages) sockets[0].message(data);
    assert.equal(statuses.at(-1), "DISCONNECTED");
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { gameSounds } from "../src/client/web/game-sfx.js";

function setup(t, connected = true) {
  const plays = [];
  const requests = [];
  const toggle = Object.assign(new EventTarget(), {
    checked: true,
    parentElement: { hidden: true },
  });
  globalThis.window = new EventTarget();
  globalThis.document = { hidden: false };
  globalThis.AudioContext = class {
    state = "running";
    sampleRate = 48000;
    createBuffer(channels, length) {
      const samples = new Float32Array(length);
      return { getChannelData: () => samples };
    }
    async decodeAudioData(bytes) {
      const id = new Uint8Array(bytes)[0];
      return { id, sampleRate: 48000, getChannelData: () => Float32Array.of(id) };
    }
    createBufferSource() {
      return {
        connect() {},
        stop() {},
        start() {
          plays.push(this.buffer.id ?? this.buffer);
        },
      };
    }
    createGain() {
      return { gain: {}, connect() {} };
    }
    async close() {}
  };
  const sounds = gameSounds(toggle, () => {});
  t.after(() => {
    sounds.disconnect(true);
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.AudioContext;
  });
  const send = (data) => requests.push(JSON.parse(data));
  if (connected) sounds.connect(send);
  assert.equal(requests.length, 0);
  return { sounds, requests, toggle, plays };
}

test("impact works without a model channel and after a lost connection", (t) => {
  const { sounds, toggle, plays } = setup(t, false);
  assert.equal(toggle.parentElement.hidden, false);
  window.dispatchEvent(new Event("keydown"));
  sounds.play("impact");
  sounds.connect(() => false);
  sounds.play("impact");
  assert.equal(plays.length, 2);
  for (const clip of plays)
    assert.ok(clip.getChannelData(0).some((sample) => Math.abs(sample) > 0.4));
});

test("a silent model clip does not suppress the backup", async (t) => {
  const { sounds, requests, plays } = setup(t);
  window.dispatchEvent(new Event("click"));
  for (const i of [0, 1])
    sounds.receive({ type: "sfx-error", id: requests[i].id });
  const packet = new ArrayBuffer(6);
  const header = new DataView(packet);
  header.setUint8(0, 3);
  header.setUint32(1, requests[2].id, true);
  sounds.receivePacket(packet);
  await new Promise(setImmediate);
  sounds.play("impact");
  assert.ok(plays[0].getChannelData(0).some((sample) => Math.abs(sample) > 0.4));
});

test("prepare game clips and refresh only impact on restart", async (t) => {
  const { sounds, requests, toggle, plays } = setup(t);
  window.dispatchEvent(new Event("click"));
  sounds.play("jump");
  for (const [i, event] of ["jump", "warning", "impact", "shield"].entries()) {
    assert.equal(requests.length, i + 1);
    const { id } = requests[i];
    assert.deepEqual(requests[i], { id, event, type: "sfx" });
    const packet = Uint8Array.of(3, 1, 0, 0, 0, i + 1);
    assert.equal(sounds.receivePacket(packet.buffer), false);
    new DataView(packet.buffer).setUint32(1, id, true);
    assert.equal(sounds.receivePacket(packet.buffer), true);
    await new Promise(setImmediate);
  }
  assert.deepEqual(plays, []);
  for (const event of ["jump", "next", "warning", "shield", "impact"])
    sounds.play(event);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  sounds.play("jump");
  sounds.disconnect();
  toggle.checked = true;
  sounds.connect((data) => requests.push(JSON.parse(data)));
  sounds.play("jump");
  assert.deepEqual(plays, [1, 2, 4, 3, 1]);
  assert.equal(requests.length, 4);
  sounds.restart();
  assert.equal(requests[4].event, "impact");
  assert.notEqual(requests[4].id, requests[2].id);
});

test("backup impact respects audio controls and a late reply never replays", async (t) => {
  const { sounds, requests, toggle, plays } = setup(t);
  sounds.play("impact");
  window.dispatchEvent(new Event("click"));
  for (const i of [0, 1])
    sounds.receive({ type: "sfx-error", id: requests[i].id });
  assert.equal(requests[2].event, "impact");
  document.hidden = true;
  sounds.play("impact");
  document.hidden = false;
  toggle.checked = false;
  sounds.play("impact");
  toggle.checked = true;
  sounds.play("impact");
  assert.equal(plays.length, 1);
  const samples = plays[0].getChannelData(0);
  assert.ok(samples.some((value) => Math.abs(value) > 0.4));
  assert.ok(samples.every((value) => Math.abs(value) <= 1));

  sounds.restart();
  const packet = Uint8Array.of(3, 0, 0, 0, 0, 42);
  new DataView(packet.buffer).setUint32(1, requests[2].id, true);
  sounds.receivePacket(packet.buffer);
  await new Promise(setImmediate);
  assert.equal(plays.length, 1);
  assert.equal(requests[3].event, "jump");
  sounds.play("impact");
  assert.notEqual(plays[1], 42);
});

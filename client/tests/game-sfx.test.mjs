import assert from "node:assert/strict";
import test from "node:test";
import { gameSounds } from "../src/client/web/game-sfx.js";

test("prepare game clips once, then play only on matching events", async (t) => {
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
    async decodeAudioData(bytes) {
      return new Uint8Array(bytes)[0];
    }
    createBufferSource() {
      return {
        connect() {},
        stop() {},
        start() {
          plays.push(this.buffer);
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
  sounds.connect(send);
  assert.equal(requests.length, 0);
  window.dispatchEvent(new Event("click"));
  sounds.play("jump");
  for (const [i, event] of ["jump", "warning", "shield", "impact"].entries()) {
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
  sounds.connect(send);
  sounds.play("jump");
  assert.deepEqual(plays, [1, 2, 3, 4, 1]);
  assert.equal(requests.length, 4);
});

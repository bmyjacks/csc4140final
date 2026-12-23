import assert from "node:assert/strict";
import test from "node:test";
import { guideVoice } from "../src/client/web/guide-voice.js";

function setup(t, supported = true) {
  const controller = new AbortController();
  const toggle = new EventTarget();
  const lines = [];
  const engine = { speak: (line) => lines.push(line), cancel: t.mock.fn() };
  const document = new EventTarget();
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  globalThis.document = document;
  globalThis.window = globalThis;
  globalThis.SpeechSynthesisUtterance = Utterance;
  t.after(() => {
    controller.abort();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.SpeechSynthesisUtterance;
  });
  const voice = guideVoice(
    toggle,
    controller.signal,
    supported ? engine : null,
  );
  return { controller, toggle, lines, engine, voice, document };
}

test("Alice replaces old speech and ignores late completion callbacks", (t) => {
  const { lines, voice, engine } = setup(t);
  voice.read("Alice-01\nUse WASD.");
  assert.equal(lines[0].text, "Alice zero one Use W, A, S, D.");
  voice.read("Hold steady.");
  lines[0].onerror();
  assert.equal(voice.speaking, true);
  assert.equal(engine.cancel.mock.callCount(), 1);
  lines[1].onend();
  assert.equal(voice.speaking, false);
  voice.dismiss();
  voice.replay();
  assert.equal(lines.length, 2);
});

test("mute, visibility and teardown stop narration without queuing missed lines", (t) => {
  const { toggle, lines, voice, document, controller } = setup(t);
  voice.read("First");
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  assert.equal(voice.speaking, false);
  voice.read("Second");
  voice.read("Third");
  toggle.checked = true;
  toggle.dispatchEvent(new Event("change"));
  assert.deepEqual(
    lines.map((line) => line.text),
    ["First", "Third"],
  );
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(voice.speaking, false);
  document.hidden = false;
  voice.replay();
  controller.abort();
  assert.equal(voice.speaking, false);
});

test("no speech API leaves the guide text-only", (t) => {
  const { voice, toggle } = setup(t, false);
  voice.read("Welcome");
  assert.equal(toggle.disabled, true);
  assert.equal(voice.speaking, false);
});

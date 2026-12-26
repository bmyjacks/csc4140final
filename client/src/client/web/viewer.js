import { connectFrames } from "./frame-feed.js?v=p6";
import { exterior } from "./cockpit/exterior.js";
import { createRelayAudio } from "./relay-audio.js?v=3";
import { createRelaySfx } from "./relay-sfx.js?v=3";
import { gameSounds } from "./game-sfx.js?v=3";
import { createRelayText } from "./relay-text.js?v=2";

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#frame-status");
const worldSource = document.querySelector("#world-source");
const localClock = document.querySelector("#local-clock");
const frameEndpoint = document.querySelector("#frame-endpoint");
const frameFps = document.querySelector("#frame-fps");
const liveFps = document.querySelector("#live-fps");
const generation = document.querySelector("#generation");
const overlay = document.querySelector("#performance");
const keycaps = new Map(
  Array.from(document.querySelectorAll("#held-keys kbd"), (key) => [
    `Key${key.textContent}`,
    key,
  ]),
);
const frameBitrate = document.querySelector("#frame-bitrate");
const frameSize = document.querySelector("#frame-size");
const frameDelay = document.querySelector("#frame-delay");
const frameAge = document.querySelector("#frame-age");
const frameDetail = document.querySelector("#frame-detail");
const localKeys = document.querySelector("#local-keys");
const inputRelayStatus = document.querySelector("#input-relay-status");
const boot = document.querySelector("#boot");
const relayAudio = createRelayAudio(document.querySelector("#relay-audio"));
const relaySfx = createRelaySfx(
  document.querySelector("#relay-sfx"),
  relayAudio.setBackgroundMuted,
);
const relayText = createRelayText(document.querySelector("#relay-text"));
const keyHistory = [];
let sendKey;
const relayKeys = {
  connect(send) {
    sendKey = (key) => send(JSON.stringify({ type: "key", key }));
    inputRelayStatus.textContent = "Ready";
  },
  disconnect() {
    sendKey = undefined;
    inputRelayStatus.textContent = "Unavailable";
  },
};

function recordKey(event) {
  if (
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLInputElement ||
    event.target.closest?.("dialog, [contenteditable]")
  )
    return;
  if (event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.code === "KeyG") {
    overlay.hidden = !overlay.hidden;
    return;
  }
  keycaps.get(event.code)?.classList.add("pressed");
  const key = event.key.toUpperCase();
  if (!["W", "A", "S", "D"].includes(key)) return;

  if (keyHistory.length === 5) keyHistory.shift();
  keyHistory.push(key);
  localKeys.textContent = keyHistory.join(" ");
  sendKey?.(key);
}

function updateLocalClock() {
  localClock.textContent = new Date().toISOString().slice(11, 23);
  requestAnimationFrame(updateLocalClock);
}

function showSceneStatus(status, detail = "") {
  if (sceneStatus.textContent !== status) sceneStatus.textContent = status;
  sceneStatus.dataset.live = String(status === "STREAMING");
  frameDetail.textContent = detail;
  frameDetail.hidden = !detail;
}

function socketURL(path) {
  const url = new URL(path, location.href);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  if (!["ws:", "wss:"].includes(url.protocol) || url.hash) {
    throw new Error("Invalid WebSocket URL");
  }
  return url;
}

function framesURL() {
  const override = new URLSearchParams(location.search).get("frames");
  if (override) return socketURL(override);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(
    location.hostname,
  );
  if (loopback && location.protocol === "http:") {
    return socketURL("ws://127.0.0.1:8765/frames");
  }
  return socketURL("/frames");
}

function flightStats(velocity) {
  const panel = document.querySelector("#input-debug");
  const speed = document.querySelector("#flight-speed");
  const axes = ["x", "y", "z"].map((axis) => [
    axis,
    document.querySelector(`#velocity-${axis}`),
  ]);
  document.querySelector("#flight-stats").hidden = false;
  let nextUpdate = 0;
  function display(field, value) {
    const text = `${(Math.abs(value) < 0.005 ? 0 : value).toFixed(2)} m/s`;
    if (field.textContent !== text) field.textContent = text;
  }
  return (now) => {
    if (!panel.open || now < nextUpdate) return;
    nextUpdate = now + 100;
    display(speed, velocity.length());
    for (const [axis, field] of axes) display(field, velocity[axis]);
  };
}

async function start() {
  showSceneStatus("PENDING", "Loading spaceship…");
  const params = new URLSearchParams(location.search);
  for (const panel of document.querySelectorAll(".debug-panel, #input-debug"))
    panel.open = params.has("debug");
  const { createRenderer } = await import("./renderer.js?v=p7");
  const frameStream = framesURL();
  frameEndpoint.replaceChildren(
    frameStream.origin,
    document.createElement("wbr"),
    frameStream.pathname,
  );
  const renderer = await createRenderer(canvas, {
    bicubic: params.get("upscale") !== "bilinear",
    view: params.get("view"),
  });
  const feeds = new AbortController();
  const sky = exterior();
  let updateFlightStats, hud, sounds;
  if (renderer.flight) {
    const { createHud } = await import("./hud.js?v=p12");
    sounds = gameSounds(
      document.querySelector("#game-sounds"),
      relaySfx.setPreparing,
    );
    document.querySelector("#flight-hint").hidden = false;
    hud = createHud(canvas, renderer, feeds.signal, sky, sounds);
    updateFlightStats = flightStats(renderer.flight.velocity);
  }
  boot.hidden = true;
  let animationFrame;
  let previousDraw;
  let uploadedFrame;
  let lastDrawnAt;
  let drawnFrames = 0;
  let receivedBytes = 0;
  let sampledAt = performance.now();

  const statsTimer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - sampledAt;
    relayAudio.sample(now, elapsed);
    const fps = ((1000 * drawnFrames) / elapsed).toFixed(1);
    const bitrate = `${((8 * receivedBytes) / elapsed).toFixed(1)} Kbps`;
    if (frameFps.textContent !== fps)
      liveFps.textContent = frameFps.textContent = fps;
    if (frameBitrate.textContent !== bitrate)
      frameBitrate.textContent = bitrate;
    if (lastDrawnAt !== undefined) {
      frameAge.textContent = `${((now - lastDrawnAt) / 1000).toFixed(1)} s`;
    }
    drawnFrames = 0;
    receivedBytes = 0;
    sampledAt = now;
  }, 1000);

  let frameError;
  function reportFrameError(error) {
    const key = `${error?.name}: ${error?.message}`;
    if (key === frameError) return;
    frameError = key;
    console.error(error);
  }

  function scheduleDraw() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame((now) => {
      animationFrame = undefined;
      const dt = previousDraw === undefined ? 0 : (now - previousDraw) / 1000;
      previousDraw = now;
      try {
        renderer.draw(dt);
      } catch (error) {
        reportFrameError(error);
      }
      try {
        hud?.update();
      } catch (error) {
        reportFrameError(error);
      }
      try {
        updateFlightStats?.(now);
      } catch (error) {
        reportFrameError(error);
      }
      if (renderer.flight) scheduleDraw();
      if (!uploadedFrame) return;
      const { receivedAt, dimensions } = uploadedFrame;
      uploadedFrame = undefined;
      lastDrawnAt = performance.now();
      if (frameAge.textContent === "—") frameAge.textContent = "0.0 s";
      frameDelay.textContent = `${(lastDrawnAt - receivedAt).toFixed(1)} ms`;
      if (frameSize.textContent !== dimensions)
        frameSize.textContent = dimensions;
      drawnFrames++;
    });
  }

  function presentFrame(frame, receivedAt) {
    return sky.present(frame, receivedAt, upload);
  }

  function upload(frame, receivedAt) {
    const size = renderer.uploadFrame(frame);
    if (!size) return false;
    uploadedFrame = {
      receivedAt,
      dimensions: `${size.width} × ${size.height}`,
    };
    scheduleDraw();
    return true;
  }

  const resize = new ResizeObserver(scheduleDraw);
  resize.observe(canvas);
  window.addEventListener("resize", scheduleDraw);
  renderer.lost.then(() => {
    feeds.abort();
    resize.disconnect();
    window.removeEventListener("resize", scheduleDraw);
    cancelAnimationFrame(animationFrame);
    clearInterval(statsTimer);
    liveFps.textContent = frameFps.textContent = "0.0";
    frameBitrate.textContent = "0.0 Kbps";
    fail("WebGPU device lost. Reload the page to reconnect.");
  });

  scheduleDraw();
  showSceneStatus("PENDING", "Waiting for relay frames…");
  hud?.setStatus("PENDING");
  await connectFrames(frameStream, {
    signal: feeds.signal,
    channels: {
      keys: relayKeys,
      text: relayText,
      audio: relayAudio,
      ...(hud && { "game-sfx": sounds, navigation: hud.navigation }),
      sfx: relaySfx,
    },
    onSource(name) {
      worldSource.textContent = name;
      inputRelayStatus.textContent = "Local only";
    },
    onFrame: presentFrame,
    onGeneration(ms) {
      generation.textContent = ms === null ? "—" : `${Math.round(ms)} ms`;
    },
    onBytes(count) {
      receivedBytes += count;
    },
    onStatus(status, detail) {
      showSceneStatus(status, detail);
      hud?.setStatus(status);
      if (status !== "DISCONNECTED") return;
      inputRelayStatus.textContent = "Unavailable";
      drawnFrames = 0;
      receivedBytes = 0;
      liveFps.textContent = frameFps.textContent = "0.0";
      frameBitrate.textContent = "0.0 Kbps";
    },
  });
}

function fail(message) {
  boot.hidden = false;
  boot.textContent = message;
  showSceneStatus("DISCONNECTED", message);
}

window.addEventListener("keydown", recordKey);
window.addEventListener("keyup", (event) =>
  keycaps.get(event.code)?.classList.remove("pressed"),
);
function clearKeys() {
  for (const key of keycaps.values()) key.classList.remove("pressed");
}
window.addEventListener("blur", clearKeys);
document.addEventListener("visibilitychange", clearKeys);
updateLocalClock();
start().catch((error) => fail(error.message));

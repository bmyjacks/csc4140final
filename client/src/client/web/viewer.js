import { connectFeed } from "./feed.js";
import { connectFrames } from "./frame-feed.js";
import { createRelayAudio } from "./relay-audio.js?v=3";
import { createRelaySfx } from "./relay-sfx.js?v=2";
import { createRelayText } from "./relay-text.js?v=2";

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#frame-status");
const worldSource = document.querySelector("#world-source");
const localClock = document.querySelector("#local-clock");
const frameEndpoint = document.querySelector("#frame-endpoint");
const frameFps = document.querySelector("#frame-fps");
const frameBitrate = document.querySelector("#frame-bitrate");
const frameSize = document.querySelector("#frame-size");
const frameDelay = document.querySelector("#frame-delay");
const frameAge = document.querySelector("#frame-age");
const frameDetail = document.querySelector("#frame-detail");
const localKeys = document.querySelector("#local-keys");
const inputRelayStatus = document.querySelector("#input-relay-status");
const hudStatus = document.querySelector("#hud-status");
const accessibleState = document.querySelector("#player-state");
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
    event.target instanceof HTMLInputElement
  )
    return;
  if (event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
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

function readPlayerState(data) {
  if (typeof data !== "string" || data.length > 4096) return null;
  let state;
  try {
    state = JSON.parse(data);
  } catch {
    return null;
  }
  if (!state || typeof state !== "object") return null;
  const { hp, maxHp, stamina, maxStamina, playerLevel } = state;
  if (![hp, maxHp, stamina, maxStamina].every(Number.isFinite)) return null;
  if (maxHp <= 0 || hp < 0 || hp > maxHp) return null;
  if (maxStamina <= 0 || stamina < 0 || stamina > maxStamina) return null;
  if (!Number.isSafeInteger(playerLevel) || playerLevel < 1) return null;
  return { hp, maxHp, stamina, maxStamina, playerLevel };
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
  const { createRenderer } = await import("./renderer.js?v=lounge");
  const frameStream = framesURL();
  frameEndpoint.replaceChildren(
    frameStream.origin,
    document.createElement("wbr"),
    frameStream.pathname,
  );
  const params = new URLSearchParams(location.search);
  const renderer = await createRenderer(canvas, {
    bicubic: params.get("upscale") !== "bilinear",
    view: params.get("view"),
  });
  const feeds = new AbortController();
  let updateFlightStats;
  if (renderer.flight) {
    const { bindFlight } = await import("./cockpit/flight.js");
    const hint = document.querySelector("#flight-hint");
    hint.hidden = false;
    bindFlight(canvas, renderer.flight, hint, feeds.signal);
    updateFlightStats = flightStats(renderer.flight.velocity);
  }
  let animationFrame;
  let previousDraw;
  let state = null;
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
    if (frameFps.textContent !== fps) frameFps.textContent = fps;
    if (frameBitrate.textContent !== bitrate)
      frameBitrate.textContent = bitrate;
    if (lastDrawnAt !== undefined) {
      frameAge.textContent = `${((now - lastDrawnAt) / 1000).toFixed(1)} s`;
    }
    drawnFrames = 0;
    receivedBytes = 0;
    sampledAt = now;
  }, 1000);

  function scheduleDraw() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame((now) => {
      animationFrame = undefined;
      const dt = previousDraw === undefined ? 0 : (now - previousDraw) / 1000;
      previousDraw = now;
      renderer.draw(dt);
      updateFlightStats?.(now);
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

  function updateHud(nextState, status) {
    state = nextState;
    const message = {
      waiting: "Waiting for HUD",
      live: "HUD online",
      offline: "HUD offline",
    }[status];
    if (hudStatus.textContent !== message) hudStatus.textContent = message;
    if (state) {
      accessibleState.textContent =
        `HP ${state.hp} of ${state.maxHp}. ` +
        `Stamina ${state.stamina} of ${state.maxStamina}. Player Level ${state.playerLevel}.`;
    }
    renderer.setHud(state, status);
    scheduleDraw();
  }

  function presentFrame(frame, receivedAt) {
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
    frameFps.textContent = "0.0";
    frameBitrate.textContent = "0.0 Kbps";
    showSceneStatus(
      "DISCONNECTED",
      "WebGPU device lost. Reload the page to reconnect.",
    );
  });

  updateHud(null, "waiting");
  connectFeed(
    socketURL("/player-state"),
    (data, active, healthy) => {
      const snapshot = readPlayerState(data);
      if (!snapshot || !active()) return;
      healthy();
      updateHud(snapshot, "live");
    },
    () => updateHud(state, "offline"),
    feeds.signal,
  );

  showSceneStatus("PENDING", "Waiting for relay frames…");
  await connectFrames(frameStream, {
    signal: feeds.signal,
    channels: {
      keys: relayKeys,
      text: relayText,
      audio: relayAudio,
      sfx: relaySfx,
    },
    onSource(name) {
      worldSource.textContent = name;
      inputRelayStatus.textContent = "Local only";
    },
    onFrame: presentFrame,
    onBytes(count) {
      receivedBytes += count;
    },
    onStatus(status, detail) {
      showSceneStatus(status, detail);
      if (status !== "DISCONNECTED") return;
      inputRelayStatus.textContent = "Unavailable";
      drawnFrames = 0;
      receivedBytes = 0;
      frameFps.textContent = "0.0";
      frameBitrate.textContent = "0.0 Kbps";
    },
  });
}

window.addEventListener("keydown", recordKey);
updateLocalClock();
start().catch((error) => showSceneStatus("DISCONNECTED", error.message));

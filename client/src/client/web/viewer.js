import { createRenderer } from "./renderer.js?v=bicubic";

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#frame-status");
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
const keyHistory = [];
let sendClockInput;

function setClockInput(send) {
  sendClockInput = send;
  inputRelayStatus.textContent = send ? "Ready" : "Unavailable";
}

function recordKey(event) {
  if (event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const key = event.key.toUpperCase();
  if (!["W", "A", "S", "D"].includes(key)) return;

  if (keyHistory.length === 5) keyHistory.shift();
  keyHistory.push(key);
  localKeys.textContent = keyHistory.join(" ");
  sendClockInput?.(JSON.stringify({ type: "key", key }));
}

function updateLocalClock() {
  localClock.textContent = new Date().toISOString().slice(11, 23);
  requestAnimationFrame(updateLocalClock);
}

function showSceneStatus(live, detail = "") {
  const status = live ? "LIVE FRAMES" : "NO FRAMES";
  if (sceneStatus.textContent !== status) sceneStatus.textContent = status;
  sceneStatus.dataset.live = String(live);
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

function connectFeed(url, receive, offline, signal, timeout = 5000) {
  let socket;
  let watchdog;
  let reconnect;
  let delay = 500;

  function connect() {
    const current = new WebSocket(url);
    socket = current;
    current.binaryType = "arraybuffer";
    const active = () =>
      current.readyState === WebSocket.OPEN && !signal.aborted;
    const startWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => current.close(), timeout);
    };

    startWatchdog();
    current.addEventListener("message", ({ data }) => {
      receive(
        data,
        active,
        () => {
          if (!active()) return;
          delay = 500;
          startWatchdog();
        },
        (message) => {
          if (active()) current.send(message);
        },
      );
    });
    current.addEventListener("close", (event) => {
      clearTimeout(watchdog);
      if (signal.aborted) return;
      offline(event);
      reconnect = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 5000);
    });
  }

  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(reconnect);
      clearTimeout(watchdog);
      socket.close();
    },
    { once: true },
  );
  connect();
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

async function start() {
  const frameStream = framesURL();
  frameEndpoint.replaceChildren(
    frameStream.origin,
    document.createElement("wbr"),
    frameStream.pathname,
  );
  const renderer = await createRenderer(canvas, {
    bicubic: new URLSearchParams(location.search).get("upscale") !== "bilinear",
  });
  const feeds = new AbortController();
  let animationFrame;
  let state = null;
  let uploadedFrame;
  let lastDrawnAt;
  let drawnFrames = 0;
  let receivedBytes = 0;
  let sampledAt = performance.now();
  let sceneOnline = false;
  let pendingFrame;
  let decoding = false;

  const statsTimer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - sampledAt;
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
    animationFrame = requestAnimationFrame(() => {
      animationFrame = undefined;
      renderer.draw();
      if (!uploadedFrame) return;
      const { receivedAt, dimensions } = uploadedFrame;
      uploadedFrame = undefined;
      lastDrawnAt = performance.now();
      if (frameAge.textContent === "—") frameAge.textContent = "0.0 s";
      frameDelay.textContent = `${(lastDrawnAt - receivedAt).toFixed(1)} ms`;
      if (frameSize.textContent !== dimensions)
        frameSize.textContent = dimensions;
      if (sceneOnline) drawnFrames++;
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

  async function decodeFrames() {
    decoding = true;
    while (pendingFrame) {
      const { data, receivedAt, active, healthy } = pendingFrame;
      pendingFrame = undefined;
      if (!active()) continue;
      let frame;
      try {
        frame = await createImageBitmap(new Blob([data]));
      } catch {
        // A corrupt image should not interrupt playback of subsequent frames.
        continue;
      }
      try {
        if (!active() || !renderer.uploadFrame(frame)) continue;
        healthy();
        uploadedFrame = {
          receivedAt,
          dimensions: `${frame.width} × ${frame.height}`,
        };
        if (!sceneOnline) {
          sceneOnline = true;
          showSceneStatus(true);
        }
        scheduleDraw();
      } finally {
        frame.close();
      }
    }
    decoding = false;
  }

  const resize = new ResizeObserver(scheduleDraw);
  resize.observe(canvas);
  window.addEventListener("resize", scheduleDraw);
  renderer.lost.then(() => {
    feeds.abort();
    setClockInput(undefined);
    resize.disconnect();
    window.removeEventListener("resize", scheduleDraw);
    cancelAnimationFrame(animationFrame);
    clearInterval(statsTimer);
    frameFps.textContent = "0.0";
    frameBitrate.textContent = "0.0 Kbps";
    showSceneStatus(false, "WebGPU device lost. Reload the page to reconnect.");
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

  showSceneStatus(false, "Waiting for relay frames…");
  frameStream.searchParams.set("clock-input", "1");
  connectFeed(
    frameStream,
    (data, active, healthy, send) => {
      if (data === "clock-input-v1") {
        setClockInput(send);
        return;
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024)
        return;
      receivedBytes += data.byteLength;
      // Keep one pending image when decoding falls behind; frames are independent.
      pendingFrame = { data, receivedAt: performance.now(), active, healthy };
      if (!decoding) void decodeFrames();
    },
    ({ code, reason }) => {
      setClockInput(undefined);
      sceneOnline = false;
      drawnFrames = 0;
      receivedBytes = 0;
      frameFps.textContent = "0.0";
      frameBitrate.textContent = "0.0 Kbps";
      const retry = `Retrying relay (WebSocket ${code}).`;
      const lastFrame =
        lastDrawnAt !== undefined || uploadedFrame
          ? " Showing last frame."
          : "";
      showSceneStatus(
        false,
        `${retry}${lastFrame}${reason ? ` ${reason}` : ""}`,
      );
    },
    feeds.signal,
    // LingBot can take several minutes to deliver its first batch.
    310000,
  );
}

window.addEventListener("keydown", recordKey);
updateLocalClock();
start().catch((error) => showSceneStatus(false, error.message));

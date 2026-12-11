import { createRenderer } from "./renderer.js";

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#scene-status");
const frameEndpoint = document.querySelector("#frame-endpoint");
const frameCount = document.querySelector("#frame-count");
const frameSize = document.querySelector("#frame-size");
const frameDetail = document.querySelector("#frame-detail");
const hudStatus = document.querySelector("#hud-status");
const accessibleState = document.querySelector("#player-state");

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
      receive(data, active, () => {
        if (!active()) return;
        delay = 500;
        startWatchdog();
      });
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
  const renderer = await createRenderer(canvas);
  const feeds = new AbortController();
  let animationFrame;
  let state = null;
  let uploadedFrames = 0;
  let sceneOnline = false;
  let pendingFrame;
  let decoding = false;

  function scheduleDraw() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame(() => {
      animationFrame = undefined;
      renderer.draw();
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
      const { data, active, healthy } = pendingFrame;
      pendingFrame = undefined;
      if (!active()) continue;
      let frame;
      try {
        frame = await createImageBitmap(
          new Blob([data], { type: "image/webp" }),
        );
      } catch {
        // A corrupt image should not interrupt playback of subsequent frames.
        continue;
      }
      try {
        if (!active() || !renderer.uploadFrame(frame)) continue;
        healthy();
        frameCount.textContent = String(++uploadedFrames);
        const dimensions = `${frame.width} × ${frame.height}`;
        if (frameSize.textContent !== dimensions)
          frameSize.textContent = dimensions;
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
    resize.disconnect();
    window.removeEventListener("resize", scheduleDraw);
    cancelAnimationFrame(animationFrame);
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
  connectFeed(
    frameStream,
    (data, active, healthy) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024)
        return;
      // Keep one pending image when decoding falls behind; WebP frames are independent.
      pendingFrame = { data, active, healthy };
      if (!decoding) void decodeFrames();
    },
    ({ code, reason }) => {
      sceneOnline = false;
      const retry = `Retrying relay (WebSocket ${code}).`;
      const lastFrame = uploadedFrames ? " Showing last frame." : "";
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

start().catch((error) => showSceneStatus(false, error.message));
